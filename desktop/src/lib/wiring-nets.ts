import { endpointKey, guessType, isJunctionRef, type JunctionRef, type Pin, type PinRef, type WiringDiagram, type WiringNetMetadata, type Wire, type WireEndpoint } from './wiring-format.ts';

export interface WiringNet { id: string; name: string; color?: string; pins: PinRef[]; junctions: JunctionRef[]; wires: Wire[] }
export interface WiringCheck { id: string; netId?: string; message: string }
const pinRefKey = (ref: PinRef) => JSON.stringify([ref.board, ref.pin]);

export function deriveWiringNets(diagram: WiringDiagram): WiringNet[] {
  const parent = new Map<string, string>(), endpoints = new Map<string, WireEndpoint>();
  const find = (key: string): string => { const current = parent.get(key); if (!current) { parent.set(key, key); return key; } if (current !== key) parent.set(key, find(current)); return parent.get(key)!; };
  const union = (a: WireEndpoint, b: WireEndpoint) => { const ak = endpointKey(a), bk = endpointKey(b); endpoints.set(ak, a); endpoints.set(bk, b); const ar = find(ak), br = find(bk); if (ar !== br) parent.set(ar < br ? br : ar, ar < br ? ar : br); };
  for (const wire of diagram.wires) union(wire.from, wire.to);
  const groups = new Map<string, { pins: PinRef[]; junctions: JunctionRef[]; wires: Wire[] }>();
  for (const [key, endpoint] of endpoints) {
    const root = find(key);
    const group = groups.get(root) ?? { pins: [], junctions: [], wires: [] };
    if (isJunctionRef(endpoint)) group.junctions.push(endpoint); else group.pins.push(endpoint);
    groups.set(root, group);
  }
  for (const wire of diagram.wires) { const group = groups.get(find(endpointKey(wire.from))); if (group) group.wires.push(wire); }
  const metadata = new Map((diagram.nets ?? []).map(net => [net.id, net]));
  return [...groups.values()].map(group => {
    group.pins.sort((a, b) => pinRefKey(a).localeCompare(pinRefKey(b)));
    group.junctions.sort((a, b) => a.junction.localeCompare(b.junction));
    group.wires.sort((a, b) => a.id.localeCompare(b.id));
    const first = group.pins[0] ? pinRefKey(group.pins[0]) : endpointKey(group.junctions[0]);
    const id = `net:${encodeURIComponent(first)}`;
    const saved = metadata.get(id);
    const fallback = group.pins[0] ? `Net ${group.pins[0].board}.${group.pins[0].pin}` : 'Net (junctions only)';
    return { id, name: saved?.name ?? fallback, ...(saved?.color ? { color: saved.color } : {}), ...group };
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
  const wires = patch.color ? diagram.wires.map(wire => net.wires.some(nw => nw.id === wire.id) ? { ...wire, color: patch.color! } : wire) : diagram.wires;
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
  for (const wire of diagram.wires) for (const endpoint of [wire.from, wire.to]) if (!isJunctionRef(endpoint)) connected.add(pinRefKey(endpoint));
  for (const board of diagram.boards) for (const pin of board.pins) {
    if (!connected.has(pinRefKey({ board: board.id, pin: pin.id })) && (pin.type ?? guessType(pin.name)) === 'power') checks.push({ id: `power-unconnected:${board.id}:${pin.id}`, message: `${board.name}.${pin.name} power pin is not connected.` });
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
