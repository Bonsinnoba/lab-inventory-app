import type { Resource } from '../api/resources';

// Display-only helpers: stored names, filenames, search and API payloads are unchanged.
export function isWiringDiagramResource(resource: Pick<Resource, 'name' | 'original_filename'>): boolean {
  return /\.wiring\.json$/i.test(resource.name || '') || /\.wiring\.json$/i.test(resource.original_filename || '');
}

export function resourceDisplayName(resource: Pick<Resource, 'name' | 'original_filename'>): string {
  if (!isWiringDiagramResource(resource)) return resource.name;
  return resource.name.replace(/\.wiring\.json$/i, '');
}

export function resourceTypeLabel(resource: Resource): string {
  if (resource.kind === 'folder') return 'Folder';
  if (resource.kind === 'link') return 'Link';
  if (isWiringDiagramResource(resource)) return 'Wiring diagram';
  switch (resource.file_type) {
    case 'image': return 'Image';
    case 'video':
    case 'youtube': return 'Video';
    case 'audio': return 'Audio';
    case 'pdf': return 'PDF';
    case 'text': return 'Text';
    case 'document': return 'Document';
    default: return 'File';
  }
}
