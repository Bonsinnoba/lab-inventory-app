import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDiagram, guessType, parse, removeBoard, removePin, serialize, validate, wireColor } from './wiring-format.ts';
import { PRESETS, presetBoard } from './wiring-presets.ts';
import { orthogonalPath, routeWire, wireLabelAnchor } from './wiring-routing.ts';
import { openWiringDiagram, saveWiringDiagram } from './wiring-persistence.ts';
import { wiringCsv, wiringMarkdown, wiringSvg } from './wiring-export.ts';
import { deriveWiringNets, setWiringNet, wiringChecks } from './wiring-nets.ts';
import { importWiringText, wiringText } from './wiring-text.ts';
import { parseSingleWiringBoard, parseWiringBoardLibrary, serializeSingleWiringBoard, serializeWiringBoardLibrary } from './wiring-library.ts';
import { describeWiringDiff, diffWiringDiagrams } from './wiring-history.ts';
import { loadWiringBenchProgress, saveWiringBenchProgress, wiringBenchColorName, wiringBenchSteps } from './wiring-bench.ts';

const base = () => ({
  format: 'labos.wiring', version: 1,
  boards: [
    { id: 'a', name: 'A', x: 40, y: 80, width: 160, height: 180, pins: [{ id: 'a1', name: 'D1', side: 'right' }, { id: 'a2', name: 'D2', side: 'left' }] },
    { id: 'b', name: 'B', x: 480, y: 80, width: 160, height: 180, pins: [{ id: 'b1', name: 'SDA', side: 'left' }, { id: 'b2', name: 'SCL', side: 'right' }] },
  ],
  wires: [{ id: 'w1', from: { board: 'a', pin: 'a1' }, to: { board: 'b', pin: 'b1' }, color: '#2563eb', label: 'data' }],
});

test('wiring format rejects duplicate IDs, self wires, duplicate pairs, invalid colours, and newer versions', () => {
  const duplicateId = base(); duplicateId.boards[0].pins[0].id = 'a';
  assert.throws(() => validate(duplicateId), /repeated id/);
  const selfWire = base(); selfWire.wires[0].to = { board: 'a', pin: 'a1' };
  assert.throws(() => validate(selfWire), /itself/);
  const duplicatePair = base(); duplicatePair.wires.push({ ...duplicatePair.wires[0], id: 'w2', from: duplicatePair.wires[0].to, to: duplicatePair.wires[0].from });
  assert.throws(() => validate(duplicatePair), /already wired/);
  const badColour = base(); badColour.wires[0].color = 'green';
  assert.throws(() => validate(badColour), /colour/);
  const futureVersion = base(); futureVersion.version = 3;
  assert.throws(() => validate(futureVersion), /different app version/);
});

test('pin type guessing and initial wire colours respect explicit pin metadata', () => {
  assert.equal(guessType(' GND2 '), 'ground');
  assert.equal(guessType('3V3'), 'power');
  assert.equal(guessType('GPIO17'), 'signal');
  assert.equal(wireColor({ id: '1', name: 'SDA', side: 'left' }, { id: '2', name: 'GND', side: 'right' }), '#111827');
  assert.equal(wireColor({ id: '1', name: 'SDA', side: 'left', type: 'power' }, { id: '2', name: 'GND', side: 'right', type: 'ground' }), '#dc2626');
});

test('removing a pin or board also removes every attached wire', () => {
  const diagram = base();
  diagram.wires.push({ id: 'w2', from: { board: 'a', pin: 'a2' }, to: { board: 'b', pin: 'b2' }, color: '#dc2626' });
  assert.deepEqual(removePin(diagram, { board: 'a', pin: 'a1' }).wires.map(w => w.id), ['w2']);
  assert.deepEqual(removeBoard(diagram, 'b').wires, []);
  assert.equal(removeBoard(diagram, 'b').boards.length, 1);
});

test('all standard boards have unique names, stable pin IDs, and at least one pin', () => {
  assert.equal(PRESETS.length, 11);
  assert.equal(new Set(PRESETS.map(p => p.name)).size, PRESETS.length);
  for (const preset of PRESETS) {
    const board = presetBoard(preset);
    assert.ok(board.pins.length > 0, preset.name);
    assert.equal(new Set(board.pins.map(pin => pin.id)).size, board.pins.length, preset.name);
  }
  const oled = presetBoard(PRESETS.find(p => p.name === 'SSD1306 I2C OLED'));
  assert.equal(oled.i2cAddress, '0x3C (some modules: 0x3D)');
  assert.ok(oled.pins.find(pin => pin.name === 'SDA').functions.includes('I2C-SDA'));
  assert.ok(oled.pins.find(pin => pin.name === 'VCC').voltage === undefined, 'module voltage remains unspecified where variants differ');
});

test('diagram serialization and parsing preserve the full v1 structure', () => {
  const diagram = base();
  assert.deepEqual(parse(serialize(diagram)), diagram);
  assert.deepEqual(emptyDiagram(), { format: 'labos.wiring', version: 1, boards: [], wires: [] });
});

test('optional metadata round-trips additively while malformed metadata is rejected', () => {
  const old = base();
  assert.deepEqual(parse(JSON.stringify(old)), old);
  const enriched = base();
  enriched.boards[0].notes = 'Use the 3.3 V rail'; enriched.boards[0].color = '#6699aa'; enriched.boards[0].i2cAddress = '0x68';
  enriched.boards[0].pins[0] = { ...enriched.boards[0].pins[0], voltage: 3.3, functions: ['GPIO', 'PWM'], number: 'D1', direction: 'bidirectional' };
  assert.deepEqual(parse(serialize(enriched)), enriched);
  const invalid = base(); invalid.boards[0].pins[0].voltage = -1;
  assert.throws(() => validate(invalid), /bad voltage/);
});

test('nets derive connected components, retain names, and apply colour to every wire', () => {
  const diagram = base();
  diagram.boards[0].pins.push({ id: 'a3', name: 'D3', side: 'right' });
  diagram.wires.push({ id: 'w2', from: { board: 'b', pin: 'b1' }, to: { board: 'a', pin: 'a3' }, color: '#2563eb' });
  const [net] = deriveWiringNets(diagram);
  assert.equal(net.wires.length, 2);
  assert.equal(net.pins.length, 3);
  const named = setWiringNet(diagram, net.id, { name: 'I2C_SDA', color: '#16a34a' });
  assert.equal(deriveWiringNets(named)[0].name, 'I2C_SDA');
  assert.deepEqual(named.wires.map(w => w.color), ['#16a34a', '#16a34a']);
});

test('changing a net colour preserves all other wires', () => {
  const diagram = base();
  diagram.boards[0].pins.push({ id: 'a3', name: 'D3', side: 'right' });
  diagram.boards[1].pins.push({ id: 'b2', name: 'GND', side: 'right' });
  diagram.boards[0].pins.push({ id: 'a4', name: 'D4', side: 'right' });
  diagram.wires.push({ id: 'w2', from: { board: 'b', pin: 'b1' }, to: { board: 'a', pin: 'a3' }, color: '#2563eb' });
  diagram.wires.push({ id: 'w3', from: { board: 'b', pin: 'b2' }, to: { board: 'a', pin: 'a4' }, color: '#ef4444' });
  assert.equal(diagram.wires.length, 3);
  const [net] = deriveWiringNets(diagram);
  const updated = setWiringNet(diagram, net.id, { color: '#16a34a' });
  assert.equal(updated.wires.length, 3, 'all wires must be preserved when changing net colour');
  assert.deepEqual(updated.wires.map(w => w.id), ['w1', 'w2', 'w3'], 'wire IDs must be preserved');
  assert.equal(updated.wires.find(w => w.id === 'w3')?.color, '#ef4444', 'wire outside the target net must keep its original colour');
});

test('advisory checks identify power shorts, voltage conflicts, tied outputs, and unconnected power pins', () => {
  const diagram = base();
  diagram.boards[0].pins[0] = { ...diagram.boards[0].pins[0], name: '5V', voltage: 5, direction: 'output' };
  diagram.boards[1].pins[0] = { ...diagram.boards[1].pins[0], name: '3V3', voltage: 3.3, direction: 'output', type: 'ground' };
  diagram.boards[1].pins[0].functions = ['I2C-SCL'];
  diagram.boards[0].pins[0].functions = ['I2C-SDA'];
  diagram.boards[1].pins.push({ id: 'vcc', name: 'VCC', side: 'left', type: 'power' });
  const messages = wiringChecks(diagram).map(check => check.message).join('\n');
  assert.match(messages, /power-to-ground short/);
  assert.match(messages, /Mixed 5 V and 3.3 V/);
  assert.match(messages, /Multiple outputs share/);
  assert.match(messages, /SDA and SCL/);
  assert.match(messages, /VCC power pin is not connected/);
  diagram.dismissedChecks = wiringChecks(diagram).map(check => check.id);
  assert.deepEqual(wiringChecks(diagram), []);
});

function intersectsInterior(a, b, r) {
  if (a.x === b.x) return a.x > r.x && a.x < r.x + r.width && Math.max(Math.min(a.y, b.y), r.y) < Math.min(Math.max(a.y, b.y), r.y + r.height);
  if (a.y === b.y) return a.y > r.y && a.y < r.y + r.height && Math.max(Math.min(a.x, b.x), r.x) < Math.min(Math.max(a.x, b.x), r.x + r.width);
  return true;
}

test('routes use orthogonal segments, avoid board bodies, and keep a perpendicular pin stub', () => {
  const diagram = base();
  const boards = diagram.boards;
  const from = { x: 200, y: 146, dx: 1, dy: 0 };
  const to = { x: 480, y: 146, dx: -1, dy: 0 };
  const route = routeWire(from, to, boards, { a: { w: 160, h: 180 }, b: { w: 160, h: 180 } });
  assert.ok(route.length > 4);
  assert.equal(route[0].x, from.x); assert.equal(route[0].y, from.y);
  assert.equal(route[1].y, from.y); assert.ok(route[1].x > from.x);
  assert.equal(route.at(-1).x, to.x); assert.equal(route.at(-1).y, to.y);
  for (let i = 1; i < route.length; i++) assert.ok(route[i].x === route[i - 1].x || route[i].y === route[i - 1].y, 'route segment must be orthogonal');
  const interiors = route.slice(1, -1);
  for (let i = 1; i < interiors.length; i++) for (const board of boards) assert.equal(intersectsInterior(interiors[i - 1], interiors[i], board), false, `route crossed board ${board.id}`);
  assert.match(orthogonalPath(route), /^M/);
});

test('same-board wires travel outside the board and routing is repeatable', () => {
  const board = { id: 'same', name: 'Same', x: 100, y: 100, width: 180, height: 160, pins: [] };
  const from = { x: 100, y: 122, dx: -1, dy: 0 };
  const to = { x: 280, y: 210, dx: 1, dy: 0 };
  const sizes = { same: { w: 180, h: 160 } };
  const route = routeWire(from, to, [board], sizes);
  const again = routeWire(from, to, [board], sizes);
  assert.deepEqual(again, route);
  for (let i = 1; i < route.length; i++) assert.equal(intersectsInterior(route[i - 1], route[i], board), false, 'same-board wire crossed the board body');
  assert.ok(route.some(p => p.y < board.y || p.y > board.y + board.height || p.x < board.x || p.x > board.x + board.width));
});

test('parallel wires receive distinct routes instead of being drawn on top of one another', () => {
  const boards = base().boards;
  const size = { a: { w: 160, h: 180 }, b: { w: 160, h: 180 } };
  const first = routeWire({ x: 200, y: 146, dx: 1, dy: 0 }, { x: 480, y: 146, dx: -1, dy: 0 }, boards, size);
  const second = routeWire({ x: 200, y: 168, dx: 1, dy: 0 }, { x: 480, y: 168, dx: -1, dy: 0 }, boards, size, [first]);
  assert.notDeepEqual(second, first);
  assert.notEqual(orthogonalPath(second), orthogonalPath(first));
});

test('wire labels choose a long free segment and rotate on vertical routes', () => {
  assert.deepEqual(wireLabelAnchor([{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 100 }, { x: 200, y: 100 }], 'DATA'), { x: 115, y: 92, rotation: 0 });
  assert.deepEqual(wireLabelAnchor([{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 100 }], 'I2C_SDA'), { x: 30, y: 50, rotation: -90 });
});

test('save then reopen persists the diagram and carries the resource revision through both calls', async () => {
  const resource = { id: 'resource-1', updated_at: 'revision-1' };
  const diagram = base();
  let stored = serialize(emptyDiagram());
  let revision = resource.updated_at;
  const readText = async (id, expectedRevision) => {
    assert.equal(id, resource.id); assert.equal(expectedRevision, revision); return stored;
  };
  const writeText = async (id, content, expectedRevision) => {
    assert.equal(id, resource.id); assert.equal(expectedRevision, revision);
    stored = content; revision = 'revision-2'; return { ...resource, updated_at: revision };
  };
  await saveWiringDiagram(resource, diagram, writeText);
  const updatedResource = { ...resource, updated_at: revision };
  const reopened = await openWiringDiagram(updatedResource, readText);
  assert.deepEqual(reopened, diagram);
});

test('SVG export uses a white background and includes the title, date, pin names, and wire label', () => {
  const diagram = base();
  const routes = new Map([['w1', [{ x: 200, y: 146 }, { x: 240, y: 146 }, { x: 240, y: 300 }, { x: 480, y: 300 }, { x: 480, y: 146 }]]]);
  const svg = wiringSvg(diagram, { width: 800, height: 600, sizes: { a: { w: 160, h: 180 }, b: { w: 160, h: 180 } }, routes }, 'Test & Demo', new Date('2026-12-18T12:00:00Z'));
  assert.match(svg, /<rect width="100%" height="100%" fill="#fff"\/>/);
  assert.match(svg, /Test &amp; Demo/);
  assert.match(svg, /D1/); assert.match(svg, /SDA/); assert.match(svg, />data</);
  assert.match(svg, /2026/);
});

test('SVG export draws a bridge only where a later wire crosses an earlier perpendicular wire', () => {
  const diagram = base();
  diagram.wires.push({ ...diagram.wires[0], id: 'w2' });
  const layout = (second) => ({ width: 800, height: 600, sizes: { a: { w: 160, h: 180 }, b: { w: 160, h: 180 } }, routes: new Map([['w1', [{ x: 100, y: 200 }, { x: 500, y: 200 }]], ['w2', second]]) });
  const underlays = svg => [...svg.matchAll(/<path d="([^"]+)" fill="none" stroke="#fff"/g)].map(match => match[1]);
  const crossing = underlays(wiringSvg(diagram, layout([{ x: 300, y: 100 }, { x: 300, y: 300 }])));
  assert.doesNotMatch(crossing[0], /C/, 'the earlier wire stays a plain line');
  assert.match(crossing[1], /C/, 'the later wire hops over it');
  const apart = underlays(wiringSvg(diagram, layout([{ x: 300, y: 260 }, { x: 300, y: 340 }])));
  assert.doesNotMatch(apart[1], /C/, 'no bridge without a crossing');
});

test('CSV and Markdown exports preserve wire endpoints and escape special characters', () => {
  const diagram = base(); diagram.boards[0].name = 'Board, "A"'; diagram.wires[0].label = 'data | clock';
  assert.match(wiringCsv(diagram), /"Board, ""A""\.D1"/);
  assert.match(wiringCsv(diagram), /"data \| clock"/);
  assert.match(wiringMarkdown(diagram), /Board, "A"\.D1/);
  assert.match(wiringMarkdown(diagram), /data \\\| clock/);
});

test('text import adds valid connections, reports ambiguity and duplicates, and never removes wires', () => {
  const diagram = base();
  const result = importWiringText(diagram, 'A.D2 -> B.SCL (yellow)\nA.D2 -> B.SCL (red)\nA.missing -> B.SCL\nA.D1 -> B.SDA', () => 'imported-wire');
  assert.equal(result.wires.length, 1);
  assert.equal(result.wires[0].color, '#eab308');
  assert.equal(diagram.wires.length, 1);
  assert.equal(result.issues.length, 3);
  assert.match(result.issues.join('\n'), /already connected/);
  assert.match(result.issues.join('\n'), /pin not found/);
  const imported = { ...diagram, wires: [...diagram.wires, ...result.wires] };
  assert.match(wiringText(imported), /A\.D2 -> B\.SCL \(yellow\)/);
  const reimported = importWiringText({ ...diagram, wires: [] }, wiringText({ ...diagram, wires: result.wires }));
  assert.equal(reimported.wires.length, 1);
});

test('shared board library and single-board exports validate and preserve optional metadata', () => {
  const board = { ...base().boards[0], notes: '3.3 V only', pins: [{ ...base().boards[0].pins[0], voltage: 3.3, functions: ['GPIO'] }] };
  const library = parseWiringBoardLibrary(serializeWiringBoardLibrary([board]));
  assert.deepEqual(library.boards[0], board);
  assert.deepEqual(parseSingleWiringBoard(serializeSingleWiringBoard(board)), board);
  assert.throws(() => parseWiringBoardLibrary(JSON.stringify({ format: 'labos.wiring.boards', version: 1, boards: [board, board] })), /repeated id|unique/);
});

test('diagram history diff reports stable-ID board, pin, and wire changes', () => {
  const before = base(), after = base();
  after.wires.push({ id: 'w2', from: { board: 'a', pin: 'a2' }, to: { board: 'b', pin: 'b2' }, color: '#dc2626' });
  after.boards[0].pins[0].name = 'D1 renamed';
  const diff = diffWiringDiagrams(before, after);
  assert.equal(diff.addedWires, 1); assert.equal(diff.renamedPins, 1);
  assert.deepEqual(describeWiringDiff(diff), ['1 pins renamed', '1 wires added']);
});

test('bench mode presents readable connections and stores per-diagram progress locally', () => {
  const steps = wiringBenchSteps(base());
  assert.equal(steps.length, 1);
  assert.equal(steps[0].instruction, 'Connect A D1 to B SDA using blue wire.');
  assert.equal(wiringBenchColorName('#dc2626'), 'red');
  const prior = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  try {
    assert.deepEqual(loadWiringBenchProgress('diagram-a', 'person-a'), []);
    saveWiringBenchProgress('diagram-a', 'person-a', ['w1', 'w1']);
    assert.deepEqual(loadWiringBenchProgress('diagram-a', 'person-a'), ['w1']);
    assert.deepEqual(loadWiringBenchProgress('diagram-a', 'person-b'), []);
    assert.deepEqual(loadWiringBenchProgress('diagram-b', 'person-a'), []);
  } finally {
    if (prior === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prior;
  }
});
