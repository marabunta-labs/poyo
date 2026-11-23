-- Complete `poyo` schema (current state). Copy of marabunta-db/sql/50_poyo.sql (private repo, source of truth for the shared database):
-- if you change one, change the other. For your own Supabase project: run it in the SQL Editor and set the poyo_app password separately
-- (alter role poyo_app with password '…'); see the README. Requires auth.users and storage (which Supabase provides).
create schema if not exists poyo;

-- Poyo: profiles, places, reviews, friendships and reports. Run as owner (postgres).
-- Accounts are the Supabase Auth ones (Marabunta Labs account); here there is only the public Poyo profile.
-- The Poyo server connects with the poyo_app role, which can ONLY see this schema (not auth nor the other apps).
begin;

create table if not exists poyo.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null check (username ~ '^[A-Za-z0-9_.-]{3,20}$'),
  bio text not null default '' check (char_length(bio) <= 200),
  avatar text not null default '',            -- path in the poyo-photos bucket ('' = no photo)
  is_seed boolean not null default false,     -- sample account (demo data, scripts/seed-demo.js): the app marks it as "demo"
  created_at timestamptz not null default now()
);
create unique index if not exists poyo_profiles_username_key on poyo.profiles (lower(username));

create table if not exists poyo.places (
  id text primary key check (id ~ '^(osm-[wr]?[0-9]+|u-[a-z0-9]+)$'),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  name text not null default '',
  type text not null default 'bench' check (type in ('bench', 'picnic', 'wall', 'other', 'fountain', 'shop')),
  status text not null default 'active' check (status in ('active', 'pending', 'hidden')),   -- pending: new unverified place; hidden: "no longer exists"
  created_by uuid references poyo.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists poyo_places_lat_lng on poyo.places (lat, lng);

create table if not exists poyo.reviews (
  id uuid primary key default gen_random_uuid(),
  place_id text not null references poyo.places(id) on delete cascade,
  user_id uuid not null references poyo.profiles(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  ratings jsonb not null default '{}' check (jsonb_typeof(ratings) = 'object'),   -- score per criterion ({"views":4}); keys and type are validated by the server
  text text not null default '' check (char_length(text) <= 600),
  photos text[] not null default '{}' check (cardinality(photos) <= 3),   -- paths in poyo-photos
  created_at timestamptz not null default now(),
  unique (place_id, user_id)
);
create index if not exists poyo_reviews_user on poyo.reviews (user_id, created_at desc);
create index if not exists poyo_reviews_place on poyo.reviews (place_id);
create index if not exists poyo_reviews_recent on poyo.reviews (created_at desc);

create table if not exists poyo.friendships (
  from_id uuid not null references poyo.profiles(id) on delete cascade,
  to_id uuid not null references poyo.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (from_id, to_id),
  check (from_id <> to_id)
);
-- a single relationship per pair, in either direction
create unique index if not exists poyo_friendships_pair on poyo.friendships (least(from_id, to_id), greatest(from_id, to_id));
create index if not exists poyo_friendships_to on poyo.friendships (to_id);

create table if not exists poyo.reports (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references poyo.reviews(id) on delete cascade,
  by_id uuid not null references poyo.profiles(id) on delete cascade,
  reason text not null default '',
  created_at timestamptz not null default now(),
  unique (review_id, by_id)
);

-- Bases game (docs/juego-bases.md): groups, check-ins with points and who rules each bench.
create table if not exists poyo.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 24),
  color text not null check (color ~ '^#[0-9a-f]{6}$'),
  code text not null unique check (code ~ '^[A-Z0-9]{6}$'),   -- for inviting: whoever has it can join
  created_by uuid references poyo.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists poyo_groups_name on poyo.groups (lower(name));

create table if not exists poyo.group_members (
  group_id uuid not null references poyo.groups(id) on delete cascade,
  user_id uuid not null unique references poyo.profiles(id) on delete cascade,   -- one group per person
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table if not exists poyo.checkins (
  id uuid primary key default gen_random_uuid(),
  place_id text not null references poyo.places(id) on delete cascade,
  user_id uuid not null references poyo.profiles(id) on delete cascade,
  group_id uuid not null references poyo.groups(id) on delete cascade,
  at timestamptz not null default now(),
  lat double precision not null,
  lng double precision not null,
  accuracy real,
  points smallint not null check (points between 1 and 9),
  kind text not null default 'visit' check (kind in ('visit', 'new_place')),   -- new_place: new bench claimed with a photo (+5)
  day date not null default (now() at time zone 'Europe/Madrid')::date,
  unique (place_id, user_id, day)
);
create index if not exists poyo_checkins_place on poyo.checkins (place_id, at desc);
create index if not exists poyo_checkins_user on poyo.checkins (user_id, at desc);
create index if not exists poyo_checkins_group on poyo.checkins (group_id, at desc);

create table if not exists poyo.place_control (   -- group currently ruling each bench
  place_id text primary key references poyo.places(id) on delete cascade,
  group_id uuid not null references poyo.groups(id) on delete cascade,
  since timestamptz not null default now()
);

create table if not exists poyo.place_flags (   -- "no longer exists": one flag per person and place
  place_id text not null references poyo.places(id) on delete cascade,
  user_id uuid not null references poyo.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (place_id, user_id)
);

-- Photos nobody took care of when deleting (moderation, deleted accounts): purged with scripts/purge-photos.js
create table if not exists poyo.photo_trash (
  path text primary key,
  created_at timestamptz not null default now()
);

-- Photos: publicly readable bucket; each person can only write/delete under their own folder (<uid>/...).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('poyo-photos', 'poyo-photos', true, 524288, array['image/jpeg'])
  on conflict (id) do update set public = true, file_size_limit = 524288, allowed_mime_types = array['image/jpeg'];
drop policy if exists "poyo photos: subir en tu carpeta" on storage.objects;
create policy "poyo photos: subir en tu carpeta" on storage.objects for insert to authenticated
  with check (bucket_id = 'poyo-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "poyo photos: borrar de tu carpeta" on storage.objects;
create policy "poyo photos: borrar de tu carpeta" on storage.objects for delete to authenticated
  using (bucket_id = 'poyo-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Server role: only the poyo schema. The password is set separately (see README), never in this file.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'poyo_app') then create role poyo_app login; end if;
end $$;
revoke all on schema public from poyo_app;
grant usage on schema poyo to poyo_app;
grant select, insert, update, delete on all tables in schema poyo to poyo_app;
alter default privileges in schema poyo grant select, insert, update, delete on tables to poyo_app;
alter table poyo.profiles enable row level security;   -- no policies: the Supabase REST API sees nothing of Poyo
alter table poyo.places enable row level security;
alter table poyo.reviews enable row level security;
alter table poyo.friendships enable row level security;
alter table poyo.reports enable row level security;
alter table poyo.photo_trash enable row level security;
create policy poyo_app_all on poyo.profiles for all to poyo_app using (true) with check (true);
create policy poyo_app_all on poyo.places for all to poyo_app using (true) with check (true);
create policy poyo_app_all on poyo.reviews for all to poyo_app using (true) with check (true);
create policy poyo_app_all on poyo.friendships for all to poyo_app using (true) with check (true);
create policy poyo_app_all on poyo.reports for all to poyo_app using (true) with check (true);
create policy poyo_app_all on poyo.photo_trash for all to poyo_app using (true) with check (true);
alter table poyo.groups enable row level security;
alter table poyo.group_members enable row level security;
alter table poyo.checkins enable row level security;
alter table poyo.place_control enable row level security;
alter table poyo.place_flags enable row level security;
create policy poyo_app_all on poyo.groups for all to poyo_app using (true) with check (true);
create policy poyo_app_all on poyo.group_members for all to poyo_app using (true) with check (true);
create policy poyo_app_all on poyo.checkins for all to poyo_app using (true) with check (true);
create policy poyo_app_all on poyo.place_control for all to poyo_app using (true) with check (true);
create policy poyo_app_all on poyo.place_flags for all to poyo_app using (true) with check (true);

commit;
