import {useQuery} from '@tanstack/react-query';
import {getSuppliers} from '../api/operations';
import SupplierPickerActions from './SupplierPickerActions';

const field='mt-1 block w-full rounded-sm border border-border bg-bg px-2.5 py-2 text-sm';

export default function PurchaseVendorField({supplierId,vendor,onChange,disabled}:{
  supplierId:string;vendor:string;onChange:(value:{supplierId:string;vendor:string})=>void;disabled?:boolean;
}){
  const suppliers=useQuery({queryKey:['operations-suppliers'],queryFn:getSuppliers,retry:false});
  const options=suppliers.isError?[]:suppliers.data??[];
  return <div className="space-y-2">
    <label className="block text-xs text-text-secondary">Purchase supplier
      <select className={field} value={supplierId} disabled={disabled} onChange={event=>onChange({supplierId:event.target.value,vendor})}>
        <option value="">One-off vendor or no vendor</option>
        {supplierId&&!options.some(s=>s.id===supplierId)&&<option value={supplierId}>Selected supplier</option>}
        {options.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    </label>
    {!supplierId&&<label className="block text-xs text-text-secondary">Vendor (optional)
      <input className={field} value={vendor} disabled={disabled} onChange={event=>onChange({supplierId,vendor:event.target.value})}/>
    </label>}
    <SupplierPickerActions supplier={options.find(supplier => supplier.id === supplierId)} vendor={vendor}
      disabled={disabled} onSelect={id => onChange({supplierId:id,vendor})} />
    {suppliers.isError&&<p role="status" className="text-xs text-text-secondary">Saved suppliers are unavailable. You can enter a one-off vendor.</p>}
  </div>;
}
