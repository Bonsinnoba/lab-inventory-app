import { useOpenWiringWindow } from './WiringWindows';
import { getLocalMediaUrl } from '../api/mediaDownloads';
import { isDownloadedAudio } from '../lib/download-media';
import {getReaderPreferences} from '../lib/readerPreferences';
import { useCallback, useEffect, useMemo, useRef, useState, type WheelEvent } from 'react';
import { Resource, getResourceDownloadUrl, getDocxHtml, getResourceManifest, getResource, exportResourceToDevice, getResourcePreviewText, VERIFIED_WORD_COPY_UNAVAILABLE } from '../api/resources';
import ZoomableResource, {type PageFit} from './ZoomableResource';
import ResourceImage from './ResourceImage';
import FolderContents from './FolderContents';
import FocusedResourceMedia from './FocusedResourceMedia';
import OriginalResourcePreview from './OriginalResourcePreview';
import MinimizedResourceViewer from './MinimizedResourceViewer';
import { X, Minus, Square, Eye, Download, ChevronLeft, ChevronRight, Repeat, Maximize2, ZoomIn, ZoomOut, RotateCcw, PanelRight, Pencil, Image as ImageIcon, Video, Music, FileText, File as FileIcon, Folder, Link as LinkIcon } from 'lucide-react';
import { pdfjs } from 'react-pdf';
import ResourcePdfPreview from './ResourcePdfPreview';
import PresentationExternalPreview from './PresentationExternalPreview';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import {useVideoPoster} from './VideoResourcePoster';
import {isTauriRuntime} from '../lib/runtime';
import { resourceDisplayName } from '../lib/resourceDisplay';
import {originalResourceSource} from '../lib/originalResourceSource';
import type {MediaDisplayFit} from '../lib/mediaFrame';
import {resourceViewerArrow,boundedPdfPage,stepViewerCollection} from '../lib/resourceViewerKeys';
import {folderViewerResources} from '../lib/folderViewerResources';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {getCurrentPermissions,getStoredUser} from '../api/auth';
import {invalidateResourceAttachments} from '../api/resource-attachment-presentation';
import ResourceEditorModal from './ResourceEditorModal';
import {useToast} from '../contexts/ToastContext';
import ResourceCopyAction from './ResourceCopyAction';
import {useResourceServerReachable} from '../hooks/useOnlineOnlyResources';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

interface Props { resource: Resource; resources?: Resource[]; navigationIds?:string[]; outerResources?:Resource[]; folderOriginId?:string; onClose: () => void; onResourceSaved?: (resource: Resource) => void; }
function extension(r: Resource) { const name=r.original_filename||r.name||''; return name.split('.').pop()?.toLowerCase()||''; }
function isMarkdownResource(r: Resource) { const ext=extension(r); return ext==='md'||ext==='markdown'; }
function isEditableResource(r: Resource) { const ext=extension(r); return r.kind==='file'&&!!r.updated_at&&(ext==='pdf'||isMarkdownResource(r)||ext==='docx'); }
function iconForResource(r: Resource) { const ext=extension(r); if(['png','jpg','jpeg','gif','webp','svg'].includes(ext))return <ImageIcon size={15}/>; if(['mp4','webm','mov','m4v'].includes(ext))return <Video size={15}/>; if(['mp3','wav','ogg','m4a'].includes(ext))return <Music size={15}/>; if(ext==='pdf'||isMarkdownResource(r)||ext==='docx')return <FileText size={15}/>; if(r.kind==='folder')return <Folder size={15}/>; if(r.kind==='link')return <LinkIcon size={15}/>; return <FileIcon size={15}/>; }
function subtitleForResource(r: Resource) { return [r.kind,extension(r).toUpperCase()].filter(Boolean).join(' • '); }


function usePaneContent(resource: Resource|null,released:boolean) {
  const [text,setText]=useState<string|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState<string|null>(null);
  useEffect(()=>{
    setText(null);setError(null);setLoading(false);
    if(!resource||released||resource.kind!=='file'||(!isMarkdownResource(resource)&&!['txt','csv','json','xml','yaml','yml'].includes(extension(resource))))return;
    let cancelled=false;
    setLoading(true);
    void getResourcePreviewText(resource.id).then(value=>{if(!cancelled)setText(value);})
      .catch(error=>{if(!cancelled)setError(error instanceof Error?error.message:'Unable to load resource');})
      .finally(()=>{if(!cancelled)setLoading(false);});
    return()=>{cancelled=true;};
  },[resource?.id,resource?.updated_at,released]);
  return {text,loading,error};
}

function WordPreview({resource}:{resource:Resource}){
  const [attempt,setAttempt]=useState(0);
  const [html,setHtml]=useState<string|null>(null);
  const [error,setError]=useState('');
  const retry=()=>{setError('');setAttempt(value=>value+1);};
  useEffect(()=>{
    let active=true;
    void getDocxHtml(resource.id,resource.updated_at).then(result=>{if(active)setHtml(result.html);})
      .catch(reason=>{if(active)setError(reason instanceof Error?reason.message:'Unable to open Word document.');});
    return()=>{active=false;};
  },[resource.id,resource.updated_at,attempt]);
  useEffect(()=>{
    if(!isTauriRuntime()||!error.startsWith(VERIFIED_WORD_COPY_UNAVAILABLE))return;
    const available=()=>{if(getResourceDownloadUrl(resource.id))retry();};
    window.addEventListener('labos:resource-copies-updated',available);
    return()=>window.removeEventListener('labos:resource-copies-updated',available);
  },[resource.id,error]);
  if(error)return <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm">
    <p role="alert" className="text-status-danger">{error}</p>
    <button type="button" className="rounded border border-border px-3 py-1.5" onClick={retry}>Retry Word preview</button>
  </div>;
  if(html===null)return <div role="status" className="flex h-full items-center justify-center text-sm text-text-secondary">Opening Word document…</div>;
  return <div className="h-full overflow-auto bg-white p-8 text-black"><div dangerouslySetInnerHTML={{__html:html}}/></div>;
}
function FolderPane({folder,onSelect,onDiscovered}:{folder:Resource;onSelect:(resource:Resource,siblings:Resource[])=>void;onDiscovered:(resources:Resource[])=>void}){
  const [files,setFiles]=useState<Array<{id:string;relative_path:string;original_filename:string;size_bytes:number;mime_type:string}>>([]);
  const [directory,setDirectory]=useState('');
  const [loading,setLoading]=useState(true),[error,setError]=useState<string|null>(null),[opening,setOpening]=useState<string|null>(null);
  useEffect(()=>{let active=true;setLoading(true);setError(null);setDirectory('');getResourceManifest(folder.id).then(manifest=>{if(!active)return;setFiles(manifest.files);onDiscovered(manifest.files.filter(file=>!file.kind||file.kind==='file').map(file=>{const extension=file.original_filename.split('.').pop()?.toLowerCase()||'';const type=extension==='pdf'?'pdf':['png','jpg','jpeg','gif','webp','svg'].includes(extension)?'image':['mp4','webm','mov','m4v','mkv'].includes(extension)?'video':['mp3','wav','ogg','m4a'].includes(extension)?'audio':['txt','md','markdown','csv','json','xml','yaml','yml'].includes(extension)?'text':['doc','docx','ppt','pptx','xls','xlsx'].includes(extension)?'document':'other';return{id:file.id,name:file.original_filename,original_filename:file.original_filename,kind:'file',file_type:type,mime_type:file.mime_type,size_bytes:file.size_bytes,relative_path:file.relative_path,created_at:''} as Resource;}));}).catch(()=>{if(active)setError('Could not load this folder.');}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[folder.id,onDiscovered]);
  const open=async(id:string)=>{setOpening(id);setError(null);try{const selected=await getResource(id);onSelect(selected,folderViewerResources(files,directory,selected));}catch{setError('Could not open that file. Try again.');}finally{setOpening(null);}};
  return <div className="h-full overflow-auto bg-bg p-4"><div className="mb-3 flex items-center gap-2 text-sm font-medium text-text-primary"><Folder size={16}/>Folder contents<span className="ml-auto text-xs text-text-secondary">{files.length} items</span></div>{loading&&<div className="py-8 text-center text-sm text-text-secondary">Loading folder…</div>}{error&&<div role="alert" className="mb-2 text-xs text-status-danger">{error}</div>}{!loading&&<FolderContents files={files} directory={directory} onNavigate={setDirectory} onOpen={id=>void open(id)} opening={opening} disabled={!!opening}/>}</div>;
}
function PaneContent({resource,zoom,pdfPage,pdfFit,setPdfPages,onWheel,aspect,fit,onSelectResource,onDiscovered}:{resource:Resource|null;zoom:number;pdfPage:number;pdfFit:PageFit;setPdfPages:(pages:number)=>void;onWheel:(e:WheelEvent<HTMLDivElement>)=>void;aspect:string;fit:MediaDisplayFit;onSelectResource:(resource:Resource,siblings?:Resource[])=>void;onDiscovered:(resources:Resource[])=>void}){
  const poster=useVideoPoster(resource);
  const [,refreshCopy]=useState(0);
  const releaseRecorded=resource?.local_copy?.state==='released';
  const url=resource?getResourceDownloadUrl(resource.id):'';
  const released=releaseRecorded&&!url;
  useEffect(()=>{
    if(!releaseRecorded)return;
    const updated=()=>refreshCopy(current=>current+1);
    window.addEventListener('labos:resource-copies-updated',updated);
    return()=>window.removeEventListener('labos:resource-copies-updated',updated);
  },[releaseRecorded]);
  const reachable=useResourceServerReachable(!!released);
  const content=usePaneContent(resource,released);if(!resource)return <div className="flex h-full items-center justify-center text-sm text-text-secondary">Select a resource to compare.</div>;if(resource.kind==='folder')return <FolderPane folder={resource} onSelect={onSelectResource} onDiscovered={onDiscovered}/>;
  if(released)return <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-text-secondary">
    <p>This resource is online only.</p>
    {reachable?<ResourceCopyAction resource={resource} reachable/>:<p>Connect to the lab server to restore it.</p>}
  </div>;
  if(content.loading)return <div className="flex h-full items-center justify-center text-sm text-text-secondary">Loading preview…</div>;
  if(content.error)return <div className="flex h-full items-center justify-center p-6 text-center text-sm text-status-danger">{content.error}</div>;
  const ext=extension(resource);
  if(resource.kind==='link')return <OriginalResourcePreview key={`${resource.id}:${resource.url}:${resource.updated_at}`} resource={resource} localUrl={isTauriRuntime()&&resource.local_media_filename ? url : isDownloadedAudio(resource) ? getLocalMediaUrl(resource.id) : ''} poster={poster} aspect={aspect}/>;
  const originalExt=(resource.original_filename||resource.name||'').split('.').pop()?.toLowerCase();
  if(resource.kind==='file'&&(originalExt==='ppt'||originalExt==='pptx'))return <PresentationExternalPreview key={`${resource.id}:${resource.updated_at}`} resource={resource}/>;
  if(isTauriRuntime()&&!url&&(resource.kind==='file'||resource.local_media_filename)&&ext!=='docx')return <div className="flex h-full items-center justify-center p-6 text-center text-sm text-text-secondary">A verified file copy is not available on this PC yet. Your saved resource is unchanged.</div>;
  if(ext==='pdf')return <ZoomableResource key={resource.id} intrinsic pageFit={pdfFit} center={pdfFit==='page'||pdfFit==='height'} zoom={zoom} onWheel={onWheel}><ResourcePdfPreview key={`${resource.id}:${resource.updated_at}`} id={resource.id} revision={resource.updated_at} url={url} page={pdfPage} onPages={setPdfPages}/></ZoomableResource>;
  if(ext==='docx')return <WordPreview key={`${resource.id}:${resource.updated_at}`} resource={resource}/>;
  if(isMarkdownResource(resource)&&content.text!==null)return <pre className="h-full overflow-auto whitespace-pre-wrap p-6 text-sm leading-6 text-text-primary">{content.text}</pre>;
  if(['txt','csv','json','xml','yaml','yml'].includes(ext)&&content.text!==null)return <pre className="h-full overflow-auto whitespace-pre-wrap p-6 text-sm leading-6 text-text-primary">{content.text}</pre>;
  if(['png','jpg','jpeg','gif','webp','svg'].includes(ext))return <ZoomableResource key={resource.id} zoom={zoom} onWheel={onWheel}><ResourceImage key={`${resource.id}:${url}`} src={url} name={resource.name} aspect={aspect} fit={fit}/></ZoomableResource>;
  if(resource.file_type==='video'||resource.local_media_filename||['mp4','webm','mov','m4v'].includes(ext))return <div className="flex h-full items-center justify-center p-4"><FocusedResourceMedia key={`${resource.id}:${url}`} kind="video" src={url} poster={poster} aspect={aspect} fit={fit}/></div>;
  if(['mp3','wav','ogg','m4a'].includes(ext))return <div className="flex h-full items-center justify-center p-6"><FocusedResourceMedia key={`${resource.id}:${url}`} kind="audio" src={url}/></div>;
  return <div className="flex h-full items-center justify-center p-8 text-center text-sm text-text-secondary">No inline preview is available for this resource. Use Download to open it.</div>;
}

function ViewerModal({resource,resources=[],navigationIds,outerResources,folderOriginId,onClose}:Props){
  const [editing,setEditing]=useState<Resource|null>(null);
  const queryClient=useQueryClient();
  const {showToast}=useToast();
  const {data:permissions}=useQuery({queryKey:['resources','viewer-permissions',getStoredUser()?.id],queryFn:getCurrentPermissions});
  const canEdit=permissions?.includes('resources.edit');
  const baseList=useMemo(()=>resources.length?resources:[resource],[resources,resource]);
  const outerList=outerResources||baseList;
  const [discoveredResources,setDiscoveredResources]=useState<Resource[]>([]);
  const list=useMemo(()=>{
    const versions=new Map<string,Resource>();
    for(const item of [...outerList,...baseList,...discoveredResources,resource]){
      const previous=versions.get(item.id);
      if(!previous||(Date.parse(item.updated_at||'')||0)>=(Date.parse(previous.updated_at||'')||0))versions.set(item.id,item);
    }
    return [...versions.values()];
  },[baseList,outerList,discoveredResources,resource]);
  const initialIndex=Math.max(0,baseList.findIndex(r=>r.id===resource.id));
  const [leftId,setLeftId]=useState<string|null>(resource.id);const [rightId,setRightId]=useState<string|null>(baseList.length>1?baseList[(initialIndex+1)%baseList.length]?.id??null:null);
  const [leftNavigationIds,setLeftNavigationIds]=useState<string[]|null>(navigationIds||null),[rightNavigationIds,setRightNavigationIds]=useState<string[]|null>(navigationIds||null);
  const [leftOuterAnchor,setLeftOuterAnchor]=useState<string|null>(folderOriginId||null),[rightOuterAnchor,setRightOuterAnchor]=useState<string|null>(folderOriginId||null);
  const [navigationError,setNavigationError]=useState<string|null>(null);
  const parentFolderScope=!!navigationIds;
  useEffect(()=>{if(parentFolderScope)setDiscoveredResources(current=>[...current.filter(item=>item.id!==resource.id),resource]);},[resource,parentFolderScope]);
  const [isSplit,setIsSplit]=useState(()=>localStorage.getItem('labos-resource-viewer-split')==='1');const [size,setSize]=useState<'medium'|'large'>(()=>(localStorage.getItem('labos-resource-viewer-size') as 'medium'|'large')||'medium');
  const [minimized,setMinimized]=useState(false),[showHeaders,setShowHeaders]=useState(()=>getReaderPreferences().viewerHeaders),[downloadingId,setDownloadingId]=useState<string|null>(null),[downloadError,setDownloadError]=useState<string|null>(null);
  const [leftAspect,setLeftAspect]=useState(()=>getReaderPreferences().viewerAspect),[rightAspect,setRightAspect]=useState(()=>getReaderPreferences().viewerAspect);
  const [leftPdfFit,setLeftPdfFit]=useState<PageFit>('actual'),[rightPdfFit,setRightPdfFit]=useState<PageFit>('actual');
  const [leftFit,setLeftFit]=useState<MediaDisplayFit>(()=>getReaderPreferences().viewerFit as MediaDisplayFit),[rightFit,setRightFit]=useState<MediaDisplayFit>(()=>getReaderPreferences().viewerFit as MediaDisplayFit);
  const [hoveredPane,setHoveredPane]=useState<'left'|'right'>('left');const [pickerFor,setPickerFor]=useState<'left'|'right'|null>(null);const [pickerQuery,setPickerQuery]=useState('');
  const activePane=useRef<'left'|'right'>('left');
  const activatePane=useCallback((pane:'left'|'right')=>{activePane.current=pane;setHoveredPane(pane);},[]);
  const [leftZoom,setLeftZoom]=useState(1),[rightZoom,setRightZoom]=useState(1);const [leftPdfPage,setLeftPdfPage]=useState(1),[rightPdfPage,setRightPdfPage]=useState(1);const [leftPdfPages,setLeftPdfPages]=useState(0),[rightPdfPages,setRightPdfPages]=useState(0);
  const left=list.find(r=>r.id===leftId)||resource,right=rightId?list.find(r=>r.id===rightId)||null:null;
  useEffect(()=>{
    let active=true;setNavigationError(null);
    const pending=[leftNavigationIds&&left.created_at===''?left:null,isSplit&&rightNavigationIds&&right?.created_at===''?right:null].filter((item):item is Resource=>!!item);
    for(const id of new Set(pending.map(item=>item.id)))void getResource(id).then(resolved=>{if(active)setDiscoveredResources(current=>[...current.filter(item=>item.id!==resolved.id),resolved]);}).catch(()=>{if(active)setNavigationError('Could not open this folder member. Return to the folder and try again.');});
    return()=>{active=false;};
  },[left.id,left.created_at,right?.id,right?.created_at,isSplit,leftNavigationIds,rightNavigationIds]);
  useEffect(()=>localStorage.setItem('labos-resource-viewer-split',isSplit?'1':'0'),[isSplit]);useEffect(()=>localStorage.setItem('labos-resource-viewer-size',size),[size]);
  useEffect(()=>{setLeftPdfPage(1);setLeftPdfPages(0);setLeftZoom(1);},[left.id]);useEffect(()=>{setRightPdfPage(1);setRightPdfPages(0);setRightZoom(1);},[right?.id]);
  useEffect(()=>{
    const handler=(e:KeyboardEvent)=>{
      if(minimized||editing||document.querySelector('dialog[data-resource-editor][open]'))return;
      if(pickerFor&&e.key==='Escape'){setPickerFor(null);setPickerQuery('');return;}
      if(pickerFor===activePane.current)return;
      if(e.key==='Escape'){if(!e.defaultPrevented)onClose();return;}
      const active=document.activeElement;
      if(active instanceof HTMLInputElement||active instanceof HTMLTextAreaElement||active instanceof HTMLSelectElement||(active instanceof HTMLElement&&active.isContentEditable))return;
      if(!e.shiftKey&&(active instanceof HTMLVideoElement||active instanceof HTMLAudioElement))return;
      const useLeft=!isSplit||activePane.current==='left'||!right,current=useLeft?left:right;
      const isPdf=!!current&&extension(current)==='pdf';
      const pages=isPdf?(useLeft?leftPdfPages:rightPdfPages):0;
      const scope=useLeft?leftNavigationIds:rightNavigationIds;
      const action=resourceViewerArrow(e,pages,!!scope,isPdf);
      if(!action)return;
      e.preventDefault();
      if(action.scope==='resource'||action.scope==='folder'){
        const setId=useLeft?setLeftId:setRightId;
        const anchor=action.scope==='resource'?(useLeft?leftOuterAnchor:rightOuterAnchor):null;
        const ids=action.scope==='folder'?(scope||[]):outerList.map(item=>item.id);
        const next=current?stepViewerCollection(current.id,action.direction,ids,anchor):null;
        if(!next)return;
        setId(next);
        if(action.scope==='resource'){
          (useLeft?setLeftNavigationIds:setRightNavigationIds)(null);
          (useLeft?setLeftOuterAnchor:setRightOuterAnchor)(null);
        }
      }else{
        const setPage=useLeft?setLeftPdfPage:setRightPdfPage;
        setPage(page=>boundedPdfPage(page,action.direction,pages));
      }
    };
    window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler);
  },[onClose,isSplit,hoveredPane,pickerFor,outerList,minimized,left,right,leftPdfPages,rightPdfPages,leftNavigationIds,rightNavigationIds,leftOuterAnchor,rightOuterAnchor,editing]);
  const saveEdit=(updated:Resource)=>{
    setDiscoveredResources(current=>[...current.filter(item=>item.id!==updated.id),updated]);
    setEditing(null);
    void invalidateResourceAttachments(queryClient);
    showToast(isTauriRuntime()?'Document saved on this PC · pending sync':'Document saved');
  };
  const choose=(pane:'left'|'right',id:string,scope:string[]|null=null,anchor:string|null=null)=>{if(pane==='left'){setLeftId(id);setLeftNavigationIds(scope);setLeftOuterAnchor(anchor);}else{setRightId(id);setRightNavigationIds(scope);setRightOuterAnchor(anchor);}setPickerFor(null);setPickerQuery('');};
  const openPicker=(pane:'left'|'right')=>{setPickerFor(pane);setPickerQuery('');};
  const closePane=(pane:'left'|'right')=>{if(!isSplit){onClose();return;}setPickerFor(pane);setPickerQuery('');if(pane==='left')setLeftId(null);else setRightId(null);};
  const downloadResource=async(item:Resource)=>{if((item.kind!=='file'&&!item.local_media_filename)||downloadingId)return;setDownloadError(null);setDownloadingId(item.id);try{if(isTauriRuntime()){await exportResourceToDevice(item.id);}else{const filename=(item.original_filename||item.name||'resource').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').trim()||'resource';const link=document.createElement('a');link.href=item.kind==='link'?getLocalMediaUrl(item.id,true):getResourceDownloadUrl(item.id,true);link.download=filename;link.rel='noopener';document.body.appendChild(link);link.click();link.remove();}}catch(error){setDownloadError(error instanceof Error?error.message:'Could not download this resource.');}finally{setDownloadingId(null);}};
  const filtered=list.filter(r=>`${r.name||''} ${r.original_filename||''}`.toLowerCase().includes(pickerQuery.toLowerCase()));
  const zoomFor=(pane:'left'|'right')=>pane==='left'?leftZoom:rightZoom;const setZoomFor=(pane:'left'|'right',value:number)=>pane==='left'?setLeftZoom(value):setRightZoom(value);
  const wheelFor=(pane:'left'|'right')=>(e:WheelEvent<HTMLDivElement>)=>{if(!e.ctrlKey&&!e.metaKey)return;e.preventDefault();setZoomFor(pane,Math.max(.25,Math.min(4,zoomFor(pane)+(e.deltaY<0?.1:-.1))));};
  const renderPicker=(pane:'left'|'right',current:Resource|null)=><div className="flex h-full min-h-0 flex-col bg-bg p-4" tabIndex={-1} data-resource-pane={pane} onMouseEnter={()=>setHoveredPane(pane)} onPointerDownCapture={e=>{activatePane(pane);if(!(e.target as HTMLElement).closest('input,textarea,select,button,a,video,audio,[contenteditable=true]'))e.currentTarget.focus({preventScroll:true});}} onFocusCapture={()=>activatePane(pane)}><div className="mb-3 flex items-center justify-between"><div><div className="text-sm font-medium text-text-primary">Select resource</div><div className="text-[11px] text-text-secondary">Choose what this {pane} pane displays.</div></div>{current&&<button onClick={()=>{setPickerFor(null);setPickerQuery('');}} className="rounded p-1.5 text-text-secondary hover:bg-surface-raised" title="Cancel"><X size={15}/></button>}</div><input autoFocus value={pickerQuery} onChange={e=>setPickerQuery(e.target.value)} placeholder="Search resources" className="mb-3 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"/><div className="min-h-0 flex-1 space-y-1 overflow-auto">{filtered.map(item=><button key={item.id} onClick={()=>choose(pane,item.id)} className="flex w-full items-center gap-3 rounded-lg border border-transparent px-3 py-3 text-left text-sm text-text-primary hover:border-border hover:bg-surface"><span className="text-text-secondary">{iconForResource(item)}</span><span className="min-w-0 flex-1"><span className="block truncate">{resourceDisplayName(item)}</span><span className="block text-[10px] text-text-secondary">{subtitleForResource(item)}</span></span><span className="text-[10px] text-text-secondary">{extension(item).toUpperCase()}</span></button>)}{filtered.length===0&&<div className="py-10 text-center text-sm text-text-secondary">No matching resources.</div>}</div></div>;
  const selectPaneResource=(pane:'left'|'right',item:Resource,siblings?:Resource[])=>{const origin=pane==='left'?left:right;setDiscoveredResources(current=>Array.from(new Map([...(siblings||[]),...current,item].map(resource=>[resource.id,resource])).values()));choose(pane,item.id,siblings?siblings.map(resource=>resource.id):null,siblings&&origin?.kind==='folder'?origin.id:null);};
  const onFolderDiscovered=useCallback((items:Resource[])=>setDiscoveredResources(current=>{const known=new Map(current.map(item=>[item.id,item]));for(const item of items)if(!known.has(item.id))known.set(item.id,item);return Array.from(known.values());}),[]);
  const renderPane=(r:Resource|null,pane:'left'|'right')=>{const isLeft=pane==='left',pdfPage=isLeft?leftPdfPage:rightPdfPage,pdfFit=isLeft?leftPdfFit:rightPdfFit,pdfPages=isLeft?leftPdfPages:rightPdfPages,setPdfPages=isLeft?setLeftPdfPages:setRightPdfPages,setPdfPage=isLeft?setLeftPdfPage:setRightPdfPage,zoom=zoomFor(pane),selecting=pickerFor===pane;if(selecting)return <div className="flex min-w-0 min-h-0 flex-1 flex-col border border-border bg-bg">{renderPicker(pane,r)}</div>;return <div className="flex min-w-0 min-h-0 flex-1 flex-col border border-border bg-bg" tabIndex={-1} data-resource-pane={pane} onMouseEnter={()=>setHoveredPane(pane)} onPointerDownCapture={e=>{activatePane(pane);if(!(e.target as HTMLElement).closest('input,textarea,select,button,a,video,audio,[contenteditable=true]'))e.currentTarget.focus({preventScroll:true});}} onFocusCapture={()=>activatePane(pane)}>{showHeaders&&<div className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-border px-3"><div className="flex min-w-0 items-center gap-2"><span className="text-text-secondary">{r?iconForResource(r):<FileText size={15}/>}</span><div className="min-w-0"><div className="truncate text-sm font-medium text-text-primary">{r?resourceDisplayName(r):'Choose a resource'}</div><div className="text-[10px] text-text-secondary">{r?subtitleForResource(r):'Compare pane'}</div></div></div><div className="flex max-w-full flex-wrap items-center justify-end gap-1">{r&&(r.file_type==='image'||r.file_type==='video'||!!r.local_media_filename||['png','jpg','jpeg','gif','webp','svg','mp4','webm','mov','m4v'].includes(extension(r))||(r.kind==='link'&&!!originalResourceSource(r.url)?.embed))&&<select aria-label={`${pane} media aspect ratio`} title="Display frame ratio (letterboxed, file unchanged)" className="max-w-24 rounded bg-surface text-xs text-text-primary p-1" value={isLeft?leftAspect:rightAspect} onChange={e=>isLeft?setLeftAspect(e.target.value):setRightAspect(e.target.value)}>{['auto','16/9','4/3','1/1','9/16'].map(ratio=><option key={ratio} value={ratio}>{ratio==='auto'?'Original':ratio.replace('/',':')}</option>)}</select>}{r?.kind==='file'&&(r.file_type==='image'||r.file_type==='video'||['png','jpg','jpeg','gif','webp','svg','mp4','webm','mov','m4v'].includes(extension(r)))&&<select aria-label={`${pane} media fit`} title="Fit shows the whole file; Fill crops to the selected frame. File bytes are unchanged." className="max-w-20 rounded bg-surface p-1 text-xs text-text-primary" value={isLeft?leftFit:rightFit} onChange={e=>isLeft?setLeftFit(e.target.value as MediaDisplayFit):setRightFit(e.target.value as MediaDisplayFit)}><option value="contain">Fit</option><option value="cover">Fill (crop)</option></select>}{r&&<button onClick={()=>openPicker(pane)} className="rounded px-2 py-1 text-xs text-text-primary hover:bg-surface-raised">Change</button>}{r&&isEditableResource(r)&&canEdit&&<button onClick={()=>setEditing(r)} className="flex items-center gap-1 rounded px-2 py-1 text-xs text-text-primary hover:bg-surface-raised"><Pencil size={13}/>Edit</button>}{r&&(r.kind==='file'||!!r.local_media_filename)&&<button type="button" onClick={()=>void downloadResource(r)} disabled={downloadingId===r.id} className="rounded p-1.5 text-text-primary hover:bg-surface-raised disabled:opacity-50" title="Download to this device" aria-label={`Download ${r.name||'resource'} to this device`}>{downloadingId===r.id?<span className="text-[10px]">…</span>:<Download size={14}/>}</button>}<button onClick={()=>closePane(pane)} className="rounded p-1.5 text-text-primary hover:bg-surface-raised" title={isSplit?'Close split pane':'Close viewer'} aria-label={isSplit?'Close split pane':'Close viewer'}><X size={15}/></button></div></div>}<div className="min-h-0 flex-1">{r?.created_at===''&&(isLeft?leftNavigationIds:rightNavigationIds)?<div role="status" className="p-6 text-sm text-text-secondary">{navigationError||'Opening folder member…'}</div>:<PaneContent resource={r} zoom={zoom} pdfPage={pdfPage} pdfFit={pdfFit} setPdfPages={setPdfPages} onWheel={wheelFor(pane)} aspect={isLeft?leftAspect:rightAspect} fit={isLeft?leftFit:rightFit} onSelectResource={(item,siblings)=>selectPaneResource(pane,item,siblings)} onDiscovered={onFolderDiscovered}/>}</div>{r&&extension(r)==='pdf'&&pdfPages>0&&<div className="flex items-center justify-center gap-3 border-t border-border py-2 text-xs text-text-secondary"><button aria-label={`${pane} previous PDF page`} title="Previous page (Left arrow)" disabled={pdfPage<=1} onClick={()=>setPdfPage(p=>p-1)} className="disabled:opacity-30"><ChevronLeft size={15}/></button><span title="Left/Right: PDF pages or folder files · Shift+Left/Right: outer resources" aria-live="polite">{pdfPage} / {pdfPages}</span><button aria-label={`${pane} next PDF page`} title="Next page (Right arrow)" disabled={pdfPage>=pdfPages} onClick={()=>setPdfPage(p=>p+1)} className="disabled:opacity-30"><ChevronRight size={15}/></button><select aria-label={`${pane} PDF fit`} value={pdfFit} onChange={event=>{
  (isLeft?setLeftPdfFit:setRightPdfFit)(event.target.value as PageFit);
  setZoomFor(pane,1);
}} className="rounded border border-border bg-surface px-2 py-1 text-xs text-text-primary">
  <option value="actual">Actual size</option>
  <option value="width">Fit to width</option>
  <option value="height">Fit to height</option>
  <option value="page">Fit to both</option>
</select></div>}</div>;};
  const containerSizeClass=size==='large'?'w-[99vw] h-[99vh]':'w-full h-full max-w-6xl max-h-[90vh]';
  return <>{minimized&&<MinimizedResourceViewer onRestore={()=>setMinimized(false)}/>}<div role="dialog" aria-modal={!minimized} aria-label="Resource viewer" data-resource-viewer="true" style={{display:minimized?'none':undefined}} className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70"><div className={`${containerSizeClass} flex min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-2xl`}><div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] min-h-12 items-center gap-2 border-b border-border px-3"><div className="flex items-center gap-2 text-sm font-medium text-text-primary"><FileText size={15}/><span title="Left/Right: PDF pages or folder files · Shift+Left/Right: outer resources">Resource Viewer</span></div><div className="flex items-center justify-center gap-1"><button title="Show or hide file headers" aria-pressed={showHeaders} onClick={()=>setShowHeaders(v=>!v)} className="rounded p-1.5 text-text-primary hover:bg-surface-raised"><Eye size={15}/></button><button title="Zoom in" onClick={()=>setZoomFor(hoveredPane,Math.min(4,zoomFor(hoveredPane)+.1))} className="rounded p-1.5 text-text-primary hover:bg-surface-raised"><ZoomIn size={15}/></button><button title="Zoom out" onClick={()=>setZoomFor(hoveredPane,Math.max(.25,zoomFor(hoveredPane)-.1))} className="rounded p-1.5 text-text-primary hover:bg-surface-raised"><ZoomOut size={15}/></button><button title="Reset zoom" onClick={()=>setZoomFor(hoveredPane,1)} className="rounded p-1.5 text-text-primary hover:bg-surface-raised"><RotateCcw size={15}/></button><button title="Toggle compare" onClick={()=>{setIsSplit(v=>!v);setRightId(id=>id||(list.find(r=>r.id!==left.id)?.id??null));}} className={`rounded p-1.5 ${isSplit?'bg-surface-raised text-accent':'text-text-primary hover:bg-surface-raised'}`}><PanelRight size={15}/></button><button title="Repeat selection" onClick={()=>{setRightId(left.id);setRightNavigationIds(leftNavigationIds);setRightOuterAnchor(leftOuterAnchor);setIsSplit(true);}} className="rounded p-1.5 text-text-primary hover:bg-surface-raised"><Repeat size={15}/></button></div><div className="flex items-center justify-end gap-1"><button title="Minimize viewer" aria-label="Minimize viewer" onClick={()=>setMinimized(true)} className="rounded p-1.5 text-text-primary hover:bg-surface-raised"><Minus size={15}/></button><button title="Normal viewer size" aria-label="Normal viewer size" aria-pressed={size==='medium'} onClick={()=>setSize('medium')} className="rounded p-1.5 text-text-primary hover:bg-surface-raised"><Square size={15}/></button><button title="Expand viewer" aria-label="Expand viewer" aria-pressed={size==='large'} onClick={()=>setSize('large')} className="rounded p-1.5 text-text-primary hover:bg-surface-raised"><Maximize2 size={15}/></button><button title="Close" onClick={onClose} className="rounded p-1.5 text-text-primary hover:bg-surface-raised"><X size={16}/></button></div></div>{downloadError&&<div role="alert" className="mx-2 mt-2 rounded border border-status-danger bg-surface px-3 py-2 text-xs text-status-danger">{downloadError}</div>}<div className="min-h-0 flex flex-1 gap-2 p-2">{renderPane(left,'left')}{isSplit&&renderPane(right,'right')}</div></div></div>{editing&&<ResourceEditorModal key={editing.id} resource={editing} onClose={()=>setEditing(null)} onSaved={saveEdit}/>}</>;
}

function OpenWiringWindow({resource,onClose}:Props){
 const open=useOpenWiringWindow();
 const opened=useRef(false);
 useEffect(()=>{if(opened.current)return;opened.current=true;open(resource);onClose();},[open,resource,onClose]);
 return null;
}

export default function ResourceViewerModal(props:Props){
 return /\.wiring\.json$/i.test(props.resource.original_filename||props.resource.name)?<OpenWiringWindow {...props}/>:<ViewerModal {...props}/>;
}
