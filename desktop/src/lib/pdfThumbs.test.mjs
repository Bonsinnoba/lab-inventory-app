import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import test from 'node:test';
import assert from 'node:assert/strict';
const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(new URL('./pdfThumbs.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports});
const {pdfThumbKey,createLimiter,ThumbnailCache}=exports;
const tick=()=>new Promise(resolve=>setTimeout(resolve,5));

test('thumbnail keys change with the resource revision',()=>{
 assert.equal(pdfThumbKey('r1','2026-01-01'),'r1:2026-01-01');
 assert.equal(pdfThumbKey('r1'),'r1:');
 assert.notEqual(pdfThumbKey('r1','a'),pdfThumbKey('r1','b'));
});

test('the limiter never runs more than the configured number of tasks at once',async()=>{
 const limit=createLimiter(2);let active=0,peak=0,done=0;
 const task=()=>{active++;peak=Math.max(peak,active);return tick().then(()=>{active--;done++;});};
 await Promise.all(Array.from({length:7},()=>limit(task)));
 assert.equal(peak,2);assert.equal(done,7);
});

test('the limiter propagates failures and keeps processing the queue',async()=>{
 const limit=createLimiter(1);let ran=0;
 await assert.rejects(limit(()=>{ran++;return Promise.reject(new Error('bad pdf'));}),/bad pdf/);
 await limit(()=>{ran++;return Promise.resolve('ok');});
 assert.equal(ran,2);
});

test('the cache evicts the oldest entry beyond its bound',()=>{
 const cache=new ThumbnailCache(3);
 cache.set('a','1');cache.set('b','2');cache.set('c','3');cache.set('d','4');
 assert.equal(cache.get('a'),undefined);assert.equal(cache.get('d'),'4');assert.equal(cache.size,3);
 cache.set('b','22');assert.equal(cache.get('b'),'22');assert.equal(cache.size,3);
});
