import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import test from 'node:test';
import assert from 'node:assert/strict';
const load=(name)=>{const module={exports:{}};const require=(id)=>{if(id==='./resourceDisplay')return load('resourceDisplay');throw new Error('unexpected import '+id);};vm.runInNewContext(ts.transpileModule(readFileSync(new URL('./'+name+'.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:module.exports,require,module});return module.exports;};
const {sortResources}=load('resourceSort');
const row=(id,fields={})=>({id,name:id,kind:'file',file_type:'text',created_at:'2026-01-01T00:00:00Z',...fields});
const ids=(rows,mode)=>Array.from(sortResources(rows,mode),r=>r.id);

test('recent is the default-style newest-first order and oldest reverses it',()=>{
 const rows=[row('a',{created_at:'2026-01-01T00:00:00Z'}),row('b',{created_at:'2026-03-01T00:00:00Z'}),row('c',{created_at:'2026-02-01T00:00:00Z'})];
 assert.deepEqual(ids(rows,'recent'),['b','c','a']);
 assert.deepEqual(ids(rows,'oldest'),['a','c','b']);
});

test('name sorts are natural, case-insensitive and keep folders on top',()=>{
 const rows=[row('file10'),row('FILE2'),row('folder',{kind:'folder',name:'aaa-folder'}),row('file1')];
 assert.deepEqual(ids(rows,'name'),['folder','file1','FILE2','file10']);
 assert.deepEqual(ids(rows,'name-desc'),['folder','file10','FILE2','file1']);
});

test('type sort groups folders first then by type label then name',()=>{
 const rows=[row('zeta',{file_type:'pdf',name:'zeta'}),row('alpha',{file_type:'image',name:'alpha'}),row('dir',{kind:'folder'})];
 assert.deepEqual(ids(rows,'type'),['dir','alpha','zeta']);
});

test('largest first puts missing sizes last and does not mutate the input',()=>{
 const rows=[row('small',{size_bytes:10}),row('none'),row('big',{size_bytes:999}),row('mid',{size_bytes:50})],before=JSON.stringify(rows);
 assert.deepEqual(ids(rows,'size'),['big','mid','small','none']);
 assert.equal(JSON.stringify(rows),before);
});

test('wiring diagrams sort by their cleaned display name',()=>{
 const rows=[row('b',{name:'beta.wiring.json'}),row('a',{name:'alpha.txt'})];
 assert.deepEqual(ids(rows,'name'),['a','b']);
 const swapped=[row('a',{name:'zeta.wiring.json'}),row('b',{name:'alpha.txt'})];
 assert.deepEqual(ids(swapped,'name'),['b','a']);
});
