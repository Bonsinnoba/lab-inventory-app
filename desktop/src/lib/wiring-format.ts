// LabOS wiring diagram file (*.wiring.json), versions 1 and 2. Optional metadata
// fields are additive: older v1 readers must retain unknown fields on parse/serialize.
// Version 2 adds canvas notes and wire junctions; files using either are written as 2
// so an older app refuses them instead of silently dropping data.

export type Side = 'left' | 'right' | 'top' | 'bottom';
export type PinType = 'power' | 'ground' | 'signal';
// type is optional: when absent it is guessed from the name.
export interface Pin { id: string; name: string; side: Side; type?: PinType; voltage?: number | 'other'; functions?: string[]; number?: string | number; direction?: 'input' | 'output' | 'bidirectional' }
export interface Board { id: string; name: string; x: number; y: number; width: number; height: number; pins: Pin[]; notes?: string; color?: string; i2cAddress?: string }
export interface PinRef { board: string; pin: string }
// A wire endpoint is a pin or a free junction dot on the canvas.
export interface JunctionRef { junction: string }
export type WireEndpoint = PinRef | JunctionRef;
export interface Junction { id: string; x: number; y: number }
export const NOTE_COLORS = ['yellow', 'blue', 'green', 'red', 'grey'] as const;
export type NoteColor = typeof NOTE_COLORS[number];
// Muted fills that stay readable with dark text in both editor themes and exports.
export const NOTE_COLOR_HEX: Record<NoteColor, string> = { yellow: '#fef3c7', blue: '#dbeafe', green: '#dcfce7', red: '#fee2e2', grey: '#e5e7eb' };
// Greedy word wrap for canvas-note text at ~6.5 px per character (12 px font).
export function wrapNoteText(text: string, width: number): string[] {
  const max = Math.max(8, Math.floor((width - 16) / 6.5));
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      if (word.length > max) { // hard-split words longer than a line
        for (let i = 0; i < word.length; i += max) { if (line) { lines.push(line); line = ''; } lines.push(word.slice(i, i + max)); }
        continue;
      }
      const next = line ? `${line} ${word}` : word;
      if (next.length > max && line) { lines.push(line); line = word; } else line = next;
    }
    lines.push(line);
  }
  return lines;
}
export interface WiringNote { id: string; x: number; y: number; width: number; height: number; text: string; color?: NoteColor }
export const NOTE_MAX = 2000;
export const NOTE_MAX_COUNT = 200;
export const NOTE_MIN_WIDTH = 60;
export const NOTE_MIN_HEIGHT = 30;
export const NOTE_DEFAULT_WIDTH = 180;
export const NOTE_DEFAULT_HEIGHT = 90;
export interface Wire { id: string; from: WireEndpoint; to: WireEndpoint; color: string; label?: string }
export interface WiringNetMetadata { id: string; name: string; color?: string }
export interface WiringDiagram { format: 'labos.wiring'; version: 1 | 2; boards: Board[]; wires: Wire[]; nets?: WiringNetMetadata[]; dismissedChecks?: string[]; junctions?: Junction[]; notes?: WiringNote[] }

export const MAX_BYTES = 4 * 1024 * 1024; // same limit as the current text editor

export const emptyDiagram = (): WiringDiagram => ({ format: 'labos.wiring', version: 1, boards: [], wires: [] });

export const isJunctionRef = (endpoint: WireEndpoint): endpoint is JunctionRef => 'junction' in endpoint;
export const endpointKey = (endpoint: WireEndpoint) => isJunctionRef(endpoint) ? `j:${endpoint.junction}` : `p:${endpoint.board}:${endpoint.pin}`;
// Display name for a junction: J1, J2, ... in file order.
export function junctionLabel(diagram: Pick<WiringDiagram, 'junctions'>, id: string): string {
  const index = (diagram.junctions ?? []).findIndex(j => j.id === id);
  return `J${index < 0 ? '?' : index + 1}`;
}
export function endpointLabel(diagram: Pick<WiringDiagram, 'boards' | 'junctions'>, endpoint: WireEndpoint): string {
  if (isJunctionRef(endpoint)) return `Junction ${junctionLabel(diagram, endpoint.junction)}`;
  const board = diagram.boards.find(b => b.id === endpoint.board);
  const pin = board?.pins.find(p => p.id === endpoint.pin);
  return `${board?.name ?? endpoint.board}.${pin?.name ?? endpoint.pin}`;
}
// The version to write: 2 only when the diagram actually uses notes or junctions.
export const versionNeeded = (d: Pick<WiringDiagram, 'junctions' | 'notes'>): 1 | 2 => ((d.junctions?.length || d.notes?.length) ? 2 : 1);

const fail = (message: string): never => { throw new Error(`Wiring file: ${message}`); };
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isText = (v: unknown) => typeof v === 'string' && v.trim().length > 0;
const pinKey = (r: PinRef) => JSON.stringify([r.board, r.pin]);

export function guessType(name: string): PinType {
  const n = name.trim();
  if (/^(a|d|p)?gnd\d*$|^vss$/i.test(n)) return 'ground';
  if (/^(vcc|vdd|vin|vbus|vbat|vsys|vusb|v\+|\+?\d+(\.\d+)?v\d*)$/i.test(n)) return 'power';
  return 'signal';
}

// Starting colour for a new wire. The person can change it afterwards.
export function wireColor(a: Pin, b: Pin): string {
  const types = [a.type ?? guessType(a.name), b.type ?? guessType(b.name)];
  if (types.includes('power')) return '#dc2626';
  if (types.includes('ground')) return '#111827';
  return '#2563eb';
}

export function validate(value: unknown): WiringDiagram {
  if (!isObject(value) || value.format !== 'labos.wiring') fail('not a wiring diagram');
  const d = value as unknown as WiringDiagram;
  // Refuse newer versions so an older app never overwrites them.
  if (d.version !== 1 && d.version !== 2) fail('made by a different app version');
  if (!Array.isArray(d.boards) || !Array.isArray(d.wires)) fail('boards and wires must be lists');
  if (d.junctions !== undefined && !Array.isArray(d.junctions)) fail('invalid junctions');
  if (d.notes !== undefined && !Array.isArray(d.notes)) fail('invalid notes');
  if (d.nets !== undefined) {
    if (!Array.isArray(d.nets)) fail('invalid net metadata');
    const netIds = new Set<string>();
    for (const net of d.nets) {
      if (!isObject(net) || !isText(net.id) || !isText(net.name) || netIds.has(net.id as string) || (net.color !== undefined && (typeof net.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(net.color)))) fail('invalid net metadata');
      netIds.add(net.id as string);
    }
  }
  if (d.dismissedChecks !== undefined && (!Array.isArray(d.dismissedChecks) || d.dismissedChecks.some(id => !isText(id)))) fail('invalid dismissed checks');

  const ids = new Set<string>();
  const claim = (id: unknown) => {
    if (!isText(id) || ids.has(id as string)) fail('missing or repeated id');
    ids.add(id as string);
  };
  const pins = new Set<string>();

  for (const b of d.boards) {
    if (!isObject(b)) fail('invalid board');
    claim(b.id);
    if (!isText(b.name)) fail('every board needs a name');
    if (b.notes !== undefined && typeof b.notes !== 'string') fail(`bad notes on ${b.name}`);
    if (b.color !== undefined && !(typeof b.color === 'string' && /^#[0-9a-f]{6}$/i.test(b.color))) fail(`bad colour on ${b.name}`);
    if (b.i2cAddress !== undefined && typeof b.i2cAddress !== 'string') fail(`bad I2C address on ${b.name}`);
    if (![b.x, b.y, b.width, b.height].every(Number.isFinite) || b.width <= 0 || b.height <= 0) fail(`bad size or position on ${b.name}`);
    if (!Array.isArray(b.pins)) fail(`pins missing on ${b.name}`);
    for (const p of b.pins) {
      if (!isObject(p)) fail('invalid pin');
      claim(p.id);
      // Names may repeat: many boards have several GND pins.
      if (!isText(p.name)) fail(`unnamed pin on ${b.name}`);
      if (!['left', 'right', 'top', 'bottom'].includes(p.side)) fail(`bad pin side on ${b.name}`);
      if (p.type !== undefined && !['power', 'ground', 'signal'].includes(p.type)) fail(`bad pin type on ${b.name}`);
      if (p.voltage !== undefined && !(p.voltage === 'other' || (typeof p.voltage === 'number' && Number.isFinite(p.voltage) && p.voltage > 0))) fail(`bad voltage on ${b.name}.${p.name}`);
      if (p.functions !== undefined && (!Array.isArray(p.functions) || p.functions.some(f => !isText(f)))) fail(`bad functions on ${b.name}.${p.name}`);
      if (p.number !== undefined && !(typeof p.number === 'string' || (typeof p.number === 'number' && Number.isFinite(p.number)))) fail(`bad pin number on ${b.name}.${p.name}`);
      if (p.direction !== undefined && !['input', 'output', 'bidirectional'].includes(p.direction)) fail(`bad direction on ${b.name}.${p.name}`);
      pins.add(pinKey({ board: b.id, pin: p.id }));
    }
  }

  const junctions = new Set<string>();
  for (const j of d.junctions ?? []) {
    if (!isObject(j)) fail('invalid junction');
    claim(j.id);
    if (![j.x, j.y].every(Number.isFinite)) fail('bad junction position');
    junctions.add(j.id as string);
  }

  for (const n of d.notes ?? []) {
    if (!isObject(n)) fail('invalid note');
    claim(n.id);
    if (![n.x, n.y, n.width, n.height].every(Number.isFinite) || (n.width as number) < NOTE_MIN_WIDTH || (n.height as number) < NOTE_MIN_HEIGHT) fail('bad note size or position');
    if (typeof n.text !== 'string' || n.text.length > NOTE_MAX) fail(`note text must be at most ${NOTE_MAX} characters`);
    if (n.color !== undefined && !(NOTE_COLORS as readonly string[]).includes(n.color)) fail('bad note colour');
  }

  const pairs = new Set<string>();
  const degree = new Map<string, number>();
  for (const w of d.wires) {
    if (!isObject(w) || !isObject(w.from) || !isObject(w.to)) fail('invalid wire');
    claim(w.id);
    for (const endpoint of [w.from, w.to] as WireEndpoint[]) {
      if (isJunctionRef(endpoint)) {
        if (!junctions.has(endpoint.junction)) fail('a wire points to a missing junction');
        degree.set(endpoint.junction, (degree.get(endpoint.junction) ?? 0) + 1);
      } else {
        if (!pins.has(pinKey(endpoint))) fail('a wire points to a missing pin');
      }
    }
    const a = endpointKey(w.from), z = endpointKey(w.to);
    if (a === z) fail('a wire cannot join an endpoint to itself');
    const pair = [a, z].sort().join('|');
    if (pairs.has(pair)) fail('those two endpoints are already wired');
    pairs.add(pair);
    if (!/^#[0-9a-f]{6}$/i.test(w.color)) fail('wire colour must look like #ff0000');
    if (w.label !== undefined && typeof w.label !== 'string') fail('wire label must be text');
  }
  for (const j of junctions) if ((degree.get(j) ?? 0) < 2) fail('a junction needs at least two wires');
  return d;
}

export function parse(text: string): WiringDiagram {
  if (new TextEncoder().encode(text).length > MAX_BYTES) fail('larger than 4 MiB');
  return validate(JSON.parse(text));
}

export function serialize(d: WiringDiagram): string {
  // The written version reflects the content, not the version the file was read as.
  const text = JSON.stringify({ ...validate(d), version: versionNeeded(d) }, null, 2);
  if (new TextEncoder().encode(text).length > MAX_BYTES) fail('larger than 4 MiB');
  return text;
}

// Dissolve junctions left with fewer than two wires after wires were removed.
// A junction with exactly two wires merges them back into one wire; with fewer,
// the remaining stub wires are dropped (a wire to nowhere is meaningless).
function pruneJunctions(d: WiringDiagram): WiringDiagram {
  let wires = d.wires, junctions = [...(d.junctions ?? [])];
  for (const j of [...junctions]) {
    const attached = wires.filter(w => isJunctionRef(w.from) && w.from.junction === j.id || isJunctionRef(w.to) && w.to.junction === j.id);
    if (attached.length >= 3) continue;
    junctions = junctions.filter(x => x.id !== j.id);
    if (attached.length === 2) {
      const [a, b] = attached;
      const ends = [a.from, a.to, b.from, b.to].filter(e => !(isJunctionRef(e) && e.junction === j.id));
      if (ends.length === 2) {
        wires = wires.filter(w => w.id !== b.id).map(w => w.id === a.id ? { ...a, from: ends[0], to: ends[1] } : w);
        continue;
      }
    }
    wires = wires.filter(w => !attached.includes(w));
  }
  return { ...d, wires, junctions };
}

export function removeWire(d: WiringDiagram, wireId: string): WiringDiagram {
  return pruneJunctions({ ...d, wires: d.wires.filter(w => w.id !== wireId) });
}

// Split `targetWireId` at `point` into two wires meeting at a new junction.
// The first half keeps the original id and label. Used by "Add junction".
export function splitWireAtPoint(d: WiringDiagram, targetWireId: string, point: { x: number; y: number }, ids: { junction: string; second: string }): WiringDiagram {
  const target = d.wires.find(w => w.id === targetWireId);
  if (!target) throw new Error('wire not found');
  const toJunction = { junction: ids.junction };
  const junction = { id: ids.junction, x: point.x, y: point.y };
  const first: Wire = { ...target, to: toJunction };
  const second: Wire = { id: ids.second, from: toJunction, to: target.to, color: target.color };
  return { ...d, junctions: [...(d.junctions ?? []), junction], wires: d.wires.flatMap(w => w.id === target.id ? [first, second] : [w]) };
}

// Split `targetWireId` at `point` into two wires meeting at a new junction, then
// add `branch` from `from` to that junction. Split halves keep the colour; the
// first half keeps the original id and label so history reads naturally.
// When `reuseJunction` names an existing junction within snap distance, the
// halves and branch connect to it instead of creating a duplicate dot.
export function joinWireToPoint(d: WiringDiagram, targetWireId: string, point: { x: number; y: number }, from: WireEndpoint, ids: { junction: string; second: string; branch: string }, branchColor?: string, reuseJunction?: string): WiringDiagram {
  const target = d.wires.find(w => w.id === targetWireId);
  if (!target) throw new Error('wire not found');
  if (endpointKey(from) === endpointKey(target.from) || endpointKey(from) === endpointKey(target.to)) throw new Error('that endpoint is already on this wire');
  const junctionId = reuseJunction ?? ids.junction;
  const toJunction = { junction: junctionId };
  const first: Wire = { ...target, to: toJunction };
  const second: Wire = { id: ids.second, from: toJunction, to: target.to, color: target.color };
  const branch: Wire = { id: ids.branch, from, to: toJunction, color: branchColor ?? target.color };
  const junctions = reuseJunction ? [...(d.junctions ?? [])] : [...(d.junctions ?? []), { id: junctionId, x: point.x, y: point.y }];
  return { ...d, junctions, wires: d.wires.flatMap(w => w.id === target.id ? [first, second, branch] : [w]) };
}

// Remove a junction and its wires; when exactly two wires meet, they are merged
// back into one wire instead (same rule as deleting one wire of a split pair).
export function removeJunction(d: WiringDiagram, junctionId: string): WiringDiagram {
  const attached = d.wires.filter(w => (isJunctionRef(w.from) && w.from.junction === junctionId) || (isJunctionRef(w.to) && w.to.junction === junctionId));
  const rest = { ...d, wires: d.wires.filter(w => !attached.includes(w)), junctions: (d.junctions ?? []).filter(j => j.id !== junctionId) };
  if (attached.length !== 2) return rest;
  const ends = attached.flatMap(w => [w.from, w.to]).filter(e => !(isJunctionRef(e) && e.junction === junctionId));
  if (ends.length !== 2) return rest;
  return { ...rest, wires: [...rest.wires, { id: uid(), from: ends[0], to: ends[1], color: attached[0].color }] };
}

const uid = () => crypto.randomUUID();

export function removePin(d: WiringDiagram, ref: PinRef): WiringDiagram {
  const gone = pinKey(ref);
  return pruneJunctions({
    ...d,
    boards: d.boards.map(b => b.id === ref.board ? { ...b, pins: b.pins.filter(p => p.id !== ref.pin) } : b),
    wires: d.wires.filter(w => !(isJunctionRef(w.from) ? false : pinKey(w.from) === gone) && !(isJunctionRef(w.to) ? false : pinKey(w.to) === gone)),
  });
}

export function removeBoard(d: WiringDiagram, id: string): WiringDiagram {
  return pruneJunctions({
    ...d,
    boards: d.boards.filter(b => b.id !== id),
    wires: d.wires.filter(w => (isJunctionRef(w.from) || w.from.board !== id) && (isJunctionRef(w.to) || w.to.board !== id)),
  });
}
