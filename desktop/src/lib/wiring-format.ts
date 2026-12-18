// LabOS wiring diagram file (*.wiring.json), version 1.

export type Side = 'left' | 'right' | 'top' | 'bottom';
export type PinType = 'power' | 'ground' | 'signal';
// type is optional: when absent it is guessed from the name.
export interface Pin { id: string; name: string; side: Side; type?: PinType }
export interface Board { id: string; name: string; x: number; y: number; width: number; height: number; pins: Pin[] }
export interface PinRef { board: string; pin: string }
export interface Wire { id: string; from: PinRef; to: PinRef; color: string; label?: string }
export interface WiringDiagram { format: 'labos.wiring'; version: 1; boards: Board[]; wires: Wire[] }

export const MAX_BYTES = 4 * 1024 * 1024; // same limit as the current text editor

export const emptyDiagram = (): WiringDiagram => ({ format: 'labos.wiring', version: 1, boards: [], wires: [] });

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
  if (d.version !== 1) fail('made by a different app version');
  if (!Array.isArray(d.boards) || !Array.isArray(d.wires)) fail('boards and wires must be lists');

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
    if (![b.x, b.y, b.width, b.height].every(Number.isFinite) || b.width <= 0 || b.height <= 0) fail(`bad size or position on ${b.name}`);
    if (!Array.isArray(b.pins)) fail(`pins missing on ${b.name}`);
    for (const p of b.pins) {
      if (!isObject(p)) fail('invalid pin');
      claim(p.id);
      // Names may repeat: many boards have several GND pins.
      if (!isText(p.name)) fail(`unnamed pin on ${b.name}`);
      if (!['left', 'right', 'top', 'bottom'].includes(p.side)) fail(`bad pin side on ${b.name}`);
      if (p.type !== undefined && !['power', 'ground', 'signal'].includes(p.type)) fail(`bad pin type on ${b.name}`);
      pins.add(pinKey({ board: b.id, pin: p.id }));
    }
  }

  const pairs = new Set<string>();
  for (const w of d.wires) {
    if (!isObject(w) || !isObject(w.from) || !isObject(w.to)) fail('invalid wire');
    claim(w.id);
    const a = pinKey(w.from), z = pinKey(w.to);
    if (!pins.has(a) || !pins.has(z)) fail('a wire points to a missing pin');
    if (a === z) fail('a wire cannot join a pin to itself');
    const pair = [a, z].sort().join();
    if (pairs.has(pair)) fail('those two pins are already wired');
    pairs.add(pair);
    if (!/^#[0-9a-f]{6}$/i.test(w.color)) fail('wire colour must look like #ff0000');
    if (w.label !== undefined && typeof w.label !== 'string') fail('wire label must be text');
  }
  return d;
}

export function parse(text: string): WiringDiagram {
  if (new TextEncoder().encode(text).length > MAX_BYTES) fail('larger than 4 MiB');
  return validate(JSON.parse(text));
}

export function serialize(d: WiringDiagram): string {
  const text = JSON.stringify(validate(d), null, 2);
  if (new TextEncoder().encode(text).length > MAX_BYTES) fail('larger than 4 MiB');
  return text;
}

export function removePin(d: WiringDiagram, ref: PinRef): WiringDiagram {
  const gone = pinKey(ref);
  return {
    ...d,
    boards: d.boards.map(b => b.id === ref.board ? { ...b, pins: b.pins.filter(p => p.id !== ref.pin) } : b),
    wires: d.wires.filter(w => pinKey(w.from) !== gone && pinKey(w.to) !== gone),
  };
}

export function removeBoard(d: WiringDiagram, id: string): WiringDiagram {
  return {
    ...d,
    boards: d.boards.filter(b => b.id !== id),
    wires: d.wires.filter(w => w.from.board !== id && w.to.board !== id),
  };
}
