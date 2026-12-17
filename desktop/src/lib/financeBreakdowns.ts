import type {Transaction} from '../api/transactions';

export interface FinanceBreakdownGroup {
  key: string;
  label: string;
  total: number|null;
  rows: Transaction[];
}

export function financeBreakdowns(rows:Transaction[], sources:ReadonlyMap<string,string>, suppliers:ReadonlyMap<string,string>){
  const income=new Map<string,FinanceBreakdownGroup>();
  const expense=new Map<string,FinanceBreakdownGroup>();
  for(const row of rows){
    const funding=row.direction==='income';
    const groups=funding?income:expense;
    const vendor=row.vendor?.trim().replace(/\s+/g,' ');
    const key=funding?(row.funding_source_id||'unassigned'):
      (row.supplier_id?`supplier:${row.supplier_id}`:vendor?`vendor:${vendor.toLocaleLowerCase()}`:'unassigned');
    const label=funding?(row.funding_source_id?sources.get(row.funding_source_id)||row.funding_source_name||'Linked funding source':'No funding source'):
      (row.supplier_id?suppliers.get(row.supplier_id)||vendor||'Linked supplier':vendor||'No vendor');
    const group=groups.get(key)??{key,label,total:0,rows:[]};
    const cents=Math.round(Number(row.amount)*100);
    group.total=group.total!==null&&row.amount!=null&&Number.isSafeInteger(cents)?group.total+cents:null;
    group.rows.push(row);
    groups.set(key,group);
  }
  function finish(groups:Map<string,FinanceBreakdownGroup>){
    return Array.from(groups.values(),group=>({
      ...group,total:group.total===null?null:group.total/100,
      rows:group.rows.sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id)),
    })).sort((a,b)=>(b.total??-1)-(a.total??-1)||a.label.localeCompare(b.label));
  }
  return {income:finish(income),expense:finish(expense)};
}
