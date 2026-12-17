import {useEffect,useRef,useState} from 'react';

/** Advance only near the viewport; retain a keyboard-accessible fallback. */
export default function IncrementalLoader({shown,total,onMore,label}:{shown:number;total:number;onMore:()=>void;label:string}){
 const marker=useRef<HTMLDivElement>(null),busy=useRef(false),timer=useRef<ReturnType<typeof setTimeout>>();
 const [loading,setLoading]=useState(false);const more=useRef(onMore);more.current=onMore;
 const load=()=>{if(busy.current||shown>=total)return;busy.current=true;setLoading(true);timer.current=setTimeout(()=>{more.current();busy.current=false;setLoading(false);},100);};
 useEffect(()=>{setLoading(false);const element=marker.current;if(!element||shown>=total||typeof IntersectionObserver==='undefined')return;let parent=element.parentElement;while(parent&&!/(auto|scroll)/.test(getComputedStyle(parent).overflowY))parent=parent.parentElement;const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting))load();},{root:parent,rootMargin:'200px'});observer.observe(element);return()=>{observer.disconnect();if(timer.current)clearTimeout(timer.current);busy.current=false;};},[shown,total]);
 return <div ref={marker} className="incremental-loader" aria-busy={loading}><span role="status">{loading?`Loading more ${label}…`:`Showing ${Math.min(shown,total)} of ${total} ${label}`}</span>{shown<total&&<button type="button" disabled={loading} onClick={load}>Load more</button>}</div>;
}
