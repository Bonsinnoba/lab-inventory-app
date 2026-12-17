import {useQuery} from '@tanstack/react-query';
import {Link} from 'react-router-dom';
import {getFundingSourceDetails} from '../api/funding-sources';
import {getStoredUser} from '../api/auth';
import {formatCedis} from '../lib/currency';
import {recordDestination} from '../lib/recordLinks';
import Pagination, {usePagination} from './Pagination';
import RecordDetailsDialog from './RecordDetailsDialog';

export default function FundingSourceDetails({id,onClose}:{id:string;onClose:()=>void}) {
  const detail = useQuery({
    queryKey:['fundingSources','details',getStoredUser()?.id,id], queryFn:()=>getFundingSourceDetails(id),
    gcTime:0, refetchOnMount:'always', retry:false,
  });
  const data = detail.data;
  const contributions = data?.contributions ?? [];
  const pagination = usePagination(contributions);
  return <RecordDetailsDialog title={!detail.isError ? data?.source.name || 'Funding source' : 'Funding source'} kind="Financials" onClose={onClose}>
    {detail.isPending ? <p role="status" className="text-sm text-text-secondary">Loading funding details…</p> :
     detail.isError||!data ? <p role="alert" className="text-sm text-text-secondary">Funding details are unavailable. <button type="button" onClick={()=>void detail.refetch()} className="text-accent underline">Retry</button></p> :
     <div className="space-y-4 text-sm">
      <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
        <div><dt className="text-xs text-text-secondary">Type</dt><dd className="capitalize">{data.source.source_type.replaceAll('_',' ')}</dd></div>
        <div><dt className="text-xs text-text-secondary">{data.local?'Contributed in this PC’s ledger':'Total contributed'}</dt><dd className="font-mono">{data.total===null?'Unavailable':formatCedis(data.total)}</dd></div>
        <div className="sm:col-span-2"><dt className="text-xs text-text-secondary">Contact</dt><dd className="whitespace-pre-wrap break-words">{data.source.contact_info?.trim() || 'No contact details recorded'}</dd></div>
        {data.source.notes?.trim()&&<div className="sm:col-span-2"><dt className="text-xs text-text-secondary">Notes</dt><dd className="whitespace-pre-wrap break-words">{data.source.notes}</dd></div>}
      </dl>
      <section className="space-y-2 border-t border-border pt-3" aria-label="Contribution history">
        <h3 className="font-medium">Contribution history</h3>
        {data.contributions===null ? <p role="status" className="text-xs text-text-secondary">History is unavailable. <button type="button" onClick={()=>void detail.refetch()} className="text-accent underline">Retry</button></p> :
         !contributions.length ? <p className="text-xs text-text-secondary">{data.local?'No linked contributions in this PC’s ledger.':'No contributions recorded.'}</p> :
         <ul className="divide-y divide-border">{pagination.pagedItems.map(row=>{
           const path = recordDestination({type:'transaction',id:row.id});
           const label = row.type.replaceAll('_',' ');
           return <li key={row.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2">
             <span className="min-w-0">{path?<Link to={path} onClick={onClose} className="capitalize text-accent hover:underline">{label}<span className="sr-only"> in the ledger</span></Link>:<span className="capitalize">{label}</span>}
               <span className="ml-2 text-xs text-text-secondary">{row.date.slice(0,10)}</span></span>
             <span className="whitespace-nowrap font-mono text-xs">{formatCedis(row.amount)}</span>
           </li>;
         })}</ul>}
        {contributions.length>6&&<Pagination {...pagination} total={contributions.length} onPageChange={pagination.setPage} onPageSizeChange={pagination.changePageSize}/>}
      </section>
     </div>}
  </RecordDetailsDialog>;
}
