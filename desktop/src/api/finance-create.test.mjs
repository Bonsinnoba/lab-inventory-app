import {readFileSync} from 'node:fs';import {randomUUID} from 'node:crypto';import vm from 'node:vm';import ts from 'typescript';import test from 'node:test';import assert from 'node:assert/strict';
const compile=path=>ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function load(name){const helper={},api={},calls=[];let failure=false;vm.runInNewContext(compile('../lib/localFinanceCreate.ts'),{exports:helper,crypto:{randomUUID}});vm.runInNewContext(compile(`./${name}.ts`),{exports:api,window:{__TAURI_IPC__:true},require:path=>{
 if(path==='../lib/localFinanceCreate')return helper;
 if(path==='./http')return{apiFetch:()=>{throw Error('Desktop must not switch to HTTP');}};
 if(path==='./auth'||path==='./transactions')return {};
 if(path==='@tauri-apps/api/tauri')return{invoke:async(command,args)=>{calls.push([command,args]);if(failure)throw Error('local write failed');return Object.values(args)[0];}};
 throw Error(path);
}});return{api,calls,fail:()=>{failure=true;}};}
test('income funding source and transaction receive IDs before native outbox writes, with no HTTP fallback',async()=>{
 const source=load('funding-sources'),transactions=load('transactions');
 const funding=await source.api.createFundingSource({name:'Fixture donor',source_type:'donor'});
 assert.match(funding.id,/^[a-f0-9-]{36}$/);assert.ok(funding.created_at);
 const saved=await transactions.api.createTransaction({direction:'income',type:'donation',amount:400,date:'2026-11-23',funding_source_id:funding.id,budget_period_id:''});
 assert.match(saved.id,/^[a-f0-9-]{36}$/);assert.equal(saved.funding_source_id,funding.id);assert.equal(saved.budget_period_id,null);
 assert.equal(source.calls[0][0],'create_local_funding_source');assert.equal(transactions.calls[0][0],'create_local_transaction');
 transactions.fail();await assert.rejects(transactions.api.createTransaction({amount:1}),/local write failed/);
});
test('budget creates also have native IDs and an explicitly supplied identity is preserved',async()=>{
 const budget=load('budget-periods');const id=randomUUID();const saved=await budget.api.createBudgetPeriod({id,label:'Fixture budget'});assert.equal(saved.id,id);assert.ok(saved.created_at);assert.equal(budget.calls[0][0],'create_local_budget_period');
});
