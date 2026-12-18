import type { Board } from './wiring-format.ts';

export interface RoutePoint { x: number; y: number }
export interface PinPosition extends RoutePoint { dx: number; dy: number }
export interface RouteObstacle { x: number; y: number; width: number; height: number }

const CELL = 24;
const CLEARANCE = 14;
const STUB = 42;
const DIRECTIONS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
const keyOf = (x: number, y: number, d: number) => `${x},${y},${d}`;
const inside = (p: RoutePoint, r: RouteObstacle) => p.x > r.x && p.x < r.x + r.width && p.y > r.y && p.y < r.y + r.height;
const segmentHits = (a: RoutePoint, b: RoutePoint, r: RouteObstacle) => a.x === b.x
  ? a.x > r.x && a.x < r.x + r.width && Math.max(Math.min(a.y, b.y), r.y) < Math.min(Math.max(a.y, b.y), r.y + r.height)
  : a.y > r.y && a.y < r.y + r.height && Math.max(Math.min(a.x, b.x), r.x) < Math.min(Math.max(a.x, b.x), r.x + r.width);
const blocked = (p: RoutePoint, obstacles: RouteObstacle[]) => obstacles.some(r => inside(p, r));

function heapPush(heap: Array<{ key: string; score: number }>, value: { key: string; score: number }) {
  heap.push(value); let i = heap.length - 1;
  while (i > 0) { const parent = (i - 1) >> 1; if (heap[parent].score <= value.score) break; heap[i] = heap[parent]; i = parent; }
  heap[i] = value;
}
function heapPop(heap: Array<{ key: string; score: number }>) {
  const first = heap[0]; const tail = heap.pop();
  if (heap.length && tail) { let i = 0; while (true) { const left = i * 2 + 1, right = left + 1; if (left >= heap.length) break; const child = right < heap.length && heap[right].score < heap[left].score ? right : left; if (heap[child].score >= tail.score) break; heap[i] = heap[child]; i = child; } heap[i] = tail; }
  return first;
}

function simplify(points: RoutePoint[]) {
  const result: RoutePoint[] = [];
  for (const point of points) {
    const last = result[result.length - 1];
    if (last && last.x === point.x && last.y === point.y) continue;
    const prev = result[result.length - 2];
    if (prev && last && ((prev.x === last.x && last.x === point.x) || (prev.y === last.y && last.y === point.y))) result.pop();
    result.push(point);
  }
  return result;
}

function search(start: RoutePoint, end: RoutePoint, obstacles: RouteObstacle[], previous: RoutePoint[][]): RoutePoint[] | null {
  const margin = 120;
  const minX = Math.floor((Math.min(start.x, end.x, ...obstacles.map(r => r.x)) - margin) / CELL);
  const minY = Math.floor((Math.min(start.y, end.y, ...obstacles.map(r => r.y)) - margin) / CELL);
  const maxX = Math.ceil((Math.max(start.x, end.x, ...obstacles.map(r => r.x + r.width)) + margin) / CELL);
  const maxY = Math.ceil((Math.max(start.y, end.y, ...obstacles.map(r => r.y + r.height)) + margin) / CELL);
  const sx = Math.round(start.x / CELL), sy = Math.round(start.y / CELL), ex = Math.round(end.x / CELL), ey = Math.round(end.y / CELL);
  const open: Array<{ key: string; score: number }> = [];
  const cost = new Map<string, number>(); const previousNode = new Map<string, string>();
  const startKey = keyOf(sx, sy, -1); cost.set(startKey, 0); heapPush(open, { key: startKey, score: Math.abs(ex - sx) + Math.abs(ey - sy) });
  let found: string | null = null; let visited = 0;
  while (open.length && visited++ < 30000) {
    const current = heapPop(open)!; const [x, y, dir] = current.key.split(',').map(Number); const g = cost.get(current.key);
    if (g === undefined) continue;
    if (x === ex && y === ey) { found = current.key; break; }
    for (let d = 0; d < DIRECTIONS.length; d++) {
      const [dx, dy] = DIRECTIONS[d]; const nx = x + dx, ny = y + dy;
      if (nx < minX || nx > maxX || ny < minY || ny > maxY) continue;
      const point = { x: nx * CELL, y: ny * CELL };
      if (blocked(point, obstacles)) continue;
      const from = { x: x * CELL, y: y * CELL };
      const crossing = previous.some(route => route.slice(1).some((p, i) => segmentHits(from, point, { x: Math.min(route[i].x, p.x) - 3, y: Math.min(route[i].y, p.y) - 3, width: Math.abs(route[i].x - p.x) + 6, height: Math.abs(route[i].y - p.y) + 6 })));
      const next = keyOf(nx, ny, d); const nextCost = g + 1 + (dir !== -1 && dir !== d ? 3 : 0) + (crossing ? 12 : 0);
      if (nextCost >= (cost.get(next) ?? Infinity)) continue;
      cost.set(next, nextCost); previousNode.set(next, current.key);
      heapPush(open, { key: next, score: nextCost + Math.abs(ex - nx) + Math.abs(ey - ny) });
    }
  }
  if (!found) return null;
  const cells: RoutePoint[] = []; let cursor: string | undefined = found;
  while (cursor) { const [x, y] = cursor.split(',').map(Number); cells.push({ x: x * CELL, y: y * CELL }); cursor = previousNode.get(cursor); }
  cells.reverse();
  return simplify(cells);
}

export function routeWire(from: PinPosition, to: PinPosition, boards: Board[], boardSizes: Record<string, { w: number; h: number }>, previous: RoutePoint[][] = []): RoutePoint[] {
  const source = { x: from.x + from.dx * STUB, y: from.y + from.dy * STUB };
  const target = { x: to.x + to.dx * STUB, y: to.y + to.dy * STUB };
  const obstacles = boards.map(board => {
    const size = boardSizes[board.id] ?? { w: board.width, h: board.height };
    return { x: board.x - CLEARANCE, y: board.y - CLEARANCE, width: size.w + CLEARANCE * 2, height: size.h + CLEARANCE * 2 };
  });
  const path = search(source, target, obstacles, previous);
  if (!path) return [];
  const first = path[0], last = path[path.length - 1];
  return simplify([from, source, { x: first.x, y: source.y }, first, ...path.slice(1), { x: last.x, y: target.y }, target, to]);
}

export function orthogonalPath(points: RoutePoint[]): string {
  return points.map((point, index) => `${index ? 'L' : 'M'}${point.x} ${point.y}`).join(' ');
}

/** Route the newest wire over earlier perpendicular routes with a schematic-style bridge. */
export function orthogonalPathWithBridges(points: RoutePoint[], earlierRoutes: RoutePoint[][]): string {
  if (points.length < 2 || !earlierRoutes.length) return orthogonalPath(points);
  const segments = points.slice(1).map((to, index) => ({ from: points[index], to }));
  const bridges = new Map<number, number[]>();
  segments.forEach(({ from, to }, index) => {
    const vertical = from.x === to.x;
    if (!vertical && from.y !== to.y) return;
    for (const route of earlierRoutes) for (let i = 1; i < route.length; i++) {
      const a = route[i - 1], b = route[i];
      const priorVertical = a.x === b.x;
      if (priorVertical === vertical) continue;
      const x = vertical ? from.x : a.x, y = vertical ? a.y : from.y;
      const crosses = vertical
        ? x > Math.min(a.x, b.x) && x < Math.max(a.x, b.x) && y > Math.min(from.y, to.y) && y < Math.max(from.y, to.y)
        : y > Math.min(a.y, b.y) && y < Math.max(a.y, b.y) && x > Math.min(from.x, to.x) && x < Math.max(from.x, to.x);
      if (crosses) {
        const list = bridges.get(index) ?? [];
        list.push(vertical ? y : x);
        bridges.set(index, list);
      }
    }
  });
  if (!bridges.size) return orthogonalPath(points);

  let d = `M${points[0].x} ${points[0].y}`;
  segments.forEach(({ from, to }, index) => {
    const vertical = from.x === to.x;
    const direction = vertical ? Math.sign(to.y - from.y) : Math.sign(to.x - from.x);
    const crossings = [...new Set(bridges.get(index) ?? [])].sort((a, b) => (a - b) * direction);
    let cursor = vertical ? from.y : from.x;
    for (let i = 0; i < crossings.length; i++) {
      const at = crossings[i];
      const previous = crossings[i - 1], next = crossings[i + 1];
      const room = Math.min(Math.abs(at - cursor), Math.abs((vertical ? to.y : to.x) - at), previous === undefined ? Infinity : Math.abs(at - previous) / 2, next === undefined ? Infinity : Math.abs(next - at) / 2);
      const radius = Math.min(9, room * 0.45);
      if (radius < 1) continue;
      const before = at - direction * radius, after = at + direction * radius;
      d += vertical ? ` L${from.x} ${before} C${from.x + radius * 1.7} ${before},${from.x + radius * 1.7} ${after},${from.x} ${after}`
        : ` L${before} ${from.y} C${before} ${from.y - radius * 1.7},${after} ${from.y - radius * 1.7},${after} ${from.y}`;
      cursor = after;
    }
    d += vertical ? ` L${to.x} ${to.y}` : ` L${to.x} ${to.y}`;
  });
  return d;
}

export function wireLabelAnchor(points: RoutePoint[], label: string): RoutePoint & { rotation: number } | null {
  if (!points.length || !label) return null;
  const minimum = label.length * 6.5 + 18;
  const segments = points.slice(1).map((point, i) => {
    const previous = points[i];
    const horizontal = previous.y === point.y;
    return { length: Math.abs(horizontal ? point.x - previous.x : point.y - previous.y), horizontal, x: (previous.x + point.x) / 2, y: (previous.y + point.y) / 2 };
  }).filter(segment => segment.length > 0);
  const fitting = segments.filter(segment => segment.length >= minimum);
  const candidates = fitting.length ? fitting : segments;
  if (!candidates.length) return null;
  const selected = candidates.sort((a, b) => Number(b.horizontal) - Number(a.horizontal) || b.length - a.length)[0];
  return { x: selected.x, y: selected.y + (selected.horizontal ? -8 : 0), rotation: selected.horizontal ? 0 : -90 };
}
