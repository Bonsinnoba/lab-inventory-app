import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { linkedRecordId } from '../lib/recordLinks';
import { scrollWithinPanel } from '../lib/scrollWithinPanel';

export function useLinkedRecord(horizontal = false) {
  const location = useLocation();
  const id = linkedRecordId(location.search);
  const key = location.key;
  const reveal = useMemo(() => {
    let frame = 0;
    return (target: HTMLElement | null) => {
      cancelAnimationFrame(frame);
      if (!target) return;
      frame = requestAnimationFrame(() => {
        if (!target.isConnected) return;
        target.focus({ preventScroll: true });
        scrollWithinPanel(target, { center: true, horizontal });
      });
    };
  }, [id, key, horizontal]);

  return {
    id, key,
    target: (recordId: string) => recordId === id ? { ref: reveal, 'data-linked-record': true } : {},
  };
}
