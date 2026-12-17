import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { getResourceText, isLocalResourceRuntime, saveResourceText, type Resource } from '../api/resources';
import DocumentEditorFrame, { type DocumentCallbacks } from './DocumentEditorFrame';
import MarkdownVersionHistory from './MarkdownVersionHistory';

const PdfDocumentEditor=lazy(()=>import('./PdfDocumentEditor'));
const WordDocumentEditor=lazy(()=>import('./WordDocumentEditor'));

type Props = DocumentCallbacks & ({resource:Resource;create?:never}|{resource?:never;create:'pdf'|'docx'});

function MarkdownEditor({resource,onClose,onSaved}:DocumentCallbacks & {resource:Resource}){
  const [content,setContent]=useState('');
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const initial=useRef('');
  useEffect(()=>{
    let active=true;
    void getResourceText(resource.id,resource.updated_at).then(text=>{
      if(active){initial.current=text;setContent(text);}
    }).catch(error=>{if(active)setError(error instanceof Error?error.message:'Unable to open Markdown.');})
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[resource.id,resource.updated_at]);
  return <DocumentEditorFrame resource={resource} format="md" dirty={content!==initial.current} ready={!loading&&!error}
    onClose={onClose} onSaved={onSaved} save={()=>saveResourceText(resource.id,content,resource.updated_at)}>
    {saving=><>
      {isLocalResourceRuntime()&&<MarkdownVersionHistory resourceId={resource.id} onUse={setContent} disabled={loading||saving}/>}
      {loading||error?<p className="p-5 text-sm" role={error?'alert':'status'}>{error||'Opening Markdown…'}</p>:
        <textarea aria-label="Markdown content" value={content} disabled={saving} spellCheck={false}
          onChange={event=>setContent(event.target.value)} className="min-h-0 w-full flex-1 resize-none bg-bg p-5 font-mono text-sm"/>}
    </>}
  </DocumentEditorFrame>;
}

export default function ResourceEditorModal(props:Props){
  const {resource,onClose,onSaved}=props;
  const extension=props.create||(resource?.original_filename||resource?.name||'').split('.').pop()?.toLowerCase();
  const callbacks={onClose,onSaved};
  if(resource&&(extension==='md'||extension==='markdown'))return <MarkdownEditor resource={resource} {...callbacks}/>;
  return <Suspense fallback={<div role="status" className="fixed inset-0 z-[300] grid place-items-center bg-black/70 text-white">Opening document editor…</div>}>
    {extension==='docx'?<WordDocumentEditor resource={resource} {...callbacks}/>:<PdfDocumentEditor resource={resource} {...callbacks}/>}
  </Suspense>;
}
