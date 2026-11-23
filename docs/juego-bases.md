# Bases game — design

A bench (or picnic table) becomes a group of friends' **base**. You conquer it by being consistent and lose it if the group stops showing up: the winner isn't whoever gets there first, but whoever **visits most often**.

## Rules

- **Groups**: 2 to 5 people. A person can be in only one group at a time. A group has a name, a color and a **6-character code**: whoever receives it joins (so nobody ends up in by accident).
- **Check-in**: from your phone, within 40 m of the bench, using the device's location. It gives presence points to the **group** at that bench.
  - Visit: **1 point**, once a day per person and bench (and a 4 h wait between check-ins at the same bench).
  - Meetup: **+1 for each other member** who checked in at the same bench within the same hour (max. +3). It rewards actually meeting up.
  - **New bench with photo**: **+5**, once per bench. You must be within 40 m, the photo is mandatory and there can be no other bench within 15 m. If it is reported as fake, the bonus is lost.
- **Who rules**: the group with the most points over the last 14 days. Each point loses weight with age (5-day half-life), so stopping visits shows up gradually.
- **Conquest**: control is stored (`place_control`) and re-evaluated on every check-in: another group takes the base only if it beats the current one by 20 %.
- **Only places with activity count**: to claim a bench, it must have at least one review or photo (or be new with a photo, see above).
- **Rankings**: groups and users with the most points (14 days), across Spain or in the visible map area.
- **Privacy**: nobody's current location is ever shown; only which group rules a bench and how many points it has.

## How cheating is prevented

Phone location can be spoofed; this version accepts that limit and there are no prizes of real value.

- Distance ≤ 40 m and GPS accuracy ≤ 30 m, checked on the server.
- Impossible speed between two consecutive check-ins (> 150 km/h): rejected.
- Maximum of 10 different benches per person per day.
- Each person checks in with their own session; you can't check in «for» someone else.

## Data (`poyo` schema)

```sql
create table poyo.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 24),
  color text not null check (color ~ '^#[0-9a-f]{6}$'),
  created_by uuid not null references poyo.profiles(id),
  created_at timestamptz not null default now()
);
create unique index poyo_groups_name on poyo.groups (lower(name));

create table poyo.group_members (
  group_id uuid not null references poyo.groups(id) on delete cascade,
  user_id uuid not null unique references poyo.profiles(id) on delete cascade,   -- one group per person
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table poyo.checkins (
  id uuid primary key default gen_random_uuid(),
  place_id text not null references poyo.places(id) on delete cascade,
  user_id uuid not null references poyo.profiles(id) on delete cascade,
  group_id uuid not null references poyo.groups(id) on delete cascade,
  at timestamptz not null default now(),
  lat double precision not null, lng double precision not null, accuracy real,
  points smallint not null check (points between 1 and 9),
  kind text not null default 'visit' check (kind in ('visit', 'new_place')),
  day date not null default (now() at time zone 'Europe/Madrid')::date,
  unique (place_id, user_id, day)
);
create index poyo_checkins_place on poyo.checkins (place_id, at desc);
create index poyo_checkins_group on poyo.checkins (group_id, at desc);
```

Who rules each bench is stored in `poyo.place_control` and re-evaluated on every check-in using the score of the last 14 days (with age weighting).

## API

| Method and route | What it does |
|---|---|
| `POST /api/groups` · `POST /api/groups/join {code}` · `POST /api/groups/leave` · `GET /api/groups/mine` | create a group, join with a code, leave, view mine |
| `POST /api/places/:id/checkin` `{lat, lng, accuracy}` | check-in; returns points earned and who rules |
| `GET /api/places/:id` (already exists) | adds `control: { group, score, nextRival }` |
| `GET /api/places` (already exists) | adds `baseColor` and `baseGroup`: the marker carries the ring of the ruling group |
| `GET /api/game/ranking` | groups and people with the most points (14 days) |

## Screens

- **Map**: owned benches carry a ring in the group's color; legend with nearby groups.
- **Bench card**: who rules, their points, how far behind the runner-up is, and the **«Hacer check-in»** (Check in) button (active only when nearby).
- **Game tab**: my group (members, bases we hold, bases in danger), create/invite, and the rankings.

## Review of place additions and removals

- **Addition**: a new place is immediately visible to its creator, marked «sin verificar» (unverified); it becomes verified when another person confirms it with location and a photo within 40 m, or an admin approves it. Status in `poyo.places.status` (`pending` | `active` | `hidden`).
- **Removal**: «Ya no existe» (No longer exists) button on the card (`poyo.place_flags`). With 3 reports from different people, or 1 from an admin, the place becomes `hidden` (reversible, shown in the Mod tab). Nothing is deleted from OSM.
- Limits: additions and reports per person per day; a place with an active base needs 5 reports.

## Phases

1. **Core** *(done)*: groups with a code, check-in with anti-cheat, points, control, rings on the map and a global ranking of groups and people. Requires migrating the tables in production.
2. **Rankings by area** *(done)*, **badges** («Madrugador» Early Bird, «Rey del atardecer» Sunset King, «Fiel 30 días» 30-Day Loyal, «Explorador» Explorer, on the profile) and a «your base is in danger» alert (⚠️ on the Game button and in the bases list).
3. **Place review** *(done)*: `places.status`, «Sin verificar» (Unverified) + confirming by being there (another person or a moderator), «Ya no existe» (No longer exists; 3 people, 5 if it has a base, 1 moderator), new benches at least 15 m apart, a new bench claimed with a photo (+5) that loses the bonus if hidden, and the Mod tab with pending and hidden places. Requires the `status`, `kind` and `place_flags` migration.

## Decisions made

Only benches and picnic tables · check-in by phone location · groups of 2 to 5 · 14-day window with a 5-day half-life · conquest with a 20 % margin · small first version (phase 1).
