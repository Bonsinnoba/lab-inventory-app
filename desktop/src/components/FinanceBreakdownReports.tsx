import {useEffect,useMemo,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {Link} from 'react-router-dom';
import {captureAccountSession,getCurrentPermissions,getStoredUser,isAccountSessionCurrent} from '../api/auth';
import {getTransactions} from '../api/transactions';
import {getFundingSources} from '../api/funding-sources';
import {getSuppliers} from '../api/operations';
import {financeBreakdowns,type FinanceBreakdownGroup} from '../lib/financeBreakdowns';
import {formatCedis} from '../lib/currency';
import {recordDestination} from '../lib/recordLinks';
import {isTauriRuntime} from '../lib/runtime';
import Pagination,{usePagination} from './Pagination';
import RecordDetailsDialog from './RecordDetailsDialog';
import type { FinanceExportSection } from '../api/reports-visual-export';

const dateField='mt-1 block w-full min-w-0 rounded-sm border border-border bg-bg px-2.5 py-1.5 text-sm';
const money=(value:number|null)=>value===null?'—':formatCedis(value);

function Breakdown({title,groups,onOpen}:{title:string;groups:FinanceBreakdownGroup[];onOpen:(key:string)=>void}){
  const page=usePagination(groups);
  return <section className="min-w-0 rounded-md border border-border bg-surface p-3">
    <h3 className="font-medium">{title}</h3>
    {!groups.length?<p className="mt-2 text-xs text-text-secondary">No transactions in this date range.</p>:
     <ul className="mt-1 divide-y divide-border">{page.pagedItems.map(group=><li key={group.key}>
      <button type="button" onClick={()=>onOpen(group.key)} className="flex w-full items-center justify-between gap-3 py-2 text-left text-sm hover:text-accent">
        <span className="min-w-0 break-words">{group.label}<span className="ml-2 text-xs text-text-secondary">{group.rows.length}</span></span>
        <span className="shrink-0 font-mono text-xs">{money(group.total)}</span>
      </button>
     </li>)}</ul>}
    {groups.length>6&&<Pagination {...page} total={groups.length} onPageChange={page.setPage} onPageSizeChange={page.changePageSize}/>}
  </section>;
}

function BreakdownTransactions({kind,group,onClose}:{kind:string;group:FinanceBreakdownGroup;onClose:()=>void}){
  const page=usePagination(group.rows);
  return <RecordDetailsDialog title={group.label} kind={kind} onClose={onClose}>
    <p className="mb-2 text-sm"><span className="font-mono">{money(group.total)}</span> <span className="text-text-secondary">across {group.rows.length} {group.rows.length===1?'transaction':'transactions'}</span></p>
    <ul className="divide-y divide-border">{page.pagedItems.map(row=>{
      const path=recordDestination({type:'transaction',id:row.id});
      return <li key={row.id} className="flex flex-wrap justify-between gap-x-3 gap-y-1 py-2 text-sm">
        {path?<Link to={path} onClick={onClose} className="capitalize text-accent hover:underline">{row.type.replaceAll('_',' ')} · {row.date.slice(0,10)}</Link>:
         <span>{row.date.slice(0,10)}</span>}
        <span className="font-mono text-xs">{formatCedis(row.amount)}</span>
      </li>;
    })}</ul>
    {group.rows.length>6&&<Pagination {...page} total={group.rows.length} onPageChange={page.setPage} onPageSizeChange={page.changePageSize}/>}
  </RecordDetailsDialog>;
}

export default function FinanceBreakdownReports({onExportData}:{onExportData?:(sections:FinanceExportSection[])=>void}){
  const accountId=getStoredUser()?.id;
  const access=useQuery({queryKey:['current-permissions'],queryFn:getCurrentPermissions});
  const canView=!!accountId&&!access.error&&access.data?.includes('finance.view')===true;
  const canViewIncome=canView&&access.data?.includes('finance.view_sensitive')===true;
  const canViewSuppliers=canView&&access.data?.includes('inventory.view')===true;
  const [from,setFrom]=useState('');
  const [to,setTo]=useState('');
  const invalid=Boolean(from&&to&&from>to);
  const [selected,setSelected]=useState<{key:string;kind:'income'|'expense'}|null>(null);
  const transactions=useQuery({
    queryKey:['transactions','report-breakdown',accountId,canViewIncome,from,to],enabled:canView&&!invalid,retry:false,gcTime:0,
    queryFn:async()=>{
      const session=captureAccountSession();
      if(!session)throw new Error('Sign in to view transaction reports.');
      const rows=await getTransactions({from,to,direction:canViewIncome?undefined:'expense'});
      if(!isAccountSessionCurrent(session))throw new Error('Account changed while loading transaction reports.');
      return rows;
    },
  });
  const sources=useQuery({queryKey:['fundingSources','report-labels',accountId],queryFn:getFundingSources,enabled:canViewIncome,retry:false,gcTime:0});
  const suppliers=useQuery({queryKey:['operations-suppliers'],queryFn:getSuppliers,enabled:canViewSuppliers,retry:false});
  const groups=useMemo(()=>financeBreakdowns(
    (transactions.data??[]).filter(row=>canViewIncome||row.direction==='expense'),
    new Map((canViewIncome&&!sources.isError?sources.data??[]:[]).map(record=>[record.id,record.name])),
    new Map((canViewSuppliers&&!suppliers.isError?suppliers.data??[]:[]).map(record=>[record.id,record.name])),
  ),[transactions.data,canViewIncome,canViewSuppliers,sources.data,sources.isError,suppliers.data,suppliers.isError]);
  useEffect(()=>{
    if(!onExportData)return;
    if(!canView||invalid||transactions.isPending||transactions.isError){onExportData([]);return;}
    const sections:FinanceExportSection[]=[];
    if(canViewIncome)sections.push({title:'Income by source',from,to,groups:groups.income.map(item=>({label:item.label,count:item.rows.length,total:item.total}))});
    sections.push({title:'Spending by vendor',from,to,groups:groups.expense.map(item=>({label:item.label,count:item.rows.length,total:item.total}))});
    onExportData(sections);
  },[onExportData,canView,canViewIncome,invalid,from,to,transactions.isPending,transactions.isError,groups]);
  if(!canView)return null;
  const group=selected&&groups[selected.kind].find(entry=>entry.key===selected.key);
  return <section aria-label="Transaction breakdowns" className="space-y-3">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h2 className="font-semibold">Transaction breakdowns</h2>
        {isTauriRuntime()&&<p className="text-xs text-text-secondary">Uses this PC’s ledger, which may include pending changes.</p>}</div>
      <div className="flex flex-wrap gap-2">
        <label className="min-w-0 text-xs text-text-secondary">From<input type="date" value={from} onChange={e=>{setSelected(null);setFrom(e.target.value);}} className={dateField}/></label>
        <label className="min-w-0 text-xs text-text-secondary">To<input type="date" value={to} onChange={e=>{setSelected(null);setTo(e.target.value);}} className={dateField}/></label>
        {(from||to)&&<button type="button" className="ui-button ui-button-sm self-end" onClick={()=>{setSelected(null);setFrom('');setTo('');}}>Clear dates</button>}
      </div>
    </div>
    {invalid?<p role="alert" className="text-xs text-status-danger">The end date must be on or after the start date.</p>:
     transactions.isPending?<p role="status" className="text-xs text-text-secondary">Loading transaction breakdowns…</p>:
     transactions.isError?<p role="alert" className="text-xs text-text-secondary">The transaction breakdowns are unavailable. <button type="button" onClick={()=>void transactions.refetch()} className="text-accent underline">Retry</button></p>:
     <div className="grid gap-3 lg:grid-cols-2">
       {canViewIncome&&<Breakdown key={`income:${from}:${to}`} title="Income by source" groups={groups.income} onOpen={key=>setSelected({key,kind:'income'})}/>}
       <Breakdown key={`expense:${from}:${to}`} title="Spending by vendor" groups={groups.expense} onOpen={key=>setSelected({key,kind:'expense'})}/>
     </div>}
    {group&&selected&&!invalid&&!transactions.isError&&<BreakdownTransactions key={`${selected.kind}:${group.key}`} group={group}
      kind={selected.kind==='income'?'Income by source':'Spending by vendor'} onClose={()=>setSelected(null)}/>}
  </section>;
}
