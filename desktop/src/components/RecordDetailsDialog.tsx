import {useEffect, useId, useRef, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {X} from 'lucide-react';

export default function RecordDetailsDialog({title, kind, onClose, children, wide = false}: {
  title: string; kind: string; onClose: () => void; children: ReactNode; wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return createPortal(<dialog ref={ref} aria-labelledby={titleId} onCancel={event => {event.preventDefault(); event.stopPropagation(); onClose();}}
    className={`m-auto max-h-[85vh] w-11/12 ${wide ? 'max-w-6xl' : 'max-w-xl'} overflow-hidden rounded-xl border border-border bg-surface p-0 text-text-primary shadow-xl backdrop:bg-black/60`}>
    <div className="flex max-h-[85vh] flex-col">
      <header className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0"><p className="text-[11px] text-text-secondary">{kind}</p><h2 id={titleId} className="break-words text-base font-semibold">{title}</h2></div>
        <button type="button" autoFocus aria-label="Close details" onClick={onClose}
          className="shrink-0 rounded-md p-1.5 text-text-secondary hover:bg-surface-raised hover:text-text-primary"><X size={16}/></button>
      </header>
      <div className="min-h-0 overflow-y-auto p-4">{children}</div>
    </div>
  </dialog>,document.body);
}
