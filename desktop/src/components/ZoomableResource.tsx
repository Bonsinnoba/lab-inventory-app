import {useEffect,useLayoutEffect,useRef,useState,ReactNode,WheelEvent,CSSProperties} from 'react';

export type PageFit = 'actual' | 'width' | 'height' | 'page';

/** Scale layout dimensions as well as pixels, so every edge remains reachable. */
export default function ZoomableResource({children,zoom,onWheel,center=true,intrinsic=false,pageFit}:{children:ReactNode;zoom:number;onWheel:(e:WheelEvent<HTMLDivElement>)=>void;center?:boolean;intrinsic?:boolean;pageFit?:PageFit}){
 const viewport=useRef<HTMLDivElement>(null),content=useRef<HTMLDivElement>(null);
 const [bounds,setBounds]=useState({width:0,height:0}),[size,setSize]=useState({width:0,height:0});
 const drag=useRef<{x:number;y:number;left:number;top:number}|null>(null);
 useEffect(()=>{const view=viewport.current,node=content.current;if(!view||!node)return;
  let frame=0;const measure=()=>{frame=0;const width=view.clientWidth,height=view.clientHeight,contentWidth=node.offsetWidth,contentHeight=node.offsetHeight;setBounds(old=>old.width===width&&old.height===height?old:{width,height});setSize(old=>old.width===contentWidth&&old.height===contentHeight?old:{width:contentWidth,height:contentHeight});};const observer=new ResizeObserver(()=>{if(!frame)frame=requestAnimationFrame(measure);});measure();observer.observe(view);observer.observe(node);return()=>{observer.disconnect();cancelAnimationFrame(frame);};
 },[]);
 const widthScale=Math.max(1,bounds.width-24)/Math.max(1,size.width);
 const heightScale=Math.max(1,bounds.height-24)/Math.max(1,size.height);
 const fitted=bounds.width&&bounds.height&&size.width&&size.height;
 const baseScale=!fitted||!pageFit||pageFit==='actual'?1:
   pageFit==='width'?widthScale:pageFit==='height'?heightScale:Math.min(widthScale,heightScale);
 const scale=zoom*baseScale;
 const width=Math.max(bounds.width,size.width*scale+24);
 const height=Math.max(bounds.height,size.height*scale+24);
 const canDrag=zoom>1;
 const previous=useRef({scale,pageFit});
 useLayoutEffect(()=>{
  const view=viewport.current;
  const before=previous.current;
  previous.current={scale,pageFit};
  if(!view)return;
  if(before.pageFit!==pageFit){view.scrollLeft=0;view.scrollTop=0;return;}
  const ratio=scale/before.scale;
  view.scrollLeft=(view.scrollLeft+view.clientWidth/2)*ratio-view.clientWidth/2;
  view.scrollTop=(view.scrollTop+view.clientHeight/2)*ratio-view.clientHeight/2;
 },[scale,pageFit]);
 return <div ref={viewport} className="h-full w-full overflow-auto" onWheel={onWheel}
  onPointerDown={e=>{if(!canDrag||e.button!==0||(e.target as HTMLElement).closest('a,button,input,textarea,select,video,audio'))return;const v=viewport.current!;drag.current={x:e.clientX,y:e.clientY,left:v.scrollLeft,top:v.scrollTop};e.currentTarget.setPointerCapture(e.pointerId);e.preventDefault();}}
  onPointerMove={e=>{if(!drag.current)return;const v=viewport.current!,d=drag.current;v.scrollLeft=d.left+d.x-e.clientX;v.scrollTop=d.top+d.y-e.clientY;}}
  onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}} style={{scrollbarGutter:'stable both-edges',cursor:canDrag?'grab':undefined,touchAction:canDrag?'none':undefined}}>
  <div style={{position:'relative',width,height,overflow:pageFit?'clip':undefined}}><div ref={content} style={{position:'absolute',left:Math.max(12,(width-size.width*scale)/2),top:center?Math.max(12,(height-size.height*scale)/2):12,width:intrinsic?'max-content':Math.max(1,bounds.width-24),'--resource-viewport-height':`${Math.max(1,bounds.height-24)}px`,transform:`scale(${scale})`,transformOrigin:'top left'} as CSSProperties}>{children}</div></div>
 </div>;
}
