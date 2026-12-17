import {useState} from 'react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {getSuppliers} from '../api/operations';
import {linkTransactionSupplier,type Transaction} from '../api/transactions';
import {formatCedis} from '../lib/currency';
import RecordDetailsDialog from './RecordDetailsDialog';
import SupplierPickerActions from './SupplierPickerActions';

export default function ReviewPurchaseSupplier({purchase,onClose}:{purchase:Transaction;onClose:()=>void}){
  const [supplierId,setSupplierId]=useState(purchase.supplier_id??'');
  const suppliers=useQuery({queryKey:['operations-suppliers'],queryFn:getSuppliers,retry:false});
  const qc=useQueryClient();
  const mutation=useMutation({
    mutationFn:()=>linkTransactionSupplier(purchase,supplierId),
    onSuccess:async()=>{
      await qc.invalidateQueries({queryKey:['transactions']});
      onClose();
    },
  });
  const options=suppliers.isError?[]:suppliers.data??[];
  return <RecordDetailsDialog title="Review supplier link" kind="Purchase" onClose={()=>{if(!mutation.isPending)onClose();}}>
    <div className="space-y-3 text-sm">
      <dl className="grid gap-2 sm:grid-cols-3">
        <div><dt className="text-xs text-text-secondary">Date</dt><dd>{purchase.date.slice(0,10)}</dd></div>
        <div><dt className="text-xs text-text-secondary">Amount</dt><dd>{formatCedis(purchase.amount)}</dd></div>
        <div><dt className="text-xs text-text-secondary">Recorded vendor</dt><dd className="break-words">{purchase.vendor?.trim()||'None'}</dd></div>
      </dl>
      <label className="block text-xs text-text-secondary">Saved supplier
        <select value={supplierId} onChange={e=>setSupplierId(e.target.value)} disabled={mutation.isPending}
          className="mt-1 block w-full rounded-sm border border-border bg-bg px-2.5 py-2 text-sm">
          <option value="">Choose a supplier</option>
          {options.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      <SupplierPickerActions supplier={options.find(supplier => supplier.id === supplierId)} vendor={purchase.vendor}
        disabled={mutation.isPending} onSelect={setSupplierId} />
      {suppliers.isPending&&<p role="status" className="text-xs text-text-secondary">Loading suppliers…</p>}
      {suppliers.isError&&<p role="alert" className="text-xs text-text-secondary">Suppliers could not be loaded. <button type="button" className="text-accent underline" onClick={()=>void suppliers.refetch()}>Retry</button></p>}
      {mutation.error&&<p role="alert" className="text-xs text-status-danger">{mutation.error.message}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="ui-button ui-button-sm" disabled={mutation.isPending} onClick={onClose}>Cancel</button>
        <button type="button" className="ui-button ui-button-sm ui-button-primary disabled:opacity-50"
          disabled={mutation.isPending||!options.some(s=>s.id===supplierId)||supplierId===purchase.supplier_id}
          onClick={()=>mutation.mutate()}>{mutation.isPending?'Saving…':'Save supplier link'}</button>
      </div>
    </div>
  </RecordDetailsDialog>;
}
