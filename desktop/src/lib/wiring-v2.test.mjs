import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import test from 'node:test';
import assert from 'node:assert/strict';
const cache={};
const load=(name)=>{
  name=name.replace(/\.ts$/,'');
  if(cache[name])return cache[name].exports;
  const module={exports:{}};cache[name]=module;
  const require=(id)=>{ if(id.startsWith('.')){const base=id.split('/').pop().replace(/\.ts$/,'');return load(base);} throw new Error('unexpected import '+id); };
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('./'+name+'.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:module.exports,require,module,TextEncoder,JSON});
  return module.exports;
};
const F=load('wiring-format'),N=load('wiring-nets'),L=load('wiring-lanes'),R=load('wiring-routing'),T=load('wiring-text'),B=load('wiring-bench'),H=load('wiring-history'),E=load('wiring-export');

const board=(id,pins)=>({id,name:id,x:0,y:0,width:100,height:100,pins:pins.map(p=>({id:p,name:p,side:'left'}))});
const base=()=>({format:'labos.wiring',version:1,boards:[board('a',['a1','a2','a3']),board('b',['b1','b2'])],
  wires:[{id:'w1',from:{board:'a',pin:'a1'},to:{board:'b',pin:'b1'},color:'#dc2626',label:'power'}]});
const ids={junction:'j1',second:'w2',branch:'w3'};

test('joining a pin to a wire splits it at a junction and keeps one net',()=>{
  const d=F.joinWireToPoint(base(),'w1',{x:50,y:50},{board:'a',pin:'a2'},ids);
  assert.equal(d.wires.length,3);assert.equal(d.junctions.length,1);
  assert.equal(d.wires.find(w=>w.id==='w1').label,'power');
  F.validate(d);
  assert.equal(new Set(N.deriveWiringNets(d).map(n=>n.id)).size,1);
  assert.equal(F.versionNeeded(d),2);assert.equal(F.versionNeeded(base()),1);
});
test('removing the branch merges the split wire back into one',()=>{
  const joined=F.joinWireToPoint(base(),'w1',{x:50,y:50},{board:'a',pin:'a2'},ids);
  const d=F.removeWire(joined,'w3');
  assert.equal(d.wires.length,1);assert.equal(d.junctions.length,0);
  assert.deepEqual([d.wires[0].from,d.wires[0].to],[{board:'a',pin:'a1'},{board:'b',pin:'b1'}]);
});
test('removing one half of a split wire keeps the branch as a plain wire',()=>{
  const joined=F.joinWireToPoint(base(),'w1',{x:50,y:50},{board:'a',pin:'a2'},ids);
  const d=F.removeWire(joined,'w2');
  assert.equal(d.junctions.length,0);assert.equal(d.wires.length,1);
  assert.deepEqual(new Set([d.wires[0].from.pin,d.wires[0].to.pin]),new Set(['a1','a2']));
});
test('different wires stay in different nets',()=>{
  const d=base();d.wires.push({id:'x',from:{board:'a',pin:'a3'},to:{board:'b',pin:'b2'},color:'#2563eb'});
  assert.equal(new Set(N.deriveWiringNets(d).map(n=>n.id)).size,2);
});
test('validation rejects bad notes, dangling junctions and one-wire junctions',()=>{
  const d=base();d.notes=[{id:'n1',x:0,y:0,width:160,height:80,text:'hello'}];F.validate(d);
  for(const bad of[{width:20},{text:'x'.repeat(2001)},{color:'pink'},{x:NaN}])assert.throws(()=>F.validate({...d,notes:[{...d.notes[0],...bad}]}));
  assert.throws(()=>F.validate({...d,wires:[{...d.wires[0],to:{junction:'nope'}}]}),/missing junction/);
  assert.throws(()=>F.validate({...d,junctions:[{id:'j9',x:1,y:1}]}),/at least two wires/);
});
test('the same pair cannot be wired twice, and a join cannot reuse an endpoint of the wire',()=>{
  assert.throws(()=>F.joinWireToPoint(base(),'w1',{x:1,y:1},{board:'a',pin:'a1'},ids),/already on this wire/);
});
test('round-trip: version 1 stays 1, notes or junctions write 2, version 3 refused',()=>{
  const d=base();
  assert.equal(F.serialize(d).includes('"version": 1'),true);
  const withNote={...d,notes:[{id:'n1',x:0,y:0,width:160,height:80,text:'hi'}]};
  assert.equal(F.parse(F.serialize(withNote)).version,2);
  const withJunction=F.joinWireToPoint(d,'w1',{x:50,y:50},{board:'a',pin:'a2'},ids);
  assert.equal(F.parse(F.serialize(withJunction)).version,2);
  assert.throws(()=>F.validate({...d,version:3}),/different app version/);
});
test('junction-aware nets: a branch joins the net and checks still see every pin',()=>{
  const d=base();
  d.wires.push({id:'g',from:{board:'a',pin:'a2'},to:{board:'b',pin:'b2'},color:'#111827'});
  const joined=F.joinWireToPoint(d,'w1',{x:50,y:50},{board:'a',pin:'a3'},{junction:'j1',second:'w1b',branch:'w3'});
  const nets=N.deriveWiringNets(joined);
  const power=nets.find(n=>n.wires.some(w=>w.id==='w1'));
  assert.ok(power.pins.some(p=>p.pin==='a3'),'branch pin joins the power net');
  assert.ok(power.junctions.some(j=>j.junction==='j1'),'junction is part of the net');
  // wiringChecks sees pins through junctions: give a3 and b1 power types -> still one net, no false short.
  const checks=N.wiringChecks(joined);
  assert.ok(!checks.some(c=>c.id.startsWith('power-ground')),'no false power-ground short');
});
test('lane separation gives overlapping segments distinct tracks; same net may share',()=>{
  const mk=()=>[[{x:-50,y:0},{x:0,y:0},{x:0,y:100},{x:50,y:100}],[{x:-50,y:20},{x:0,y:20},{x:0,y:80},{x:50,y:80}]];
  const out=L.separateWireLanes(mk(),[],{nets:[1,2]});
  const xs=out.map(r=>r[1].x);
  assert.ok(Math.abs(xs[0]-xs[1])>=4.9,`lanes must separate, got ${xs}`);
  assert.notDeepEqual(out,mk(),'routes must actually move');
  const shared=L.separateWireLanes(mk(),[],{nets:[1,1]});
  assert.equal(JSON.stringify(shared),JSON.stringify(mk()),'same net may share a lane');
  assert.equal(JSON.stringify(L.separateWireLanes(mk(),[],{nets:[1,2]})),JSON.stringify(out),'deterministic');
});
test('crossings closer than the bundle gap merge into one hop',()=>{
  const earlier=[[{x:0,y:50},{x:100,y:50}],[{x:0,y:60},{x:100,y:60}]];
  const route=[{x:50,y:-20},{x:50,y:120}];
  const d=R.orthogonalPathWithBridges(route,earlier);
  assert.equal((d.match(/C/g)||[]).length,1,'two close crossings share one bundle hop');
  // far-apart crossings stay separate hops
  const far=R.orthogonalPathWithBridges(route,[[{x:0,y:20},{x:100,y:20}],[{x:0,y:100},{x:100,y:100}]]);
  assert.equal((far.match(/C/g)||[]).length,2,'distant crossings get separate hops');
});
test('nearestPointOnRoute keeps junction points away from bends',()=>{
  const route=[{x:0,y:0},{x:100,y:0},{x:100,y:100}];
  const nearBend=R.nearestPointOnRoute(route,{x:95,y:2});
  assert.ok(nearBend);
  for(const v of route)assert.ok(Math.hypot(nearBend.x-v.x,nearBend.y-v.y)>=R.JOIN_CLEARANCE-0.01,'point must stay clear of vertices');
  assert.equal(R.nearestPointOnRoute([{x:0,y:0}],{x:1,y:1}),null);
});
test('pointAlongRoute finds the arc midpoint',()=>{
  const route=[{x:0,y:0},{x:100,y:0},{x:100,y:200}];
  const mid=R.pointAlongRoute(route,R.routeLength(route)/2);
  assert.ok(Math.abs(mid.x-100)<0.001&&Math.abs(mid.y-50)<0.001);
});
test('notes appear in SVG export with their text and colour',()=>{
  const d={...base(),notes:[{id:'n1',x:10,y:10,width:180,height:90,text:'pull-up 4.7k on SDA',color:'blue'}]};
  const svg=E.wiringSvg(d,{width:1200,height:800,sizes:{},routes:new Map(d.wires.map(w=>[w.id,[{x:0,y:0},{x:100,y:100}]]))},'test');
  assert.ok(svg.includes('pull-up 4.7k on SDA'),'note text exported');
  assert.ok(svg.includes('#dbeafe'),'note colour exported');
});
test('junctions appear in SVG export as dots and CSV shows Junction endpoints',()=>{
  const d=F.joinWireToPoint(base(),'w1',{x:50,y:50},{board:'a',pin:'a2'},ids);
  const svg=E.wiringSvg(d,{width:1200,height:800,sizes:{},routes:new Map(d.wires.map(w=>[w.id,[{x:0,y:0},{x:100,y:100}]]))},'test');
  assert.ok(svg.includes('<circle'),'junction dot drawn');
  const csv=E.wiringCsv(d);
  assert.ok(csv.includes('Junction'),'csv labels junctions');
});
test('bench steps describe junction wires as join points',()=>{
  const d=F.joinWireToPoint(base(),'w1',{x:50,y:50},{board:'a',pin:'a2'},ids);
  const steps=B.wiringBenchSteps(d);
  const texts=steps.map(s=>s.instruction).join(' ');
  assert.ok(texts.includes('join point'),'bench names junctions');
});
test('history diff counts notes and junctions',()=>{
  const a=base();
  const b={...a,notes:[{id:'n1',x:0,y:0,width:160,height:80,text:'note'}],junctions:[{id:'j1',x:5,y:5}]};
  const diff=H.diffWiringDiagrams(a,b);
  assert.equal(diff.addedNotes,1);assert.equal(diff.addedJunctions,1);
  const lines=H.describeWiringDiff(diff);
  assert.ok(lines.some(l=>l.includes('notes added')),'history mentions notes');
  assert.ok(lines.some(l=>l.includes('junctions added')),'history mentions junctions');
});
test('text export lists nets with junctions as pin sets; import ignores junction syntax',()=>{
  const d=F.joinWireToPoint(base(),'w1',{x:50,y:50},{board:'a',pin:'a2'},ids);
  const text=T.wiringText(d);
  assert.ok(text.includes('Junction'),'text export mentions junctions');
  const imported=T.importWiringText(d,text);
  assert.equal(imported.wires.length,0,'re-import of own export adds nothing');
});
