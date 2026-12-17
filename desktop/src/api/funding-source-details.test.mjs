import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import test from 'node:test';
import assert from 'node:assert/strict';

const source={id:'source-a',name:'Grant fund',source_type:'grant_body',contact_info:'grants@example.test'};
const tx=(id,date,fields={})=>({id,date,created_at:date,amount:'10.21',direction:'income',funding_source_id:source.id,...fields});
const transactions=[
  tx('old','2026-10-01'),tx('other','2026-11-22',{funding_source_id:'source-b'}),
  tx('expense','2026-11-20',{direction:'expense'}),tx('new','2026-11-18',{amount:'2.02'}),
];
const code=ts.transpileModule(readFileSync(new URL('./funding-sources.ts',import.meta.url),'utf8'),
  {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;

function load({desktop=true,sourceRead=async()=>[source],historyRead=async()=>transactions}={}){
  const exports={},requests=[],session={accountId:'account'};
  let active=session;
  vm.runInNewContext(code,{exports,window:desktop?{__TAURI_IPC__:{}}:{},require:name=>{
    if(name==='./auth')return {captureAccountSession:()=>active,isAccountSessionCurrent:s=>s===active};
    if(name==='./transactions')return {getTransactions:historyRead};
    if(name==='@tauri-apps/api/tauri')return {invoke:sourceRead};
    if(name==='./http')return {apiFetch:async path=>{requests.push(path);return{ok:true,json:async()=>({...source,transactions})};}};
    if(name==='../lib/localFinanceCreate')return {};
    throw Error(name);
  }});
  return {api:exports,requests,switchAccount:()=>{active={accountId:'next'};}};
}

test('browser and desktop detail show only income linked to the exact source ID',async()=>{
  for(const desktop of [true,false]){
    const c=load({desktop});
    const details=await c.api.getFundingSourceDetails(source.id);
    assert.deepEqual(Array.from(details.contributions,row=>row.id),['new','old']);
    assert.equal(details.total,12.23);
    assert.equal(details.source.contact_info,source.contact_info);
    assert.equal(details.local,desktop);
    assert.deepEqual(c.requests,desktop?[]:['/funding-sources/source-a']);
  }
});

test('denied local source access never reads transaction history or falls back to HTTP',async()=>{
  const c=load({sourceRead:async()=>{throw Error('Access denied');},historyRead:async()=>assert.fail('Unexpected history read')});
  await assert.rejects(c.api.getFundingSourceDetails(source.id),/Access denied/);
  assert.deepEqual(c.requests,[]);
});

test('unavailable local history stays unknown and account switches discard the old result',async()=>{
  const failed=load({historyRead:async()=>{throw Error('Read failed');}});
  const details=await failed.api.getFundingSourceDetails(source.id);
  assert.equal(details.contributions,null);
  assert.equal(details.total,null);
  let switched;
  switched=load({historyRead:async()=>{switched.switchAccount();return transactions;}});
  await assert.rejects(switched.api.getFundingSourceDetails(source.id),/Account changed/);
});
