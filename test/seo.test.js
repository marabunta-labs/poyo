// SEO routes: robots, sitemap, static pages and HSTS. Starts the server with stub env (no DB or Supabase is contacted).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const os = require('node:os');
const PORT = 4300 + Math.floor(Math.random() * 500);
const base = `http://127.0.0.1:${PORT}`;
let child;
before(async () => {
  child = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT, DATABASE_URL: 'postgresql://stub:stub@127.0.0.1:1/stub', SUPABASE_URL: 'http://127.0.0.1:1', SUPABASE_ANON_KEY: 'stub', DATA_DIR: os.tmpdir() }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(base + '/robots.txt'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
});
after(() => child.kill());
const get = (p) => fetch(base + p);
test('robots.txt points to the sitemap and blocks /api/', async () => {
  const r = await get('/robots.txt'); const t = await r.text();
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /text\/plain/);
  assert.match(t, /Disallow: \/api\//); assert.match(t, /Sitemap: https:\/\/poyo-megc\.onrender\.com\/sitemap\.xml/);
});
test('sitemap.xml lists the indexable pages', async () => {
  const r = await get('/sitemap.xml'); const t = await r.text();
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /xml/);
  for (const p of ['/', '/que-es-poyo', '/privacidad']) assert.ok(t.includes(`<loc>https://poyo-megc.onrender.com${p}</loc>`), p);
});
test('/privacidad and /que-es-poyo are served as HTML with a canonical', async () => {
  for (const p of ['/privacidad', '/que-es-poyo']) {
    const r = await get(p); const t = await r.text();
    assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /text\/html/);
    assert.ok(t.includes(`<link rel="canonical" href="https://poyo-megc.onrender.com${p}">`), p);
    assert.match(t, /<h1>/);
  }
});
test('home carries the metadata, GA script and links', async () => {
  const t = await (await get('/')).text();
  for (const s of ['name="description"', 'rel="canonical"', 'og:image', 'application/ld+json', 'google-site-verification', 'data-ga-id="G-3GB2DK9PMS"', 'href="/que-es-poyo"', 'href="/privacidad"', 'marabunta-labs.vercel.app']) assert.ok(t.includes(s), s);
  assert.equal((await get('/consent-ga.js')).status, 200);
  assert.equal((await get('/og-image.png')).status, 200);
});
test('HSTS is sent, unknown paths still 404 and /api/ is still routed', async () => {
  const r = await get('/'); assert.match(r.headers.get('strict-transport-security'), /max-age=\d+/);
  assert.equal((await get('/nope')).status, 404);
  const api = await get('/api/config'); assert.equal(api.status, 200); assert.ok(api.headers.get('strict-transport-security'));
});
test('a database outage gives a 500 and does not bring the server down', async () => {
  // The stub DATABASE_URL is unreachable, so any query fails with ECONNREFUSED.
  const r = await get('/api/places');
  assert.equal(r.status, 500);
  assert.equal((await get('/robots.txt')).status, 200);
});
