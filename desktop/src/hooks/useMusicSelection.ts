import { useCallback, useState } from 'react';

export function useMusicSelection() {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);

  const toggleSelection = useCallback((id: string, addToRange = false, allIds?: string[]) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (addToRange && lastSelectedId && allIds) {
        const lastIndex = allIds.indexOf(lastSelectedId);
        const currentIndex = allIds.indexOf(id);
        if (lastIndex !== -1 && currentIndex !== -1) {
          const [start, end] = [Math.min(lastIndex, currentIndex), Math.max(lastIndex, currentIndex)];
          for (let i = start; i <= end; i++) {
            next.add(allIds[i]);
          }
          setLastSelectedId(id);
          return next;
        }
      }
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      setLastSelectedId(id);
      return next;
    });
  }, [lastSelectedId]);

  const selectAll = useCallback((ids: string[]) => {
    setSelectedIds(new Set(ids));
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
    setLastSelectedId(null);
  }, []);

  const selectNone = useCallback(() => {
    setSelectedIds(new Set());
  }, []);

  return {
    selectedIds,
    toggleSelection,
    selectAll,
    clearSelection,
    selectNone,
    lastSelectedId,
  };
}
