import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import test from 'node:test';
import assert from 'node:assert/strict';

const api={};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL('./financeBreakdowns.ts',import.meta.url),'utf8'),
  {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:api});
const tx=(id,fields)=>({id,amount:0.1,date:'2026-11-25',direction:'expense',...fields});

test('stable source and supplier IDs group their transactions; one-off names stay separate',()=>{
  const rows=[
    tx('expense-a',{supplier_id:'s1',vendor:'Old label'}),
    tx('expense-b',{supplier_id:'s1',vendor:'New label',amount:0.2}),
    tx('one-off-a',{vendor:' New label '}),
    tx('one-off-b',{vendor:'NEW  LABEL'}),
    tx('income-a',{direction:'income',funding_source_id:'f1'}),
    tx('income-b',{direction:'income',funding_source_id:'f2'}),
    tx('income-c',{direction:'income'}),
  ];
  const {income,expense}=api.financeBreakdowns(rows,new Map([['f1','Grant'],['f2','Grant']]),new Map([['s1','New label']]));
  const linked=expense.find(group=>group.key==='supplier:s1');
  const oneOff=expense.find(group=>group.key==='vendor:new label');
  assert.equal(linked.total,0.3);
  assert.deepEqual(Array.from(linked.rows,row=>row.id),['expense-a','expense-b']);
  assert.equal(oneOff.total,0.2);
  assert.equal(income.filter(group=>group.label==='Grant').length,2);
  assert.equal(income.find(group=>group.key==='unassigned').label,'No funding source');
});

test('invalid amounts keep the group total unknown while retaining its transaction link',()=>{
  const {expense}=api.financeBreakdowns([tx('unavailable',{amount:null})],new Map(),new Map());
  assert.equal(expense[0].label,'No vendor');
  assert.equal(expense[0].total,null);
  assert.equal(expense[0].rows[0].id,'unavailable');
});
