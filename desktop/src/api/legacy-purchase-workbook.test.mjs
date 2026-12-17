import {readFileSync} from 'node:fs';import vm from 'node:vm';import ts from 'typescript';import test from 'node:test';import assert from 'node:assert/strict';import {buildXlsx,parseXlsx} from '../../../backend/src/lib/xlsx.js';
import * as workbookChoices from '../../../backend/src/lib/workbook-choices.js';
const exports={},router={get(){},post(){}},multer=Object.assign(()=>({single:()=>()=>{}}),{memoryStorage:()=>({})});
const code=ts.transpileModule(readFileSync(new URL('../../../backend/src/routes/excel-purchases.js',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
vm.runInNewContext(code+'\nexports.validate=validate;exports.workbook=workbook;', {exports,Buffer,console,require:path=>{
 if(path==='express')return{Router:()=>router};if(path==='multer')return{default:multer};if(path==='../db.js')return{pool:{query:async()=>({rows:[]})}};
 if(path==='../lib/xlsx.js')return{buildXlsx,parseXlsx};if(path==='../lib/workbook-choices.js')return workbookChoices;return{hasPermission:()=>()=>{}};
}});
const headers=['Purchase Reference','Purchase Date','Supplier','Invoice Number','Project','Currency','LabOS ID','Item Name','SKU','Type','Category','Unit','Quantity','Unit Cost','Tax','Location','Notes'];
const row=extra=>headers.map(h=>({...{'Purchase Date':'2026-11-22','Item Name':'Fixture stock',Type:'component',Quantity:2,'Unit Cost':1},...extra}[h]??''));
test('server purchase preview accepts general stock without external reference, invoice or project',async()=>{
 const result=await exports.validate([row({Project:'no project'}),row({})]);assert.equal(result.errors.length,0);assert.equal(result.valid[0].project_id,null);assert.equal(result.valid[0].reference,result.valid[1].reference);
 const denied=await exports.validate([row({Project:'missing'})]);assert.equal(denied.errors.length,1);
});
test('server template guide and headers describe the actual optional purchase workflow',()=>{
 const sheets=parseXlsx(exports.workbook()).sheets,guide=sheets.find(s=>s.name==='Instructions').rows;
 assert.deepEqual(sheets.find(s=>s.name==='Purchases').rows[0],headers);
 assert.match(guide.find(r=>r[0]==='Dropdowns')[1],/Select a cell/);
 assert.match(guide.find(r=>r[0]==='Project')[1],/Leave blank/);assert.match(guide.find(r=>r[0]==='Purchase Reference')[1],/Optional/);assert.match(guide.find(r=>r[0]==='Invoice Number')[1],/Optional/);
});
test('server purchase preview rejects inconsistent explicit batches and unsupported precision',async()=>{
 const mismatch=await exports.validate([row({'Purchase Reference':'p'}),row({'Purchase Reference':'p',Supplier:'different'})]);assert.equal(mismatch.errors.length,1);
 const precision=await exports.validate([row({'Unit Cost':0.123})]);assert.match(precision.errors[0].errors.join(' '),/two decimal/);
});
