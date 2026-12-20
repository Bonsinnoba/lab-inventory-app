import { isJunctionRef, junctionLabel, type WiringDiagram, type Wire } from './wiring-format.ts';

export interface WiringBenchStep {
  id: string;
  instruction: string;
  from: string;
  to: string;
  color: string;
}

const progressKey = (resourceId: string, accountId: string) => `labos.wiring.bench.v1:${accountId}:${resourceId}`;

export function wiringBenchSteps(diagram: WiringDiagram): WiringBenchStep[] {
  const boards = new Map(diagram.boards.map(board => [board.id, board]));
  const pinName = (boardId: string, pinId: string) => {
    const board = boards.get(boardId);
    const pin = board?.pins.find(item => item.id === pinId);
    if (!board || !pin) throw new Error('A wire points to a missing board or pin');
    return `${board.name} ${pin.name}`;
  };
  const describe = (wire: Wire): WiringBenchStep => {
    const label = (endpoint: Wire['from']) => isJunctionRef(endpoint)
      ? `join point ${junctionLabel(diagram, endpoint.junction)}`
      : pinName(endpoint.board, endpoint.pin);
    const from = label(wire.from);
    const to = label(wire.to);
    return { id: wire.id, from, to, color: wire.color, instruction: `Connect ${from} to ${to} using ${wiringBenchColorName(wire.color)} wire.` };
  };
  return diagram.wires.map(describe);
}

export function loadWiringBenchProgress(resourceId: string, accountId: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(progressKey(resourceId, accountId)) ?? '[]');
    return Array.isArray(value) && value.every(id => typeof id === 'string') ? [...new Set(value)] : [];
  } catch {
    return [];
  }
}

export function saveWiringBenchProgress(resourceId: string, accountId: string, completedIds: string[]): boolean {
  try { localStorage.setItem(progressKey(resourceId, accountId), JSON.stringify([...new Set(completedIds)])); return true; }
  catch { return false; }
}

export function wiringBenchColorName(color: string): string {
  const common: Record<string, string> = {
    '#dc2626': 'red', '#ef4444': 'red', '#2563eb': 'blue', '#3b82f6': 'blue',
    '#eab308': 'yellow', '#facc15': 'yellow', '#16a34a': 'green', '#22c55e': 'green',
    '#111827': 'black', '#6b7280': 'grey', '#ffffff': 'white', '#f97316': 'orange',
  };
  return common[color.toLowerCase()] ?? color;
}
