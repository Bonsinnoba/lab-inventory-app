import { isJunctionRef, type WireEndpoint, type WiringDiagram } from './wiring-format.ts';

export interface WiringDiagramDiff { addedBoards: number; removedBoards: number; changedBoards: number; addedPins: number; removedPins: number; renamedPins: number; addedWires: number; removedWires: number; changedWires: number; addedJunctions: number; removedJunctions: number; movedJunctions: number; addedNotes: number; removedNotes: number; changedNotes: number }

const endpointKey = (endpoint: WireEndpoint) => isJunctionRef(endpoint) ? `j:${endpoint.junction}` : `p:${endpoint.board}:${endpoint.pin}`;

export function diffWiringDiagrams(before: WiringDiagram, after: WiringDiagram): WiringDiagramDiff {
  const beforeBoards = new Map(before.boards.map(board => [board.id, board])), afterBoards = new Map(after.boards.map(board => [board.id, board]));
  const pins = (diagram: WiringDiagram) => new Map(diagram.boards.flatMap(board => board.pins.map(pin => [JSON.stringify([board.id, pin.id]), { name: pin.name, side: pin.side, type: pin.type, voltage: pin.voltage, number: pin.number, direction: pin.direction, functions: pin.functions }] as const)));
  const beforePins = pins(before), afterPins = pins(after);
  const beforeWires = new Map(before.wires.map(wire => [wire.id, wire])), afterWires = new Map(after.wires.map(wire => [wire.id, wire]));
  const beforeJunctions = new Map((before.junctions ?? []).map(j => [j.id, j])), afterJunctions = new Map((after.junctions ?? []).map(j => [j.id, j]));
  const beforeNotes = new Map((before.notes ?? []).map(n => [n.id, n])), afterNotes = new Map((after.notes ?? []).map(n => [n.id, n]));
  let changedBoards = 0;
  for (const [id, board] of beforeBoards) { const next = afterBoards.get(id); if (next && (board.name !== next.name || board.x !== next.x || board.y !== next.y || board.width !== next.width || board.height !== next.height || board.notes !== next.notes || board.color !== next.color || board.i2cAddress !== next.i2cAddress)) changedBoards++; }
  let renamedPins = 0;
  for (const [id, pin] of beforePins) if (afterPins.has(id) && pin.name !== afterPins.get(id)!.name) renamedPins++;
  let changedWires = 0;
  for (const [id, wire] of beforeWires) {
    const next = afterWires.get(id);
    if (next && (JSON.stringify({ ...wire, from: endpointKey(wire.from), to: endpointKey(wire.to) }) !== JSON.stringify({ ...next, from: endpointKey(next.from), to: endpointKey(next.to) }))) changedWires++;
  }
  let movedJunctions = 0;
  for (const [id, j] of beforeJunctions) { const next = afterJunctions.get(id); if (next && (j.x !== next.x || j.y !== next.y)) movedJunctions++; }
  let changedNotes = 0;
  for (const [id, n] of beforeNotes) { const next = afterNotes.get(id); if (next && JSON.stringify(n) !== JSON.stringify(next)) changedNotes++; }
  return {
    addedBoards: [...afterBoards.keys()].filter(id => !beforeBoards.has(id)).length,
    removedBoards: [...beforeBoards.keys()].filter(id => !afterBoards.has(id)).length,
    changedBoards,
    addedPins: [...afterPins.keys()].filter(id => !beforePins.has(id)).length,
    removedPins: [...beforePins.keys()].filter(id => !afterPins.has(id)).length,
    renamedPins,
    addedWires: [...afterWires.keys()].filter(id => !beforeWires.has(id)).length,
    removedWires: [...beforeWires.keys()].filter(id => !beforeWires.has(id)).length,
    changedWires,
    addedJunctions: [...afterJunctions.keys()].filter(id => !beforeJunctions.has(id)).length,
    removedJunctions: [...beforeJunctions.keys()].filter(id => !afterJunctions.has(id)).length,
    movedJunctions,
    addedNotes: [...afterNotes.keys()].filter(id => !beforeNotes.has(id)).length,
    removedNotes: [...beforeNotes.keys()].filter(id => !afterNotes.has(id)).length,
    changedNotes,
  };
}

export function describeWiringDiff(diff: WiringDiagramDiff): string[] {
  const labels: Array<[keyof WiringDiagramDiff, string]> = [
    ['addedBoards', 'boards added'], ['removedBoards', 'boards removed'], ['changedBoards', 'boards changed'], ['addedPins', 'pins added'], ['removedPins', 'pins removed'], ['renamedPins', 'pins renamed'], ['addedWires', 'wires added'], ['removedWires', 'wires removed'], ['changedWires', 'wires changed'], ['addedJunctions', 'junctions added'], ['removedJunctions', 'junctions removed'], ['movedJunctions', 'junctions moved'], ['addedNotes', 'notes added'], ['removedNotes', 'notes removed'], ['changedNotes', 'notes changed'],
  ];
  const rows = labels.filter(([key]) => diff[key] > 0).map(([key, label]) => `${diff[key]} ${label}`);
  return rows.length ? rows : ['No diagram changes'];
}
