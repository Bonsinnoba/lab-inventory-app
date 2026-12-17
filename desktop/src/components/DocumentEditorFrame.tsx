import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Save, X } from 'lucide-react';
import { captureAccountSession, isAccountSessionCurrent } from '../api/auth';
import { isLocalResourceRuntime, type Resource } from '../api/resources';

export type DocumentCallbacks = { onClose: () => void; onSaved: (resource: Resource) => void };
export type DocumentFormat = 'docx' | 'pdf' | 'md';

export default function DocumentEditorFrame({ resource, format, dirty, ready, save, onClose, onSaved, children, cancelTool }: DocumentCallbacks & {
  resource?: Resource;
  format: DocumentFormat;
  dirty: boolean;
  ready: boolean;
  save: (filename: string, assertCurrent: () => void) => Promise<Resource>;
  children: (saving: boolean) => ReactNode;
  cancelTool?: () => void;
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const session=useRef(captureAccountSession());
  const inFlight=useRef(false);
  const label=format==='docx'?'Word document':format==='pdf'?'PDF':'Markdown';
  const [name,setName]=useState(`Untitled.${format}`);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    const element=dialog.current;
    element?.showModal();
    return()=>element?.close();
  },[]);

  function close(){
    if(inFlight.current)return;
    if(dirty&&!window.confirm('Discard unsaved changes to this document?'))return;
    onClose();
  }
  async function saveCurrent(){
    if(!ready||inFlight.current||(!dirty&&resource))return;
    const assertCurrent=()=>{
      if(!session.current||!isAccountSessionCurrent(session.current))throw Error('The account changed. Reopen the document before saving.');
    };
    const suffix=`.${format}`;
    const trimmed=name.trim();
    const filename=trimmed.toLowerCase().endsWith(suffix)?trimmed:trimmed+suffix;
    if(!resource&&(!trimmed||trimmed.toLowerCase()===suffix||/[<>:"/\\|?*\x00-\x1f]/.test(filename)||/[. ]$/.test(trimmed))){
      setError('Enter a valid file name.');return;
    }
    inFlight.current=true;setSaving(true);setError('');
    try{
      assertCurrent();
      const updated=await save(filename,assertCurrent);
      assertCurrent();
      onSaved(updated);
    }catch(error){setError(error instanceof Error?error.message:'Unable to save the document.');}
    finally{inFlight.current=false;setSaving(false);}
  }

  return createPortal(<dialog ref={dialog} data-resource-editor aria-label={resource?`Edit ${resource.name}`:`New ${label}`}
    className={`document-editor-dialog${format==='pdf'?' document-editor-pdf':''}`}
    onCancel={event=>{event.preventDefault();if(cancelTool)cancelTool();else close();}}
    onKeyDown={event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){event.preventDefault();event.stopPropagation();void saveCurrent();}}}>
    <div className="flex h-full min-h-0 flex-col">
      <header className={`flex shrink-0 items-center justify-between gap-3 border-b border-border px-4 ${format==='pdf'?'py-1.5':'py-3'}`}>
        <div className="min-w-0 flex-1">
          {resource?<h2 className="truncate font-semibold">{resource.name}</h2>:<input aria-label="Document file name" value={name} maxLength={100}
            onChange={event=>setName(event.target.value)} disabled={saving} className="w-full max-w-sm rounded-lg border border-border bg-bg px-3 py-1.5 text-sm"/>}
          {format!=='pdf'&&<p className="mt-1 text-xs text-text-secondary">{label}{isLocalResourceRuntime()?' · Saves on this PC and syncs when connected':''}</p>}
        </div>
        <button type="button" disabled={!ready||saving||(!dirty&&!!resource)} onClick={()=>void saveCurrent()}
          className="flex items-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm text-bg disabled:opacity-50"><Save size={16}/>{saving?'Saving…':'Save'}</button>
        <button type="button" aria-label="Close editor" disabled={saving} onClick={close} className="note-island-button"><X size={18}/></button>
      </header>
      {error&&<p role="alert" className="shrink-0 border-b border-border px-4 py-2 text-sm text-status-danger">{error}</p>}
      {children(saving)}
    </div>
  </dialog>,document.body);
}
