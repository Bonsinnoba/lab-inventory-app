import type { ReactNode } from 'react';

export function EditorIsland({ label, children, popover, dismiss }: {
  label: string; children: ReactNode; popover?: ReactNode; dismiss?: () => void;
}) {
  return <div className="note-island-area" onKeyDown={event => {
    if(event.key==='Escape'&&popover&&dismiss){event.preventDefault();event.stopPropagation();dismiss();}
  }}>
    {popover}
    <div className="note-island" role="toolbar" aria-label={label}>{children}</div>
  </div>;
}

export function IslandButton({ label, children, onClick, disabled, pressed, expanded }: {
  label: string; children: ReactNode; onClick: () => void;
  disabled?: boolean; pressed?: boolean; expanded?: boolean;
}) {
  return <button type="button" title={label} aria-label={label} aria-pressed={pressed} aria-expanded={expanded}
    className="note-island-button" disabled={disabled} onMouseDown={event=>event.preventDefault()} onClick={onClick}>
    {children}
  </button>;
}
