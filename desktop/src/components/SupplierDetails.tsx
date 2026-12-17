import {useQuery} from '@tanstack/react-query';
import {Link} from 'react-router-dom';
import {captureAccountSession,getStoredUser,isAccountSessionCurrent} from '../api/auth';
import {getItems} from '../api/items';
import type {Supplier} from '../api/operations';
import {isTauriRuntime} from '../lib/runtime';
import {recordDestination} from '../lib/recordLinks';
import Pagination, {usePagination} from './Pagination';
import RecordDetailsDialog from './RecordDetailsDialog';

export default function SupplierDetails({supplier,onClose}:{supplier:Supplier;onClose:()=>void}) {
  const linked = useQuery({
    queryKey:['items','supplier',getStoredUser()?.id,supplier.id],
    queryFn:async()=>{
      const session=captureAccountSession();
      if(!session)throw new Error('Sign in to view supplier inventory.');
      const items=await getItems();
      if(!isAccountSessionCurrent(session))throw new Error('Account changed while loading supplier inventory.');
      return items.filter(item=>item.supplier_id===supplier.id).sort((a,b)=>a.name.localeCompare(b.name));
    },
    gcTime:0, refetchOnMount:'always', retry:false,
  });
  const items = linked.data ?? [];
  const pagination = usePagination(items);
  const details = [['Contact',supplier.contact_name],['Email',supplier.email],['Phone',supplier.phone],
    ['Website',supplier.website],['Notes',supplier.notes]].filter(([,value])=>value?.trim());
  return <RecordDetailsDialog title={supplier.name} kind="Supplier" onClose={onClose}>
    <div className="space-y-4 text-sm">
      {details.length ? <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
        {details.map(([label,value])=><div key={label} className={label==='Notes'?'sm:col-span-2':undefined}>
          <dt className="text-xs text-text-secondary">{label}</dt>
          <dd className="whitespace-pre-wrap break-words">{value}</dd>
        </div>)}
      </dl> : <p className="text-xs text-text-secondary">No contact details recorded.</p>}
      <section aria-label="Linked inventory" className="space-y-2 border-t border-border pt-3">
        <h3 className="font-medium">Linked inventory</h3>
        {linked.isPending ? <p role="status" className="text-xs text-text-secondary">Loading linked inventory…</p> :
         linked.isError ? <p role="alert" className="text-xs text-text-secondary">Linked inventory is unavailable. <button type="button" onClick={()=>void linked.refetch()} className="text-accent underline">Retry</button></p> :
         !items.length ? <p className="text-xs text-text-secondary">{isTauriRuntime()?'No linked items in this PC’s inventory.':'No linked items in your inventory view.'}</p> :
         <ul className="divide-y divide-border">{pagination.pagedItems.map(item=>{
           const path=recordDestination({type:'item',id:item.id});
           return <li key={item.id} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2">
             {path?<Link to={path} onClick={onClose} className="min-w-0 break-words text-accent hover:underline">{item.name}</Link>:
              <span className="min-w-0 break-words">{item.name}</span>}
             {(item.part_number||item.sku)&&<span className="break-all font-mono text-xs text-text-secondary">{item.part_number||item.sku}</span>}
           </li>;
         })}</ul>}
        {items.length>6&&<Pagination {...pagination} total={items.length} onPageChange={pagination.setPage} onPageSizeChange={pagination.changePageSize}/>}
      </section>
    </div>
  </RecordDetailsDialog>;
}
