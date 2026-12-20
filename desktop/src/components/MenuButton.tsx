import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

export interface MenuItem { id: string; label: string; icon?: ReactNode; disabled?: boolean; onSelect: () => void }

const BASE = 'inline-flex items-center gap-2 px-3 py-1.5 rounded-sm text-sm focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:opacity-40 disabled:cursor-not-allowed';
const STYLE = { default: 'bg-surface-raised border border-border hover:border-accent', primary: 'bg-accent text-bg hover:opacity-90' };

/** A button that opens a small menu. Arrow keys move, Enter selects, Escape closes and returns focus. */
export default function MenuButton({ label, icon, items, variant = 'default', disabled = false, title }: {
  label: string; icon?: ReactNode; items: MenuItem[]; variant?: keyof typeof STYLE; disabled?: boolean; title?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const entries = () => Array.from(root.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);

  useEffect(() => {
    if (!open) return;
    const away = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away);
    entries()[0]?.focus();
    return () => document.removeEventListener('mousedown', away);
  }, [open]);

  const close = (refocus: boolean) => { setOpen(false); if (refocus) trigger.current?.focus(); };
  const onKeyDown = (event: React.KeyboardEvent) => {
    const list = entries(), at = list.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'Escape') { event.preventDefault(); close(true); }
    else if (event.key === 'Tab') close(false);
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!list.length) return;
      list[(at + (event.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length].focus();
    }
  };

  return (
    <div ref={root} className="relative inline-block" onKeyDown={onKeyDown}>
      <button ref={trigger} type="button" disabled={disabled} title={title} aria-haspopup="menu" aria-expanded={open}
        onClick={() => setOpen(value => !value)} className={`${BASE} ${STYLE[variant]}`}>
        {icon}{label}<ChevronDown size={14} aria-hidden />
      </button>
      {open && (
        <div role="menu" aria-label={label} className="absolute right-0 z-30 mt-1 min-w-[13rem] rounded-md border border-border bg-surface p-1 shadow-lg">
          {items.map(item => (
            <button key={item.id} type="button" role="menuitem" disabled={item.disabled}
              onClick={() => { close(true); item.onSelect(); }}
              className="flex w-full items-center gap-2 rounded-sm px-3 py-2 text-left text-sm hover:bg-surface-raised focus:bg-surface-raised focus:outline-none disabled:opacity-40 disabled:cursor-not-allowed">
              {item.icon}{item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
