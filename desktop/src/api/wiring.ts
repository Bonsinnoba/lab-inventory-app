// Wiring diagrams are ordinary resource files, so folders, sync and permissions apply.
import { getResourceText, saveResourceText, uploadFile, type Resource } from './resources';
import { emptyDiagram, parse, serialize, type WiringDiagram } from '../lib/wiring-format';

export function createWiringDiagram(name: string, parent: Parameters<typeof uploadFile>[1] = {}): Promise<Resource> {
  const base = name.trim().replace(/\.wiring\.json$/i, '');
  if (!base) throw new Error('Name the wiring diagram');
  const file = new File([serialize(emptyDiagram())], `${base}.wiring.json`, { type: 'application/json' });
  return uploadFile(file, parent);
}

export async function openWiringDiagram(resource: Resource): Promise<WiringDiagram> {
  return parse(await getResourceText(resource.id, resource.updated_at));
}

// Returns the updated resource; pass it to the next save so the revision check stays current.
export function saveWiringDiagram(resource: Resource, diagram: WiringDiagram): Promise<Resource> {
  return saveResourceText(resource.id, serialize(diagram), resource.updated_at);
}
