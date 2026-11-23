#!/usr/bin/env node
// Deletes from Supabase Storage the photos Poyo recorded in poyo.photo_trash (deleted reviews or accounts, replaced avatars).
// The Poyo server is not allowed to delete from Storage, so this runs separately (cron / GitHub Action).
// Requires: DATABASE_URL (poyo_app role), SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (the service key, only used here).
const { Pool } = require('pg');
const { DATABASE_URL, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!DATABASE_URL || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) { console.error('Missing DATABASE_URL, SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY'); process.exit(1); }
(async () => {
  const pool = new Pool({ connectionString: DATABASE_URL });
  const { rows } = await pool.query('select path from poyo.photo_trash order by created_at limit 500');
  if (!rows.length) { console.log('Nothing to purge'); return pool.end(); }
  const r = await fetch(`${SUPABASE_URL.replace(/\/$/, '')}/storage/v1/object/poyo-photos`, {
    method: 'DELETE', headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + SUPABASE_SERVICE_ROLE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: rows.map((x) => x.path) }),
  });
  if (!r.ok) { console.error('Storage responded', r.status, await r.text()); process.exit(1); }
  await pool.query('delete from poyo.photo_trash where path = any($1)', [rows.map((x) => x.path)]);
  console.log(`Purged ${rows.length} photos`);
  await pool.end();
})();
