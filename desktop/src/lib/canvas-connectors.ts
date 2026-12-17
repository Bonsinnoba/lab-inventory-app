import type { CanvasBlock, CanvasConnector } from '../api/canvas';

type Rect = Pick<CanvasBlock, 'x' | 'y' | 'width' | 'height'>;
type Point = { x: number; y: number };

export function connectorLanes(connectors: readonly CanvasConnector[]) {
  const pairs = new Map<string, CanvasConnector[]>();
  for (const connector of connectors) {
    const pair = [connector.source_block_id, connector.target_block_id].sort().join(':');
    const group = pairs.get(pair) ?? [];
    group.push(connector);
    pairs.set(pair, group);
  }
  return [...pairs.values()].flatMap(group => group.sort((a, b) => a.id.localeCompare(b.id))
    .map((connector, index) => ({ connector, lane: index - (group.length - 1) / 2 })));
}

function center(rect: Rect): Point {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

function edge(rect: Rect, from: Point, toward: Point): Point {
  const dx = toward.x - from.x, dy = toward.y - from.y;
  const scale = Math.min(rect.width / 2 / Math.abs(dx), rect.height / 2 / Math.abs(dy), 1e6);
  return { x: from.x + dx * scale, y: from.y + dy * scale };
}

export function connectorCurve(source: Rect, target: Rect, lane: number, forward: boolean) {
  const a = center(source), b = center(target);
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  // Opposite directions share the same lanes, so each pair uses one normal.
  const bend = lane * 72 * (forward ? 1 : -1);
  const control = { x: (a.x + b.x) / 2 - dy / length * bend, y: (a.y + b.y) / 2 + dx / length * bend };
  const start = edge(source, a, control), end = edge(target, b, control);
  return {
    path: `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}`,
    x: (start.x + 2 * control.x + end.x) / 4,
    y: (start.y + 2 * control.y + end.y) / 4,
  };
}
