import {readFileSync} from 'node:fs';import {randomUUID} from 'node:crypto';import vm from 'node:vm';import ts from 'typescript';import test from 'node:test';import assert from 'node:assert/strict';
const transpile=path=>ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const exports={},skuModule={};
vm.runInNewContext(transpile('./item-sku.ts'),{exports:skuModule,crypto:{randomUUID}});
vm.runInNewContext(transpile('./purchase-plan.ts'),{exports,crypto:{randomUUID},require:()=>skuModule});
const id='20000000-0000-4000-8000-000000000001',old={id,name:'old',type:'tool',current_quantity:'10',initial_quantity:'10',status:'available',sync_version:4};
const line=(extra={})=>({reference:'invoice-1',purchase_date:'2026-11-06',supplier:null,invoice_number:null,project_id:null,currency:'USD',item_id:null,item_name:'new',sku:null,type:'tool',category:null,unit:null,quantity:2,unit_cost:5,tax:1,storage_location:null,notes:null,...extra});
test('purchase plans assign missing SKUs only to newly created items',()=>{
 const plan=exports.preparePurchasePlan([line(),line(),line({item_name:'Cable',sku:'CABLE-1'}),line({item_id:id,item_name:'old'})],[old],'account');
 const [created,provided,existing]=plan.payload.rows;
 assert.match(created.record.sku,/^LAB-NEW-T-[A-F0-9]{6}$/);
 assert.equal(plan.payload.lines[1].item_id,created.record.id);
 assert.equal(provided.record.sku,'CABLE-1');
 assert.equal(existing.record.sku,null);
});
test('purchase plans aggregate stock, share new-item identity and preserve batch/expense/movement IDs',()=>{const p=exports.preparePurchasePlan([line(),line(),line({item_id:id,item_name:'old'})],[old],'account');assert.equal(p.payload.rows.length,2);assert.equal(p.payload.rows[0].record.current_quantity,4);assert.equal(p.payload.rows[1].record.current_quantity,12);assert.equal(p.payload.rows[1].record.initial_quantity,'10');assert.equal(p.payload.item_bases[1].version,4);assert.equal(p.payload.lines[0].item_id,p.payload.lines[1].item_id);assert.equal(p.payload.batches.length,1);assert.equal(new Set(p.payload.lines.map(l=>l.movement_id)).size,3);assert.equal(p.payload.lines[0].line_total,11);assert.equal(JSON.parse(p.base)[0].current_quantity,'10');});
test('purchase plans reject stale versions, ambiguous new identity, inconsistent batches and unsupported precision',()=>{assert.throws(()=>exports.preparePurchasePlan([line({item_id:id})],[{...old,sync_version:undefined}],'a'),/version/);assert.throws(()=>exports.preparePurchasePlan([line({sku:'s'}),line({sku:'s',type:'equipment'})],[],'a'),/agree/);assert.throws(()=>exports.preparePurchasePlan([line(),line({supplier:'different'})],[],'a'),/metadata/);assert.throws(()=>exports.preparePurchasePlan([line({quantity:0.0001})],[],'a'),/three/);assert.throws(()=>exports.preparePurchasePlan([line({unit_cost:1.001})],[],'a'),/two/);});
