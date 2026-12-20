// Measurement harness for wire routing quality (reference, not part of the repo's tests).
// Put wiring-nudge.mjs and this file in desktop/src/lib/ and run from desktop/:
//   node --experimental-strip-types src/lib/measure.mjs
// For each scenario it routes wires with the app's router, then prints metrics before and after the lane-separation pass:
//   crossings (and how many got a full hop, a tiny hop under 5 px, or no hop)
//   stacked unrelated segments  = collinear overlaps between wires of different nets (the circled problem in the screenshot)
//   T-touches                    = a wire's corner or end lying on another wire (looks like a junction)
//   through boards               = any segment inside a board rectangle
// "Screenshot layout" rebuilds the reported case: the MPU6050's eight left pins all wired to the ESP8266 NodeMCU.
import {routeWire,orthogonalPathWithBridges} from './wiring-routing.ts';
import {PRESETS,presetBoard} from './wiring-presets.ts';
import {separateWireLanes} from './wiring-lanes.ts';
let seed=777; const rnd=()=>{seed=(seed*1664525+1013904223)%4294967296;return seed/4294967296};
const sizeOf=b=>{const n=s=>b.pins.filter(p=>p.side===s).length;const wp=Math.max(0,...b.pins.map(p=>p.name.length*6.5));return {w:Math.max(b.width,Math.max(n('top'),n('bottom'))*48+24,wp+48),h:Math.max(b.height,Math.max(n('left'),n('right'))*22+56)}};
const pinPoint=(b,p)=>{const {w,h}=sizeOf(b);const same=b.pins.filter(q=>q.side===p.side);const i=same.indexOf(p);
 if(p.side==='left'||p.side==='right')return{x:b.x+(p.side==='left'?0:w),y:b.y+42+i*22,dx:p.side==='left'?-1:1,dy:0};
 return{x:b.x+(i+0.5)*(w/same.length),y:b.y+(p.side==='top'?0:h),dx:0,dy:p.side==='top'?-1:1}};
function hops(d){const t=d.match(/[MLC]|-?\d+(?:\.\d+)?/g);let i=0,cur=null;const out=[];
 while(i<t.length){const c=t[i++];if(c==='M'||c==='L'){cur={x:+t[i++],y:+t[i++]}}else if(c==='C'){const cx1=+t[i++],cy1=+t[i++],cx2=+t[i++],cy2=+t[i++],ex=+t[i++],ey=+t[i++];const e={x:ex,y:ey};
  // arch = control-point distance from the wire; r = half the hop's extent along the wire (coverage)
  if(cur.y===e.y)out.push({x:(cur.x+e.x)/2,y:cur.y,r:Math.abs(e.x-cur.x)/2,arch:Math.abs(cy1-cur.y)});else if(cur.x===e.x)out.push({x:cur.x,y:(cur.y+e.y)/2,r:Math.abs(e.y-cur.y)/2,arch:Math.abs(cx1-cur.x)});cur=e}}return out}
const segs=r=>r.slice(1).map((b,i)=>[r[i],b]);
function netsOf(ends){const par={};const f=x=>(par[x]??=x)===x?x:(par[x]=f(par[x]));ends.forEach(([a,b])=>{par[f(a)]=f(b)});return ends.map(([a])=>f(a))}
function metrics(routes,ends,rects,nets){
  let cross=0,full=0,tiny=0,none=0,stack=0,touch=0,through=0;
  routes.forEach((r,i)=>{ if(!r||r.length<2)return;
    for(const [a,b] of segs(r))for(const q of rects){ if(a.x===b.x?(a.x>q.x&&a.x<q.x+q.width&&Math.max(Math.min(a.y,b.y),q.y)<Math.min(Math.max(a.y,b.y),q.y+q.height)):(a.y>q.y&&a.y<q.y+q.height&&Math.max(Math.min(a.x,b.x),q.x)<Math.min(Math.max(a.x,b.x),q.x+q.width)))through++}
    const H=hops(orthogonalPathWithBridges(r,routes.slice(0,i).filter(x=>x&&x.length>1)));
    for(let j=0;j<i;j++){const q=routes[j]; if(!q||q.length<2)continue; const same=nets[i]===nets[j];
      for(const [a,b] of segs(r))for(const [c,e] of segs(q)){const av=a.x===b.x,cv=c.x===e.x;
        if(av===cv){ if(same)continue; const lo=av?Math.max(Math.min(a.y,b.y),Math.min(c.y,e.y)):Math.max(Math.min(a.x,b.x),Math.min(c.x,e.x)), hi=av?Math.min(Math.max(a.y,b.y),Math.max(c.y,e.y)):Math.min(Math.max(a.x,b.x),Math.max(c.x,e.x));
          if((av?a.x===c.x:a.y===c.y)&&hi-lo>6)stack++; continue}
        const x=av?a.x:c.x,y=av?c.y:a.y;
        const inA=av?(y>Math.min(a.y,b.y)&&y<Math.max(a.y,b.y)):(x>Math.min(a.x,b.x)&&x<Math.max(a.x,b.x)),inC=cv?(y>Math.min(c.y,e.y)&&y<Math.max(c.y,e.y)):(x>Math.min(c.x,e.x)&&x<Math.max(c.x,e.x));
        const onA=av?(y>=Math.min(a.y,b.y)&&y<=Math.max(a.y,b.y)):(x>=Math.min(a.x,b.x)&&x<=Math.max(a.x,b.x)),onC=cv?(y>=Math.min(c.y,e.y)&&y<=Math.max(c.y,e.y)):(x>=Math.min(c.x,e.x)&&x<=Math.max(c.x,e.x));
        if(inA&&inC){cross++;const h=H.find(h=>(Math.abs(h.x-x)<=h.r+0.6&&Math.abs(h.y-y)<0.6)||(Math.abs(h.x-x)<0.6&&Math.abs(h.y-y)<=h.r+0.6)); if(!h)none++; else if(h.arch<5)tiny++; else full++}
        else if(onA&&onC&&!same)touch++}}});
  return {cross,full,tiny,none,stack,touch,through};
}
const fmt=m=>`crossings ${m.cross} (full hop ${m.full}, tiny ${m.tiny}, none ${m.none}) | stacked unrelated segments ${m.stack} | T-touches ${m.touch} | through boards ${m.through}`;
function run(name,layout,wiresFn){
  const boards=layout().map((b,i)=>({...b,id:'b'+i,pins:b.pins.map((p,j)=>({...p,id:`b${i}p${j}`}))}));
  const sizes=Object.fromEntries(boards.map(b=>[b.id,sizeOf(b)])); const rects=boards.map(b=>({id:b.id,x:b.x,y:b.y,width:sizes[b.id].w,height:sizes[b.id].h}));
  const pairs=wiresFn(boards); const routes=[],ends=[];
  for(const [pa,pz,a,z] of pairs){routes.push(routeWire(pinPoint(a,pa),pinPoint(z,pz),boards,sizes,routes));ends.push([pa.id,pz.id])}
  const nets=netsOf(ends); const nudged=separateWireLanes(routes,rects,{nets});
  const t0=performance.now(); separateWireLanes(routes,rects,{nets}); const ms=performance.now()-t0;
  const changed=nudged.filter((r,i)=>JSON.stringify(r)!==JSON.stringify(routes[i])).length;
  console.log(`\n${name} (${routes.length} wires, ${changed} routes moved)\n  before: ${fmt(metrics(routes,ends,rects,nets))}\n  after : ${fmt(metrics(nudged,ends,rects,nets))}   [nudge ${ms.toFixed(1)} ms]`);
}
const P=n=>presetBoard(PRESETS.find(p=>p.name.startsWith(n)));
const byName=(b,n)=>b.pins.find(p=>p.name===n);
run('Screenshot layout: MPU6050 left pins to NodeMCU',()=>[{...P('MPU6050'),x:420,y:735},{...P('ESP8266'),x:700,y:693}],bs=>{const [m,n]=bs;const L=(nm,k=0)=>n.pins.filter(p=>p.name===nm)[k];
 return [['VCC','3V3',0],['GND','GND',0],['SCL','D1'],['SDA','D2'],['XDA','SD3'],['XCL','SD2'],['AD0','D5'],['INT','RST']].map(([a,z,k])=>{const pa=byName(m,a),pz=L(z,k||0);return [pa,pz,m,n]})});
run('3 boards, 12 random wires',()=>[{...P('Arduino Nano'),x:60,y:60},{...P('MPU6050'),x:420,y:60},{...P('SSD1306'),x:420,y:300}],bs=>Array.from({length:12},()=>{const a=bs[Math.floor(rnd()*3)],z=bs[Math.floor(rnd()*3)];return [a.pins[Math.floor(rnd()*a.pins.length)],z.pins[Math.floor(rnd()*z.pins.length)],a,z]}).filter(w=>w[0]!==w[1]));
run('8 preset boards, 40 random wires',()=>PRESETS.slice(0,8).map((p,i)=>({...presetBoard(p),x:60+(i%4)*300,y:60+Math.floor(i/4)*520})),bs=>Array.from({length:40},()=>{const a=bs[Math.floor(rnd()*8)],z=bs[Math.floor(rnd()*8)];return [a.pins[Math.floor(rnd()*a.pins.length)],z.pins[Math.floor(rnd()*z.pins.length)],a,z]}).filter(w=>w[0]!==w[1]));
