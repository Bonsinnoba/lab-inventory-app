// Post-routing lane separation ("nudging"): wires of different nets must not share
// a line. For each cluster of collinear overlapping segments on different nets,
// interior segments are shifted sideways onto distinct tracks. Same-net wires may
// share a lane — they are electrically one wire and draw as one line.
// Reference prototype: wiring-next-reference/wiring-nudge.mjs.
import type { RouteObstacle, RoutePoint } from './wiring-routing.ts';

const EPS = 0.5;
type Route = RoutePoint[];

const clone = (routes: Route[]): Route[] => routes.map(r => r.map(p => ({ x: p.x, y: p.y })));
// Does segment a-b enter the interior of rect r kept clear by margin m
// (positive m shrinks the forbidden area, negative m grows it)?
const inside = (a: RoutePoint, b: RoutePoint, r: RouteObstacle, m: number) => {
  const x0 = r.x + m, x1 = r.x + r.width - m, y0 = r.y + m, y1 = r.y + r.height - m;
  if (a.x === b.x) return a.x > x0 && a.x < x1 && Math.max(Math.min(a.y, b.y), y0) < Math.min(Math.max(a.y, b.y), y1);
  return a.y > y0 && a.y < y1 && Math.max(Math.min(a.x, b.x), x0) < Math.min(Math.max(a.x, b.x), x1);
};
const hitsBoard = (a: RoutePoint, b: RoutePoint, rects: RouteObstacle[], margin: number) => rects.some(r => inside(a, b, r, margin));

export interface LaneOptions {
  nets: Array<string | number>;
  gap?: number;        // preferred lane spacing, default 8
  minGap?: number;     // never tighter than this, default 5
  minStub?: number;    // first/last segment must stay at least this long, default 14
  boardMargin?: number;// segments may not enter a board rect shrunk by this, default 1
  passes?: number;
}

export function separateWireLanes(input: Route[], rects: RouteObstacle[], options: LaneOptions): Route[] {
  const { nets, gap = 8, minGap = 5, minStub = 14, boardMargin = 1, passes = 4 } = options;
  const routes = clone(input);
  for (let pass = 0; pass < passes; pass++) {
    let moved = 0;
    for (const vertical of [true, false]) {
      const c = (p: RoutePoint) => vertical ? p.x : p.y;
      const t = (p: RoutePoint) => vertical ? p.y : p.x;
      interface Seg { ri: number; i: number; lo: number; hi: number; c: number; net: string | number; movable: boolean }
      const segs: Seg[] = [];
      routes.forEach((r, ri) => {
        if (r.length < 2) return;
        for (let i = 0; i < r.length - 1; i++) {
          const a = r[i], b = r[i + 1];
          if ((vertical ? a.x === b.x : a.y === b.y) && t(a) !== t(b))
            segs.push({ ri, i, lo: Math.min(t(a), t(b)), hi: Math.max(t(a), t(b)), c: c(a), net: nets[ri], movable: i >= 1 && i <= r.length - 3 });
        }
      });
      // Cluster segments lying on the same lane coordinate that overlap along it.
      const parent = segs.map((_, k) => k);
      const find = (k: number): number => parent[k] === k ? k : (parent[k] = find(parent[k]));
      for (let x = 0; x < segs.length; x++) for (let y = x + 1; y < segs.length; y++) {
        const s = segs[x], u = segs[y];
        if (Math.abs(s.c - u.c) <= EPS && Math.min(s.hi, u.hi) - Math.max(s.lo, u.lo) > 4 && s.ri !== u.ri) parent[find(x)] = find(y);
      }
      const clusters = new Map<number, Seg[]>();
      segs.forEach((s, k) => { const g = find(k); const list = clusters.get(g) ?? []; list.push(s); clusters.set(g, list); });
      for (const members of clusters.values()) {
        const memberNets = [...new Set(members.map(s => s.net))];
        if (memberNets.length < 2) continue; // same-net wires may share a lane
        const anchored = new Set(members.filter(s => !s.movable).map(s => s.net));
        const movableNets = memberNets.filter(n => !anchored.has(n));
        if (!movableNets.length) continue;
        // Order tracks by where each wire continues so lanes cross as little as possible.
        const dirOf = (s: Seg) => {
          const r = routes[s.ri], a = r[s.i], b = r[s.i + 1], prev = r[s.i - 1], next = r[s.i + 2];
          return Math.sign(c(prev) - c(a)) + Math.sign(c(next) - c(b));
        };
        const score = (n: string | number) => members.filter(s => s.net === n && s.movable).reduce((sum, s) => sum + dirOf(s), 0);
        movableNets.sort((p, q) => score(p) - score(q) || String(p).localeCompare(String(q)));
        const k = movableNets.length + (anchored.size ? 1 : 0);
        for (const laneGap of [gap, minGap]) {
          if (k * laneGap > 200) continue;
          const offsets = new Map<string | number, number>();
          if (anchored.size) movableNets.forEach((n, j) => offsets.set(n, (j % 2 ? -1 : 1) * Math.ceil((j + 1) / 2) * laneGap));
          else movableNets.forEach((n, j) => offsets.set(n, (j - (movableNets.length - 1) / 2) * laneGap));
          const trial = clone(routes);
          for (const s of members) {
            if (!s.movable) continue;
            const off = offsets.get(s.net); if (!off) continue;
            const r = trial[s.ri], a = r[s.i], b = r[s.i + 1];
            if (vertical) { a.x += off; b.x += off; } else { a.y += off; b.y += off; }
          }
          let ok = true;
          for (const s of members) {
            if (!s.movable) continue;
            const r = trial[s.ri];
            for (let i = 0; i < r.length - 1; i++) {
              if (r[i].x !== r[i + 1].x && r[i].y !== r[i + 1].y) { ok = false; break; }
              if (hitsBoard(r[i], r[i + 1], rects, boardMargin)) { ok = false; break; }
            }
            if (!ok) break;
            const first = Math.hypot(r[1].x - r[0].x, r[1].y - r[0].y), last = Math.hypot(r[r.length - 1].x - r[r.length - 2].x, r[r.length - 1].y - r[r.length - 2].y);
            const o = routes[s.ri];
            const keeps = (p0: RoutePoint, p1: RoutePoint, q0: RoutePoint, q1: RoutePoint) => Math.sign(p1.x - p0.x) === Math.sign(q1.x - q0.x) && Math.sign(p1.y - p0.y) === Math.sign(q1.y - q0.y);
            if (first < minStub || last < minStub || !keeps(o[0], o[1], r[0], r[1]) || !keeps(o[o.length - 2], o[o.length - 1], r[r.length - 2], r[r.length - 1])) { ok = false; break; }
          }
          if (ok) { routes.forEach((_, ri) => { routes[ri] = trial[ri]; }); moved++; break; }
        }
      }
    }
    if (!moved) break;
  }
  return routes;
}
