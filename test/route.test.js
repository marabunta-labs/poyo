// Stop-routing logic, with a fake "routing service" that joins the points in a straight line.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { planRoute, meters } = require('../routes.js');

const LAT = 37.17, DLNG = 1 / (111320 * Math.cos((LAT * Math.PI) / 180)); // degrees of longitude per meter
const at = (east, north = 0) => [LAT + north / 111320, -3.6 + east * DLNG]; // point `east` m east and `north` m north of the start
const site = (id, east, north = 0) => ({ id, lat: at(east, north)[0], lng: at(east, north)[1], type: 'bench' });
const fake = () => { const calls = []; return { calls, route: async (pts) => {
  calls.push(pts);
  const coords = []; pts.forEach((p, i) => { if (!i) return coords.push(p); for (let k = 1; k <= 20; k++) coords.push(pts[i - 1].map((v, j) => v + ((p[j] - v) * k) / 20)); });
  const distance = pts.slice(1).reduce((s, p, i) => s + meters(pts[i], p), 0);
  return { coords, distance, duration: distance / 1.3 };
} }; };

test('route that already complies: asks for nothing more', async () => {
  const f = fake();
  const r = await planRoute({ from: at(0), to: at(600), limit: 250, sites: [site('a', 200), site('b', 400)], route: f.route });
  assert.equal(f.calls.length, 1); assert.equal(r.ok, true); assert.deepEqual(r.stops.map((s) => s.id), ['a', 'b']);
  assert.ok(r.maxGap <= 250 && r.maxGap >= 190);
});

test('adds a slightly off-route bench to split a long leg', async () => {
  const f = fake();
  const r = await planRoute({ from: at(0), to: at(400), limit: 250, sites: [site('lejos', 200, 80)], route: f.route });
  assert.equal(r.ok, true);
  assert.deepEqual(r.stops.map((s) => s.id), ['lejos']);
  assert.equal(f.calls.length, 2); assert.equal(f.calls[1].length, 3); // start, bench, end
  assert.ok(r.distance > 400);
});

test('no benches nearby: returns the route and the leg that is still long', async () => {
  const f = fake();
  const r = await planRoute({ from: at(0), to: at(1000), limit: 250, sites: [site('a', 300), site('lejisimos', 500, 400)], route: f.route });
  assert.equal(r.ok, false); assert.equal(r.stops.length, 1);
  assert.deepEqual(r.gaps.map((g) => [g.from, g.to]).map(([a, b]) => b - a > 250), r.gaps.map(() => true));
  assert.ok(r.maxGap > 250);
});

test('a bench the router does not keep on the route is not retried endlessly', async () => {
  const stuck = async (pts) => ({ coords: [pts[0], pts[pts.length - 1]], distance: meters(pts[0], pts[pts.length - 1]), duration: 1 }); // ignores the intermediate points
  const r = await planRoute({ from: at(0), to: at(1000), limit: 250, sites: [site('x', 200, 60), site('y', 450, 60)], route: stuck });
  assert.equal(r.ok, false);
});

test('multiple constraints: requests benches and fountains in a single query and gives a maximum leg per type', async () => {
  const f = fake();
  const fuente = (id, e, n = 0) => ({ ...site(id, e, n), type: 'fountain' });
  const r = await planRoute({ from: at(0), to: at(400), route: f.route, constraints: [
    { id: 'bench', limit: 350, sites: [site('b', 100, 70)] },
    { id: 'fountain', limit: 350, sites: [fuente('f', 240, -70)] },
  ] });
  assert.deepEqual(r.stops.map((s) => s.type), ['bench', 'fountain']); // in route order
  assert.deepEqual(Object.keys(r.maxGaps).sort(), ['bench', 'fountain']);
  assert.equal(f.calls[1].length, 4); // start, bench, fountain, end
});

test('one constraint is met and another is not: ok=false and the gap says which type', async () => {
  const f = fake();
  const r = await planRoute({ from: at(0), to: at(500), route: f.route, constraints: [
    { id: 'bench', limit: 300, sites: [site('b', 250)] },
    { id: 'fountain', limit: 300, sites: [] },
  ] });
  assert.equal(r.ok, false); assert.deepEqual([...new Set(r.gaps.map((g) => g.kind))], ['fountain']);
});

test('if the benches are all near the end of the gap, it splits the gap anyway (even if it does not reach the limit)', async () => {
  const f = fake();
  const r = await planRoute({ from: at(0), to: at(600), limit: 250, sites: [site('tarde', 400, 60)], route: f.route });
  assert.equal(r.ok, false); // 404 m to the bench: still over the limit…
  assert.deepEqual(r.stops.map((s) => s.id), ['tarde']); // …but the 600 m gap is split
  assert.ok(r.maxGap < 600);
});

test('a long detour that barely improves things is not accepted', async () => {
  const f = fake();
  // the bench is 140 m from the route: going there and back costs ~280 m extra to gain ~10 m of leg
  const r = await planRoute({ from: at(0), to: at(300), limit: 250, sites: [site('rodeo', 250, 140)], route: f.route });
  assert.equal(r.stops.length, 0); assert.equal(r.distance < 310, true); // keeps the direct route
});
