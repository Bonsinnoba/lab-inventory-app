import { endpointLabel, isJunctionRef, wireColor, type Board, type PinRef, type WiringDiagram, type Wire, type WireEndpoint } from './wiring-format.ts';
import { deriveWiringNets } from './wiring-nets.ts';

const COLORS: Record<string, string> = { red: '#dc2626', blue: '#2563eb', green: '#16a34a', yellow: '#eab308', orange: '#ea580c', purple: '#9333ea', black: '#111827', white: '#f9fafb' };
const pinKey = (ref: PinRef) => JSON.stringify([ref.board, ref.pin]);
const endpointKey = (endpoint: WireEndpoint) => isJunctionRef(endpoint) ? `j:${endpoint.junction}` : pinKey(endpoint);

function resolveEndpoint(raw: string, boards: Board[]): { ref?: PinRef; error?: string } {
  const matches: Array<{ board: Board; pinName: string }> = [];
  for (const board of boards) if (raw.startsWith(`${board.name}.`)) matches.push({ board, pinName: raw.slice(board.name.length + 1) });
  const pins = matches.flatMap(({ board, pinName }) => board.pins.filter(pin => pin.name === pinName).map(pin => ({ board, pin })));
  if (pins.length > 1) return { error: `ambiguous endpoint “${raw}”; use a board with a unique name` };
  if (pins.length === 1) return { ref: { board: pins[0].board.id, pin: pins[0].pin.id } };
  if (!matches.length) return { error: `board not found for “${raw}”` };
  return { error: `pin not found for “${raw}”` };
}

// Wire lines name junction endpoints "Junction Jn"; a trailing "# Nets" comment
// section lists the pin set on each net so junction diagrams stay readable.
// Import reads only "Board.Pin -> Board.Pin" lines: it never creates junctions
// and never removes existing ones (junction lines are reported, not imported).
export function wiringText(diagram: WiringDiagram): string {
  const rows = diagram.wires.map(wire => {
    const color = Object.entries(COLORS).find(([, hex]) => hex.toLowerCase() === wire.color.toLowerCase())?.[0] ?? wire.color;
    return `${endpointLabel(diagram, wire.from)} -> ${endpointLabel(diagram, wire.to)}${color ? ` (${color})` : ''}`;
  });
  const nets = deriveWiringNets(diagram)
    .map(net => ({ name: net.name, pins: net.pins.map(ref => endpointLabel(diagram, ref)), junctions: net.junctions.length }))
    .filter(net => net.junctions > 0 && net.pins.length > 1);
  if (!nets.length) return rows.join('\n');
  return [...rows, '', '# Nets (pins joined through junctions)', ...nets.map(net => `# ${net.name}: ${net.pins.join(' + ')}`)].join('\n');
}

export function importWiringText(diagram: WiringDiagram, text: string, makeId: () => string = () => crypto.randomUUID()): { wires: Wire[]; issues: string[] } {
  const wires: Wire[] = [], issues: string[] = [];
  const existingPairs = new Set(diagram.wires.map(wire => [endpointKey(wire.from), endpointKey(wire.to)].sort().join('|')));
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    const value = line.trim(); if (!value || value.startsWith('#')) continue;
    const match = value.match(/^(.+?)\s*->\s*(.+?)(?:\s+\(([^()]*)\))?$/);
    if (!match) { issues.push(`Line ${index + 1}: use Board.Pin -> Board.Pin (colour)`); continue; }
    if (/^Junction J/i.test(match[1].trim()) || /^Junction J/i.test(match[2].trim())) { issues.push(`Line ${index + 1}: junction endpoints cannot be imported`); continue; }
    const from = resolveEndpoint(match[1].trim(), diagram.boards), to = resolveEndpoint(match[2].trim(), diagram.boards);
    if (from.error || to.error) { issues.push(`Line ${index + 1}: ${[from.error, to.error].filter(Boolean).join('; ')}`); continue; }
    if (pinKey(from.ref!) === pinKey(to.ref!)) { issues.push(`Line ${index + 1}: a pin cannot connect to itself`); continue; }
    const pair = [pinKey(from.ref!), pinKey(to.ref!)].sort().join('|');
    if (existingPairs.has(pair)) { issues.push(`Line ${index + 1}: those pins are already connected`); continue; }
    let color: string | undefined;
    const rawColor = match[3]?.trim();
    if (rawColor) {
      color = COLORS[rawColor.toLowerCase()] ?? (/^#[0-9a-f]{6}$/i.test(rawColor) ? rawColor : undefined);
      if (!color) { issues.push(`Line ${index + 1}: unknown colour “${rawColor}”`); continue; }
    }
    const fromPin = diagram.boards.find(board => board.id === from.ref!.board)!.pins.find(pin => pin.id === from.ref!.pin)!;
    const toPin = diagram.boards.find(board => board.id === to.ref!.board)!.pins.find(pin => pin.id === to.ref!.pin)!;
    wires.push({ id: makeId(), from: from.ref!, to: to.ref!, color: color ?? wireColor(fromPin, toPin) });
    existingPairs.add(pair);
  }
  return { wires, issues };
}
