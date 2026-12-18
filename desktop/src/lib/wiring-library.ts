import { emptyDiagram, validate, type Board } from './wiring-format.ts';

export interface WiringBoardLibrary { format: 'labos.wiring.boards'; version: 1; boards: Board[] }
// Keep the file under the existing text/wiring resource editor protocol so
// online and desktop saves receive the same revision checks and sync handling.
export const WIRING_LIBRARY_SUFFIX = '.library.wiring.json';

export function parseWiringBoardLibrary(text: string): WiringBoardLibrary {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid board library');
  const library = value as WiringBoardLibrary;
  if (library.format !== 'labos.wiring.boards' || library.version !== 1 || !Array.isArray(library.boards)) throw new Error('Unsupported board library format');
  validate({ ...emptyDiagram(), boards: library.boards, wires: [] });
  const names = new Set<string>();
  for (const board of library.boards) {
    const name = board.name.trim().toLowerCase();
    if (names.has(name)) throw new Error('Board names in a shared library must be unique');
    names.add(name);
  }
  return library;
}

export function serializeWiringBoardLibrary(boards: Board[]): string {
  return JSON.stringify(parseWiringBoardLibrary(JSON.stringify({ format: 'labos.wiring.boards', version: 1, boards })), null, 2);
}

export function parseSingleWiringBoard(text: string): Board {
  const value: unknown = JSON.parse(text);
  const candidate = value && typeof value === 'object' && !Array.isArray(value) && 'board' in value ? (value as { board: unknown }).board : value;
  const board = validate({ ...emptyDiagram(), boards: [candidate], wires: [] }).boards[0];
  return board;
}

export function serializeSingleWiringBoard(board: Board): string {
  return JSON.stringify({ format: 'labos.wiring.board', version: 1, board: parseSingleWiringBoard(JSON.stringify(board)) }, null, 2);
}
