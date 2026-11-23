#!/usr/bin/env node
// Compares two OSM dumps (.json or .json.gz) and writes a Markdown summary: node scripts/osm-diff.js old new
const fs = require('fs');
const zlib = require('zlib');
const load = (f) => { const raw = fs.readFileSync(f); return JSON.parse((f.endsWith('.gz') ? zlib.gunzipSync(raw) : raw).toString('utf8')).items; };
const KIND = { b: 'benches', p: 'picnic tables', f: 'fountains', s: 'shops' };
const [oldF, newF] = process.argv.slice(2);
if (!oldF || !newF) { console.error('Usage: node scripts/osm-diff.js <old> <new>'); process.exit(1); }
const a = load(oldF), b = load(newF);
const ids = (l) => new Map(l.map((x) => [x[0], x]));
const A = ids(a), B = ids(b);
const added = b.filter((x) => !A.has(x[0])), removed = a.filter((x) => !B.has(x[0]));
const by = (l, k) => l.filter((x) => x[3] === k).length;
console.log(`## OpenStreetMap dump\n\nBefore: **${a.length}** places · now: **${b.length}** (${b.length - a.length >= 0 ? '+' : ''}${b.length - a.length}).\n`);
console.log('| | new | removed |\n|---|---|---|');
for (const k of Object.keys(KIND)) console.log(`| ${KIND[k]} | ${by(added, k)} | ${by(removed, k)} |`);
console.log(`\n**Total: +${added.length} / −${removed.length}.** Removed places that have reviews in Poyo will still be shown (they are stored in the database).`);
