import type { Resource } from '../api/resources';
import { resourceDisplayName, resourceTypeLabel } from './resourceDisplay';

export type ResourceSortMode = 'recent' | 'oldest' | 'name' | 'name-desc' | 'type' | 'size';
export const RESOURCE_SORT_MODES: Array<{ id: ResourceSortMode; label: string }> = [
  { id: 'recent', label: 'Recently added' },
  { id: 'oldest', label: 'Oldest first' },
  { id: 'name', label: 'Name A to Z' },
  { id: 'name-desc', label: 'Name Z to A' },
  { id: 'type', label: 'Type' },
  { id: 'size', label: 'Largest first' },
];
export const DEFAULT_RESOURCE_SORT: ResourceSortMode = 'recent';

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const byName = (a: Resource, b: Resource) => collator.compare(resourceDisplayName(a), resourceDisplayName(b));
const timestamp = (row: Resource) => Date.parse(row.created_at || row.updated_at || '') || 0;

// Stable, presentation-only ordering. Folders stay together at the top for the
// name and type sorts; rows without a size always sort last.
export function sortResources(rows: Resource[], mode: ResourceSortMode): Resource[] {
  const sorted = [...rows];
  const folderRank = (row: Resource) => (row.kind === 'folder' ? 0 : 1);
  switch (mode) {
    case 'oldest':
      sorted.sort((a, b) => timestamp(a) - timestamp(b));
      break;
    case 'name':
      sorted.sort((a, b) => folderRank(a) - folderRank(b) || byName(a, b));
      break;
    case 'name-desc':
      sorted.sort((a, b) => folderRank(a) - folderRank(b) || byName(b, a));
      break;
    case 'type':
      sorted.sort((a, b) => folderRank(a) - folderRank(b) || collator.compare(resourceTypeLabel(a), resourceTypeLabel(b)) || byName(a, b));
      break;
    case 'size':
      sorted.sort((a, b) => {
        const sa = typeof a.size_bytes === 'number' ? a.size_bytes : -1;
        const sb = typeof b.size_bytes === 'number' ? b.size_bytes : -1;
        return sb - sa || byName(a, b);
      });
      break;
    default:
      sorted.sort((a, b) => timestamp(b) - timestamp(a));
  }
  return sorted;
}
