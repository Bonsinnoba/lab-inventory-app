import { useNavigate } from 'react-router-dom';
import { recordDestination } from '../lib/recordLinks';
import {useRef,useState} from 'react';
import NotePreview from './NotePreview';
import {getReaderPreferences} from '../lib/readerPreferences';

// Assistant text is untrusted: render formatting without loading remote media.
export function assistantDisplayText(text:string){return text.replace(/!\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/\[video: /gi,'[Video — ');}
export default function AssistantMarkdown({text}:{text:string}){
 const navigate=useNavigate();
 const [copied,setCopied]=useState<string|null>(null),[error,setError]=useState(''),responseBody=useRef<HTMLDivElement>(null);
 const copy=async(value:string,id:string,element?:Element|null)=>{try{let rich=false;if(element&&typeof ClipboardItem!=='undefined'&&navigator.clipboard.write){const fragment=element.cloneNode(true) as HTMLElement;fragment.querySelectorAll('[data-copy-controls]').forEach(node=>node.remove());try{await navigator.clipboard.write([new ClipboardItem({'text/plain':new Blob([value],{type:'text/plain'}),'text/html':new Blob([fragment.innerHTML],{type:'text/html'})})]);rich=true;}catch{/* Plain text remains available on systems without HTML clipboard support. */}}if(!rich)await navigator.clipboard.writeText(value);setCopied(id);setError('');}catch{setError('Copy failed. Select the text and press Ctrl+C.');}};
 const blocks:JSX.Element[]=[];const fence=/^\s*```([^\n]*)\n([\s\S]*?)(?:^\s*```\s*$|$(?![\s\S]))/gm;let cursor=0,match:RegExpExecArray|null;
 const prose=(value:string,key:string)=><NotePreview key={key} text={assistantDisplayText(value)} onResource={id=>{const destination=recordDestination({type:'resource',id});if(destination)navigate(destination);}}/>;
 while((match=fence.exec(text))){if(match.index>cursor)blocks.push(prose(text.slice(cursor,match.index),`p${cursor}`));const language=match[1].trim().toLowerCase(),body=match[2].replace(/\n$/,''),id=String(match.index),document=['markdown','md','labos','labos-editor'].includes(language)||(!language&&/^#{1,6}\s/m.test(body));blocks.push(<section key={id} className="assistant-document my-3 overflow-hidden rounded-xl border border-border"><div data-copy-controls className="flex items-center justify-between gap-2 bg-surface-raised px-3 py-2 text-xs text-text-secondary"><span>{document?'Document':language||'Code'}</span><button type="button" className="assistant-response-action" onClick={event=>void copy(body,id,document?event.currentTarget.closest('section')?.querySelector('[data-copy-content]'):null)}>{copied===id?'Copied':'Copy block'}</button></div>{document?<div data-copy-content className="p-3">{prose(body,`d${id}`)}</div>:<pre className={`assistant-code overflow-x-auto p-3 text-xs font-mono ${getReaderPreferences().wrapCode?'whitespace-pre-wrap break-words':'whitespace-pre'}`}><code>{body}</code></pre>}</section>);cursor=fence.lastIndex;}
 if(cursor<text.length)blocks.push(prose(text.slice(cursor),'tail'));
 return <div className="leading-relaxed min-w-0"><div ref={responseBody}>{blocks}</div><div className="mt-2 flex items-center gap-2 text-xs text-text-secondary"><button type="button" className="assistant-response-action" onClick={()=>void copy(text,'response',responseBody.current)}>{copied==='response'?'Copied':'Copy response'}</button><span role="status">{error}</span></div></div>;
}
