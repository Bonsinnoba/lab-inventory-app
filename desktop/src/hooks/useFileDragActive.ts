import { useEffect, useState } from 'react';

/** True while the user is dragging files anywhere over the window, so drop targets can grow. */
export default function useFileDragActive(): boolean {
  const [active, setActive] = useState(false);
  useEffect(() => {
    let depth = 0;
    const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
    const enter = (event: DragEvent) => { if (hasFiles(event)) { depth += 1; setActive(true); } };
    const leave = (event: DragEvent) => { if (hasFiles(event)) { depth = Math.max(0, depth - 1); if (!depth) setActive(false); } };
    const end = () => { depth = 0; setActive(false); };
    // Capture phase: the drop zone stops propagation, so a bubbling listener would never see the drop.
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', end, true);
    window.addEventListener('dragend', end, true);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', end, true);
      window.removeEventListener('dragend', end, true);
    };
  }, []);
  return active;
}
