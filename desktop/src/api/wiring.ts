// Wiring diagrams are ordinary resource files, so folders, sync and permissions apply.
import { getResourceText, saveResourceText, uploadFile, type Resource } from './resources';
import { emptyDiagram, serialize, type WiringDiagram } from '../lib/wiring-format';
import { openWiringDiagram as open, saveWiringDiagram as save } from '../lib/wiring-persistence';

export function createWiringDiagram(name: string, parent: Parameters<typeof uploadFile>[1] = {}): Promise<Resource> {
  const base = name.trim().replace(/\.wiring\.json$/i, '');
  if (!base) throw new Error('Name the wiring diagram');
  const file = new File([serialize(emptyDiagram())], `${base}.wiring.json`, { type: 'application/json' });
  return uploadFile(file, parent);
}

export async function openWiringDiagram(resource: Resource): Promise<WiringDiagram> {
  return open(resource, getResourceText);
}

// Returns the updated resource; pass it to the next save so the revision check stays current.
export function saveWiringDiagram(resource: Resource, diagram: WiringDiagram): Promise<Resource> {
  return save(resource, diagram, saveResourceText) as Promise<Resource>;
}
