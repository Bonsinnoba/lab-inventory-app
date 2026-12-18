import { guessType, type Pin, type PinRef, type WiringDiagram, type WiringNetMetadata, type Wire } from './wiring-format.ts';

export interface WiringNet { id: string; name: string; color?: string; pins: PinRef[]; wires: Wire[] }
export interface WiringCheck { id: string; netId?: string; message: string }
const refKey = (ref: PinRef) => JSON.stringify([ref.board, ref.pin]);

export function deriveWiringNets(diagram: WiringDiagram): WiringNet[] {
  const parent = new Map<string, string>(), refs = new Map<string, PinRef>();
  const find = (key: string): string => { const current = parent.get(key); if (!current) { parent.set(key, key); return key; } if (current !== key) parent.set(key, find(current)); return parent.get(key)!; };
  const union = (a: PinRef, b: PinRef) => { const ak = refKey(a), bk = refKey(b); refs.set(ak, a); refs.set(bk, b); const ar = find(ak), br = find(bk); if (ar !== br) parent.set(ar < br ? br : ar, ar < br ? ar : br); };
  for (const wire of diagram.wires) union(wire.from, wire.to);
  const groups = new Map<string, { pins: PinRef[]; wires: Wire[] }>();
  for (const [key, ref] of refs) { const root = find(key); const group = groups.get(root) ?? { pins: [], wires: [] }; group.pins.push(ref); groups.set(root, group); }
  for (const wire of diagram.wires) { const group = groups.get(find(refKey(wire.from))); if (group) group.wires.push(wire); }
  const metadata = new Map((diagram.nets ?? []).map(net => [net.id, net]));
  return [...groups.values()].map(group => {
    group.pins.sort((a, b) => refKey(a).localeCompare(refKey(b)));
    group.wires.sort((a, b) => a.id.localeCompare(b.id));
    const id = `net:${encodeURIComponent(refKey(group.pins[0]))}`;
    const saved = metadata.get(id);
    return { id, name: saved?.name ?? `Net ${group.pins[0].board}.${group.pins[0].pin}`, ...(saved?.color ? { color: saved.color } : {}), ...group };
  }).sort((a, b) => a.id.localeCompare(b.id));
}

export function setWiringNet(diagram: WiringDiagram, netId: string, patch: Partial<Pick<WiringNetMetadata, 'name' | 'color'>>): WiringDiagram {
  const net = deriveWiringNets(diagram).find(candidate => candidate.id === netId);
  if (!net) return diagram;
  const metadata = new Map((diagram.nets ?? []).map(item => [item.id, item]));
  const current = metadata.get(netId) ?? { id: netId, name: net.name };
  const nextNet = { ...current, ...patch };
  if (!nextNet.color) delete nextNet.color;
  metadata.set(netId, nextNet);
  const validIds = new Set(deriveWiringNets(diagram).map(candidate => candidate.id));
  const nets = [...metadata.values()].filter(item => validIds.has(item.id));
  const wires = patch.color ? net.wires.map(wire => ({ ...wire, color: patch.color! })) : diagram.wires;
  return { ...diagram, nets, wires };
}

function pinFor(diagram: WiringDiagram, ref: PinRef): Pin | undefined {
  return diagram.boards.find(board => board.id === ref.board)?.pins.find(pin => pin.id === ref.pin);
}
function nameFor(diagram: WiringDiagram, ref: PinRef): string {
  const board = diagram.boards.find(item => item.id === ref.board), pin = pinFor(diagram, ref);
  return `${board?.name ?? ref.board}.${pin?.name ?? ref.pin}`;
}

export function wiringChecks(diagram: WiringDiagram): WiringCheck[] {
  const checks: WiringCheck[] = [];
  const connected = new Set<string>();
  for (const wire of diagram.wires) { connected.add(refKey(wire.from)); connected.add(refKey(wire.to)); }
  for (const board of diagram.boards) for (const pin of board.pins) {
    if (!connected.has(refKey({ board: board.id, pin: pin.id })) && (pin.type ?? guessType(pin.name)) === 'power') checks.push({ id: `power-unconnected:${board.id}:${pin.id}`, message: `${board.name}.${pin.name} power pin is not connected.` });
  }
  for (const net of deriveWiringNets(diagram)) {
    const pins = net.pins.map(ref => ({ ref, pin: pinFor(diagram, ref) })).filter((item): item is { ref: PinRef; pin: Pin } => !!item.pin);
    const types = new Set(pins.map(({ pin }) => pin.type ?? guessType(pin.name)));
    const labels = pins.map(({ ref }) => nameFor(diagram, ref));
    if (types.has('power') && types.has('ground')) checks.push({ id: `power-ground:${net.id}`, netId: net.id, message: `Possible power-to-ground short on ${net.name}: ${labels.join(', ')}.` });
    const voltages = new Set(pins.map(({ pin }) => pin.voltage).filter((v): v is number => typeof v === 'number'));
    if (voltages.has(5) && voltages.has(3.3)) checks.push({ id: `voltage:${net.id}`, netId: net.id, message: `Mixed 5 V and 3.3 V pins on ${net.name}: ${labels.join(', ')}.` });
    for (const [left, right, id] of [['I2C-SDA', 'I2C-SCL', 'i2c'], ['UART-TX', 'UART-TX', 'uart']] as const) {
      const matches = pins.filter(({ pin }) => pin.functions?.includes(left) || pin.functions?.includes(right));
      if (left === right ? matches.length > 1 : matches.some(({ pin }) => pin.functions?.includes(left)) && matches.some(({ pin }) => pin.functions?.includes(right))) checks.push({ id: `${id}:${net.id}`, netId: net.id, message: `${id === 'i2c' ? 'SDA and SCL' : 'Multiple TX'} pins share ${net.name}: ${labels.join(', ')}.` });
    }
    if (pins.filter(({ pin }) => pin.direction === 'output').length > 1) checks.push({ id: `outputs:${net.id}`, netId: net.id, message: `Multiple outputs share ${net.name}: ${labels.join(', ')}.` });
  }
  return checks.filter(check => !diagram.dismissedChecks?.includes(check.id));
}
