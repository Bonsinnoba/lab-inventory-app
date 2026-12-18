import { parse, serialize, type WiringDiagram } from './wiring-format.ts';

export interface WiringResourceRevision { id: string; updated_at?: string }

export async function openWiringDiagram(resource: WiringResourceRevision, readText: (id: string, revision?: string) => Promise<string>): Promise<WiringDiagram> {
  return parse(await readText(resource.id, resource.updated_at));
}

export function saveWiringDiagram(resource: WiringResourceRevision, diagram: WiringDiagram, writeText: (id: string, content: string, revision?: string) => Promise<unknown>): Promise<unknown> {
  return writeText(resource.id, serialize(diagram), resource.updated_at);
}
