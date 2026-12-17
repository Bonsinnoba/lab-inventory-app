import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Highlighter, Layers, Maximize, Plus, Redo2, RotateCw, Settings2, Trash2, Type, Undo2 } from 'lucide-react';
import { apiFetch } from '../api/http';
import { getResourceDownloadUrl, isLocalResourceRuntime, replaceResourceFile, uploadFile, type Resource } from '../api/resources';
import { captureAccountSession, isAccountSessionCurrent } from '../api/auth';
import { blankPdfPage, pdfAngle, PDF_EDIT_LIMIT, PDF_EDIT_PAGES, PDF_INK, PDF_MARK_LIMIT, rotatedPdfPoint, type PdfEditPage, type PdfMark } from '../lib/documentPdf';
import DocumentEditorFrame, { type DocumentCallbacks } from './DocumentEditorFrame';
import { EditorIsland, IslandButton } from './EditorIsland';

pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdfjs-dist/build/pdf.worker.min.mjs',import.meta.url).toString();
const pdfOptions={isEvalSupported:false};
const mime='application/pdf';

async function readPdf(resource:Resource,signal:AbortSignal):Promise<ArrayBuffer> {
  const owner=captureAccountSession();
  if(!owner)throw Error('Sign in to edit this PDF.');
  if(Number(resource.size_bytes)>PDF_EDIT_LIMIT)throw Error('PDF editing supports files up to 32 MiB.');
  const url=isLocalResourceRuntime()?getResourceDownloadUrl(resource.id):null;
  if(isLocalResourceRuntime()&&!url)throw Error('A verified PDF copy is required on this PC before editing.');
  const response=url?await fetch(url,{signal,cache:'no-store',redirect:'error'}):
    await apiFetch(`/resources/${resource.id}/download`,{signal,cache:'no-store'});
  if(response.status===413||Number(response.headers.get('Content-Length'))>PDF_EDIT_LIMIT)throw Error('PDF editing supports files up to 32 MiB.');
  if(!response.ok)throw Error('Unable to read this PDF for editing.');
  const reader=response.body?.getReader();
  if(!reader)throw Error('PDF response is empty.');
  const chunks:Uint8Array[]=[];
  let size=0;
  try{
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>PDF_EDIT_LIMIT)throw Error('PDF editing supports files up to 32 MiB.');
      chunks.push(value);
    }
  }catch(error){void reader.cancel().catch(()=>{});throw error;}
  finally{reader.releaseLock();}
  if(!isAccountSessionCurrent(owner))throw Error('The account changed. Reopen the PDF.');
  const result=new Uint8Array(size);
  let offset=0;
  for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.byteLength;}
  return result.buffer;
}

type WorkerResult = { id:number;pages?:PdfEditPage[];fixedPages?:boolean;bytes?:Uint8Array<ArrayBuffer>;error?:string };
type WorkerRequest = {kind:'inspect';bytes?:ArrayBuffer}|{kind:'build';pages:PdfEditPage[];formBytes?:ArrayBuffer};
type Draft = {pages:PdfEditPage[];index:number};
type TextMark = Extract<PdfMark,{kind:'text'}>;
type InlineText = {mark:TextMark;index?:number};

export default function PdfDocumentEditor({resource,onClose,onSaved}:DocumentCallbacks & {resource?:Resource}) {
  const worker=useRef<Worker|null>(null);
  const waiters=useRef(new Map<number,{resolve:(result:WorkerResult)=>void;reject:(error:Error)=>void}>());
  const counter=useRef(0);
  const viewport=useRef<HTMLDivElement>(null);
  const initial=useRef<Draft|null>(null);
  const [source,setSource]=useState<{data:Uint8Array<ArrayBuffer>}|null>(null);
  const [draft,setDraft]=useState<Draft>({pages:[],index:0});
  const [undo,setUndo]=useState<Draft[]>([]);
  const [redo,setRedo]=useState<Draft[]>([]);
  const [fixedPages,setFixedPages]=useState(false);
  const [loadError,setLoadError]=useState('');
  const [viewportSize,setViewportSize]=useState({width:640,height:680});
  const [fitPage,setFitPage]=useState(true);
  const [menu,setMenu]=useState<'style'|'pages'|null>(null);
  const [tool,setTool]=useState<'text'|'highlight'|null>(null);
  const [inline,setInline]=useState<InlineText|null>(null);
  const [size,setSize]=useState(14);
  const [bold,setBold]=useState(false);
  const [textInk,setTextInk]=useState<keyof typeof PDF_INK>('ink');
  const [highlightWidth,setHighlightWidth]=useState(110);
  const [highlightInk,setHighlightInk]=useState<keyof typeof PDF_INK>('yellow');
  const [progress,setProgress]=useState<number|null>(null);
  const [renderedPage,setRenderedPage]=useState('');
  const pdfDocument=useRef<PDFDocumentProxy|null>(null);
  const inlineField=useRef<HTMLTextAreaElement>(null);
  const [formChanged,setFormChanged]=useState(false);
  const page=draft.pages[draft.index];
  const markCount=draft.pages.reduce((total,item)=>total+item.marks.length,0);
  const revision=useRef(resource?.updated_at||'');

  function request(message:WorkerRequest,transfer:Transferable[]=[]):Promise<WorkerResult>{
    const engine=worker.current;
    if(!engine)return Promise.reject(Error('PDF editor is unavailable.'));
    const id=++counter.current;
    return new Promise((resolve,reject)=>{
      waiters.current.set(id,{resolve,reject});
      try{engine.postMessage({...message,id},transfer);}
      catch(error){waiters.current.delete(id);reject(error);}
    });
  }

  useEffect(()=>{
    const controller=new AbortController();
    const engine=new Worker(new URL('../lib/documentPdf.worker.ts',import.meta.url),{type:'module'});
    worker.current=engine;
    const pending=waiters.current;
    engine.onmessage=({data}:MessageEvent<WorkerResult>)=>{
      const entry=pending.get(data.id);
      pending.delete(data.id);
      if(data.error)entry?.reject(Error(data.error));else entry?.resolve(data);
    };
    engine.onerror=()=>{
      const error=Error('The PDF editor stopped unexpectedly. Reopen the file to retry.');
      for(const entry of pending.values())entry.reject(error);
      pending.clear();
      if(!controller.signal.aborted)setLoadError(error.message);
    };
    void (async()=>{
      if(resource&&!revision.current)throw Error('Reload Resources to get the current PDF revision.');
      const bytes=resource?await readPdf(resource,controller.signal):undefined;
      if(controller.signal.aborted)return;
      const preview=bytes?{data:new Uint8Array(bytes.slice(0))}:null;
      const result=await request({kind:'inspect',bytes},bytes?[bytes]:[]);
      if(controller.signal.aborted)return;
      const original={pages:resource?result.pages||[]:[blankPdfPage()],index:0};
      initial.current=original;
      setSource(preview);setDraft(original);setFixedPages(!!result.fixedPages);
    })().catch(error=>{if(!controller.signal.aborted)setLoadError(error instanceof Error?error.message:'Unable to open PDF.');});
    return()=>{
      controller.abort();engine.terminate();worker.current=null;
      for(const entry of pending.values())entry.reject(Error('PDF editor closed.'));
      pending.clear();
    };
  },[resource]);

  useEffect(()=>{
    const element=viewport.current;
    if(!element||!page)return;
    const measure=()=>setViewportSize(previous=>{
      const width=element.clientWidth,height=element.clientHeight;
      return previous.width===width&&previous.height===height?previous:{width,height};
    });
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(element);
    return()=>observer.disconnect();
  },[!!page]);

  useEffect(()=>{
    if(!inline)return;
    inlineField.current?.focus({preventScroll:true});
  },[inline!==null]);

  useEffect(()=>()=>{if(pdfDocument.current)pdfDocument.current.annotationStorage.onSetModified=null;},[]);

  function commit(pages:PdfEditPage[],index=draft.index){
    setUndo(previous=>[...previous.slice(-49),draft]);setRedo([]);
    setDraft({pages,index});
  }
  function history(direction:'undo'|'redo'){
    const from=direction==='undo'?undo:redo,target=from.at(-1);
    if(!target)return;
    setDraft(target);
    if(direction==='undo'){setUndo(from.slice(0,-1));setRedo([...redo,draft]);}
    else{setRedo(from.slice(0,-1));setUndo([...undo,draft]);}
  }
  function updatePage(patch:Partial<PdfEditPage>){commit(draft.pages.map((entry,index)=>index===draft.index?{...entry,...patch}:entry));}
  function move(direction:-1|1){
    const next=draft.index+direction;
    if(next<0||next>=draft.pages.length)return;
    const pages=draft.pages.slice();
    [pages[next],pages[draft.index]]=[pages[draft.index],pages[next]];
    commit(pages,next);
  }
  function place(event:MouseEvent<HTMLButtonElement>){
    if(!tool||!page||markCount>=PDF_MARK_LIMIT)return;
    const rect=event.currentTarget.getBoundingClientRect();
    const x=event.detail?Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width)):0.5;
    const y=event.detail?Math.max(0,Math.min(1,(event.clientY-rect.top)/rect.height)):0.5;
    const [baseX,baseY]=rotatedPdfPoint(x,y,-page.angle);
    const anchor={x:baseX,y:baseY,angle:page.angle};
    if(tool==='text')setInline({mark:{...anchor,kind:'text',ink:textInk,value:'',size,bold}});
    else updatePage({marks:[...page.marks,{...anchor,kind:'highlight',ink:highlightInk,width:highlightWidth,height:15}]});
    setTool(null);setMenu(null);
  }
  function pagesWithInline(){
    if(!inline||!page)return draft.pages;
    const mark={...inline.mark,value:inline.mark.value.trim()};
    const marks=page.marks.slice();
    if(inline.index===undefined){
      if(!mark.value)return draft.pages;
      marks.push(mark);
    }else{
      if(page.marks[inline.index]?.kind==='text'&&
        (page.marks[inline.index] as TextMark).value===mark.value)return draft.pages;
      marks.splice(inline.index,1,...(mark.value?[mark]:[]));
    }
    return draft.pages.map((item,index)=>index===draft.index?{...item,marks}:item);
  }
  function applyInline(){
    const pages=pagesWithInline();
    if(pages!==draft.pages)commit(pages);
    setInline(null);
  }
  function setLoadedPdf(document:PDFDocumentProxy){
    if(pdfDocument.current===document)return;
    if(pdfDocument.current)pdfDocument.current.annotationStorage.onSetModified=null;
    pdfDocument.current=document;
    document.annotationStorage.onSetModified=()=>setFormChanged(true);
  }

  const rotated=page&&pdfAngle(page.angle)%180!==0;
  const aspect=page?(rotated?page.width/page.height:page.height/page.width):1;
  const width=Math.max(1,Math.floor(Math.min(960,viewportSize.width-24,fitPage?(viewportSize.height-16)/aspect:Infinity)));
  const displayHeight=width*aspect;
  const scale=page?width/(rotated?page.height:page.width):1;
  const previewKey=page?`${page.id}:${page.angle}`:'';
  const awaitingPreview=page?.sourceIndex!==undefined&&renderedPage!==previewKey;
  const dirty=formChanged||!!initial.current&&pagesWithInline()!==initial.current.pages;
  const closeTool=()=>{setInline(null);setTool(null);setMenu(null);};
  const editReady=!!page&&!loadError;
  const chooseTool=(next:'text'|'highlight')=>{setMenu(null);setTool(tool===next?null:next);};

  return <DocumentEditorFrame resource={resource} format="pdf" ready={editReady} dirty={dirty} onClose={onClose} onSaved={onSaved} cancelTool={menu||tool||inline?closeTool:undefined}
    save={async(filename,check)=>{
      setProgress(null);
      try{
        const pages=pagesWithInline();
        let bytes:Uint8Array<ArrayBuffer>|undefined;
        if(formChanged){
          if(!pdfDocument.current)throw Error('Open the PDF form before saving.');
          const filled=await pdfDocument.current.saveDocument();
          check();
          const formBytes=Uint8Array.from(filled).buffer;
          if(pages===initial.current?.pages)bytes=new Uint8Array(formBytes);
          else ({bytes}=await request({kind:'build',pages,formBytes},[formBytes]));
        }else ({bytes}=await request({kind:'build',pages}));
        if(!bytes)throw Error('PDF generation returned no file.');
        if(bytes.byteLength>PDF_EDIT_LIMIT)throw Error('The edited PDF exceeds 32 MiB.');
        check();
        const oldName=resource?.original_filename||resource?.name||filename;
        const name=oldName.toLowerCase().endsWith('.pdf')?oldName:`${oldName}.pdf`;
        const file=new File([bytes],name,{type:mime});
        return await (resource?replaceResourceFile(resource.id,file,revision.current,setProgress):uploadFile(file,{},undefined,setProgress));
      }finally{setProgress(null);}
    }}>
    {saving=><>
      <div className="pdf-editor-workspace">
        <div ref={viewport} className="pdf-editor-viewport" aria-label="PDF page workspace">
          {loadError||!page?<p className="p-6 text-center text-sm" role={loadError?'alert':'status'}>{loadError||'Preparing PDF editor…'}</p>:
            <div className="document-pdf-page relative isolate mx-auto bg-white shadow-lg" style={{width,height:displayHeight}}
              ref={node=>{if(node)node.inert=saving;}}>
              {source&&<Document file={source} options={pdfOptions} loading={<p className="p-3 text-black">Rendering PDF…</p>}
                onLoadSuccess={setLoadedPdf} onLoadError={()=>setLoadError('Unable to render this PDF for editing.')}>
                {page.sourceIndex!==undefined&&<Page key={previewKey} pageNumber={page.sourceIndex+1} width={width} rotate={page.angle} renderTextLayer={false}
                  renderAnnotationLayer={fixedPages} renderForms={fixedPages} onRenderSuccess={()=>setRenderedPage(previewKey)}
                  onRenderError={()=>setLoadError('Unable to render this PDF page.')}/>}
              </Document>}
              {page.marks.map((mark,index)=>{
                if(inline?.index===index)return null;
                const [x,y]=rotatedPdfPoint(mark.x,mark.y,page.angle);
                const transform=`rotate(${page.angle-mark.angle}deg)`;
                return mark.kind==='text'
                  ? <button type="button" key={index} title="Edit text on page" aria-label={`Edit added text: ${mark.value.slice(0,60)}`}
                    className="pdf-added-text" onClick={()=>{closeTool();setInline({index,mark});}}
                    style={{left:x*100+'%',top:y*100+'%',color:PDF_INK[mark.ink].css,fontSize:mark.size*scale,
                      fontWeight:mark.bold?'bold':'normal',transform:`${transform} translateY(-85%)`}}>{mark.value}</button>
                  : <span key={index} aria-hidden className="pointer-events-none absolute" style={{left:x*100+'%',top:y*100+'%',width:mark.width*scale,height:mark.height*scale,
                    background:PDF_INK[mark.ink].css,opacity:0.35,transform,transformOrigin:'top left'}}/>;
              })}
              {inline&&(()=>{
                const [x,y]=rotatedPdfPoint(inline.mark.x,inline.mark.y,page.angle);
                return <textarea ref={inlineField} aria-label="Type on PDF page" maxLength={500} rows={2} className="pdf-inline-text"
                  style={{left:`${Math.min(x,0.76)*100}%`,top:`${Math.min(y,0.9)*100}%`,fontSize:Math.max(12,inline.mark.size*scale),
                    color:PDF_INK[inline.mark.ink].css,fontWeight:inline.mark.bold?'bold':'normal'}}
                  value={inline.mark.value} onChange={event=>setInline({...inline,mark:{...inline.mark,value:event.target.value}})}
                  onBlur={applyInline} onKeyDown={event=>{
                    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeTool();}
                    if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();applyInline();}
                  }}/>;
              })()}
              {tool&&!saving&&!awaitingPreview&&<button type="button" aria-label={tool==='text'?'Choose where to type on the PDF':'Choose where to highlight the PDF'}
                className="absolute inset-0 z-10 cursor-crosshair" onClick={place}/>}
            </div>}
        </div>
        {(progress!==null||tool)&&<p role="status" className="pdf-editor-status">
          {progress!==null?`Saving file · ${Math.round(progress)}%`:(tool==='text'?'Click the page to start typing.':'Click the page to highlight an area.')}
        </p>}
      </div>
      {editReady&&<div className="pdf-editor-toolbar">
        <EditorIsland label="PDF editing" dismiss={closeTool} popover={menu&&!saving&&
          <div className="note-island-popover pdf-editor-popover" role="group" aria-label={menu==='style'?'PDF text and highlight style':'PDF page tools'}>
            {menu==='style'?<div className="flex flex-wrap items-end gap-3">
              <label>Text size<select value={size} onChange={event=>setSize(Number(event.target.value))}>
                {[10,12,14,18,24,32,48].map(value=><option key={value}>{value}</option>)}
              </select></label>
              <label>Text colour<select value={textInk} onChange={event=>setTextInk(event.target.value as keyof typeof PDF_INK)}>
                {Object.entries(PDF_INK).filter(([key])=>key!=='yellow').map(([key,item])=><option value={key} key={key}>{item.label}</option>)}
              </select></label>
              <label className="flex items-center gap-2 pb-2"><input type="checkbox" className="!w-auto" checked={bold} onChange={event=>setBold(event.target.checked)}/>Bold</label>
              <label>Highlight width<select value={highlightWidth} onChange={event=>setHighlightWidth(Number(event.target.value))}>
                {[50,80,110,160,220].map(value=><option key={value}>{value}</option>)}
              </select></label>
              <label>Highlight colour<select value={highlightInk} onChange={event=>setHighlightInk(event.target.value as keyof typeof PDF_INK)}>
                {Object.entries(PDF_INK).map(([key,item])=><option value={key} key={key}>{item.label}</option>)}
              </select></label>
            </div>:<div className="flex flex-wrap items-center gap-2">
              <IslandButton label="Rotate page clockwise" disabled={fixedPages} onClick={()=>{updatePage({angle:pdfAngle(page.angle+90)});closeTool();}}><RotateCw size={16}/></IslandButton>
              <IslandButton label="Insert blank page after this page" disabled={fixedPages||draft.pages.length>=PDF_EDIT_PAGES} onClick={()=>{
                const index=draft.index+1;commit([...draft.pages.slice(0,index),blankPdfPage(),...draft.pages.slice(index)],index);closeTool();
              }}><Plus size={17}/></IslandButton>
              <IslandButton label="Move page earlier" disabled={fixedPages||draft.index===0} onClick={()=>{move(-1);closeTool();}}><ArrowLeft size={16}/></IslandButton>
              <IslandButton label="Move page later" disabled={fixedPages||draft.index+1===draft.pages.length} onClick={()=>{move(1);closeTool();}}><ArrowRight size={16}/></IslandButton>
              <IslandButton label="Remove this page" disabled={fixedPages||draft.pages.length<2} onClick={()=>{
                commit(draft.pages.filter((_,index)=>index!==draft.index),Math.min(draft.index,draft.pages.length-2));closeTool();
              }}><Trash2 size={16}/></IslandButton>
            </div>}
          </div>}>
          <IslandButton label="Previous PDF page" disabled={saving||!!inline||draft.index===0} onClick={()=>{setDraft({...draft,index:draft.index-1});closeTool();}}><ChevronLeft size={16}/></IslandButton>
          <span className="pdf-editor-page-count" aria-live="polite" aria-label={`Page ${draft.index+1} of ${draft.pages.length}`}>{draft.index+1} / {draft.pages.length}</span>
          <IslandButton label="Next PDF page" disabled={saving||!!inline||draft.index+1>=draft.pages.length} onClick={()=>{setDraft({...draft,index:draft.index+1});closeTool();}}><ChevronRight size={16}/></IslandButton>
          <IslandButton label={fitPage?'Switch to fit width':'Switch to fit page'} disabled={saving||!!inline} onClick={()=>setFitPage(value=>!value)}><Maximize size={15}/></IslandButton>
          <span className="note-island-separator"/>
          <IslandButton label="Undo" disabled={saving||!!inline||!undo.length} onClick={()=>{history('undo');closeTool();}}><Undo2 size={16}/></IslandButton>
          <IslandButton label="Redo" disabled={saving||!!inline||!redo.length} onClick={()=>{history('redo');closeTool();}}><Redo2 size={16}/></IslandButton>
          <span className="note-island-separator"/>
          <IslandButton label="Type on page" pressed={tool==='text'} disabled={saving||!!inline||awaitingPreview||markCount>=PDF_MARK_LIMIT} onClick={()=>chooseTool('text')}><Type size={17}/></IslandButton>
          <IslandButton label="Highlight area" pressed={tool==='highlight'} disabled={saving||!!inline||awaitingPreview||markCount>=PDF_MARK_LIMIT} onClick={()=>chooseTool('highlight')}><Highlighter size={16}/></IslandButton>
          <IslandButton label="Text and highlight style" expanded={menu==='style'} disabled={saving||!!inline} onClick={()=>{setTool(null);setMenu(menu==='style'?null:'style');}}><Settings2 size={16}/></IslandButton>
          <IslandButton label="Organize pages" expanded={menu==='pages'} disabled={saving||!!inline||fixedPages} onClick={()=>{setTool(null);setMenu(menu==='pages'?null:'pages');}}><Layers size={16}/></IslandButton>
        </EditorIsland>
      </div>}
    </>}
  </DocumentEditorFrame>;
}
