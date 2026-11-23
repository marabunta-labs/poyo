// Uploads the photos in data/review/crops (the "exists" verdicts from tools/review) as reviews by the demo accounts of each place's region.
//   node scripts/seed-photos.js <output> <user-regions.json>   → 01-places.sql, 02-reviews.sql and manifest.json (photo → Storage path). Does not touch any database.
//   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/seed-photos.js --upload <output>   → uploads the manifest's JPGs to Storage (repeatable).
// user-regions.json: [{ user_id, region }] of the demo accounts, e.g. "select r.user_id, round(p.lat/1.5)||','||round(p.lng/1.5) as region from poyo.reviews r
// join poyo.profiles u on u.id = r.user_id and u.is_seed join poyo.places p on p.id = r.place_id group by 1, 2" (the region is the one from seed-demo.js).
// Review the .sql files and run them as owner (marabunta-db/scripts/sbsql.sh). Deterministic, with on conflict do nothing.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { CRITERIA } = require('../criteria');

const DATA = path.join(__dirname, '..', 'data');
const CROPS = path.join(DATA, 'review', 'crops');
const BUCKET = 'poyo-photos';

if (process.argv[2] === '--upload') {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: KEY } = process.env;
  const dir = process.argv[3];
  if (!SUPABASE_URL || !KEY || !dir) { console.error('Usage: SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/seed-photos.js --upload <output>'); process.exit(1); }
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  (async () => {
    let ok = 0;
    for (const [crop, dest] of Object.entries(manifest)) {
      const r = await fetch(`${SUPABASE_URL.replace(/\/$/, '')}/storage/v1/object/${BUCKET}/${dest}`, {
        method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'image/jpeg', 'x-upsert': 'true' }, body: fs.readFileSync(path.join(CROPS, crop)),
      });
      if (!r.ok) { console.error(crop, r.status, await r.text()); process.exit(1); }
      ok++;
    }
    console.log(`${ok} photos uploaded to ${BUCKET}`);
  })();
  return;
}

const OUT = process.argv[2], UR = process.argv[3];
if (!OUT || !UR) { console.error('Usage: node scripts/seed-photos.js <output> <user-regions.json>'); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });

let seed = 20261123;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;
const TYPE = { b: 'bench', p: 'picnic', f: 'fountain', s: 'shop' };
const region = (lat, lng) => Math.round(lat / 1.5) + ',' + Math.round(lng / 1.5);

const dumpPath = path.join(DATA, 'osm', fs.existsSync(path.join(DATA, 'osm', 'spain.json')) ? 'spain.json' : 'spain.json.gz');
const raw = fs.readFileSync(dumpPath);
const byId = new Map(JSON.parse((dumpPath.endsWith('.gz') ? zlib.gunzipSync(raw) : raw).toString('utf8')).items.map((it) => [it[0], it]));
const verdicts = JSON.parse(fs.readFileSync(path.join(DATA, 'review', 'verdicts.json'), 'utf8'));
const usersByRegion = new Map();
for (const { user_id, region: r } of JSON.parse(fs.readFileSync(UR, 'utf8'))) (usersByRegion.get(r) || usersByRegion.set(r, []).get(r)).push(user_id);

// Mid-to-high tone texts (these places exist and someone bothered to photograph them). Spanish on purpose: this is demo data.
const TEXT = {
  bench: ['Muy buen sitio para descansar, con tranquilidad.', 'Cómodo y bien situado. Repetiré.', 'Normalito: sirve para un descanso corto.', 'Ideal para leer un rato.', 'Un banco más, pero tranquilo.', ''],
  picnic: ['Perfecta para comer en grupo, con espacio.', 'Mesa amplia y tranquila.', 'Sirve para una comida rápida.', ''],
  fountain: ['Agua fresquita y buen caudal.', 'Funciona bien, de lo mejor de la zona.', 'Funciona, aunque el agua sale templada.', 'Imprescindible en la ruta.', ''],
  shop: ['Buen surtido y precios razonables.', 'Lo básico, con horario correcto.', 'Trato excelente y producto fresco.', ''],
};
const SOON = Date.now(), DAY = 864e5;
const places = [], reviews = [], manifest = {};
let skipped = 0;
for (const [id, v] of Object.entries(verdicts)) {
  if (!v.crop || v.verdict !== 'exists') continue;
  const it = byId.get(id);
  const near = (d) => usersByRegion.get(region(it?.[1] + d[0] * 1.5, it?.[2] + d[1] * 1.5));
  const pool = it && (near([0, 0]) || near([1, 0]) || near([-1, 0]) || near([0, 1]) || near([0, -1]));
  if (!it || !pool || !fs.existsSync(path.join(CROPS, v.crop))) { skipped++; continue; }
  const type = TYPE[it[3]], uid = pick(pool);
  const name = crypto.createHash('md5').update('poyo-seed-photo-' + id).digest('base64url');
  manifest[v.crop] = `${uid}/${name}.jpg`;
  const rating = 3 + Math.floor(rnd() * 3);
  const ratings = {};
  for (const k of CRITERIA[type]) if (rnd() < 0.6) ratings[k] = Math.max(1, Math.min(5, rating + Math.round(rnd() * 2 - 1)));
  places.push(`(${lit(id)}, ${it[1]}, ${it[2]}, ${lit((it[4] || '').slice(0, 80))}, '${type}')`);
  reviews.push(`(${lit(id)}, ${lit(uid)}, ${rating}, ${lit(JSON.stringify(ratings))}::jsonb, ${lit(pick(TEXT[type]))}, array[${lit(manifest[v.crop])}], ${lit(new Date(SOON - Math.floor(rnd() * 150 * DAY)).toISOString())})`);
}
fs.writeFileSync(path.join(OUT, '01-places.sql'), `insert into poyo.places (id, lat, lng, name, type) values\n${places.join(',\n')}\non conflict do nothing;\n`);
fs.writeFileSync(path.join(OUT, '02-reviews.sql'), `insert into poyo.reviews (place_id, user_id, rating, ratings, text, photos, created_at) values\n${reviews.join(',\n')}\non conflict do nothing;\n`);
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1));
console.log(`${reviews.length} reviews with photo (${skipped} skipped) → ${OUT}`);
