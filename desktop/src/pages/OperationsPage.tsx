import { formatCedis } from '../lib/currency';
import ReadAvailabilityNotice from '../components/ReadAvailabilityNotice';
import {sectionAvailable,type ReadState} from '../api/read-availability';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Box, Factory, MapPin, PackageSearch, Plus, RefreshCw, Trash2, Wrench, ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { deleteSupplier, getOperationsOverview, getSuppliers, type Supplier } from '../api/operations';
import { getCurrentPermissions, getStoredUser } from '../api/auth';
import { useToast } from '../contexts/ToastContext';
import Pagination, { usePagination } from '../components/Pagination';
import SupplierDetails from '../components/SupplierDetails';
import SupplierEditor from '../components/SupplierEditor';
const tabs = [['overview','Overview'],['stock','Stock'],['equipment','Equipment'],['suppliers','Suppliers'],['maintenance','Maintenance'],['requirements','Requirements'],['locations','Locations']] as const;
type Tab = typeof tabs[number][0];

function Metric({ icon: Icon, label, value, detail }: { icon: any; label: string; value: ReactNode; detail?: string }) {
  return <div className="p-4 bg-surface border border-border rounded-md min-w-0"><div className="flex items-center gap-2 text-text-secondary text-xs font-medium"><Icon size={15}/>{label}</div><div className="text-2xl font-semibold mt-2 font-mono truncate">{value}</div>{detail && <div className="text-xs text-text-secondary mt-1">{detail}</div>}</div>;
}
function Section({ title, description, action, children, unavailable=false, state='available' }: { title: string; description?: string; action?: ReactNode; children: ReactNode; unavailable?:boolean; state?:ReadState }) {
  return <section className="bg-surface border border-border rounded-md overflow-hidden"><div className="px-4 py-3 border-b border-border flex items-start justify-between gap-3"><div><h3 className="font-medium text-sm">{title}</h3>{!unavailable && state==='available' && description && <p className="text-xs text-text-secondary mt-0.5">{description}</p>}</div>{action}</div><div className="p-4">{unavailable||state==='unavailable'?<p className="text-sm text-text-secondary">This section is unavailable or incomplete. Refresh after reconnecting or checking access; no zero total is assumed.</p>:<>{state==='partial'&&<p role="status" className="text-sm text-status-warning mb-3">Partial data - showing available records only; other records may be unavailable.</p>}{children}</>}</div></section>;
}
function ViewAll({ onClick }: { onClick: () => void }) { return <button onClick={onClick} className="text-xs text-accent hover:text-text-primary inline-flex items-center gap-1">View all <ArrowRight size={13}/></button>; }
function Empty({ children }: { children: ReactNode }) { return <div className="py-8 text-center text-sm text-text-secondary">{children}</div>; }

export default function OperationsPage() {
  const [tab, setTab] = useState<Tab>('overview');
  const [supplierEditor, setSupplierEditor] = useState<{ supplier?: Supplier }>();
  const [pendingSupplierDelete,setPendingSupplierDelete] = useState<{id:string;name:string;sync_version:number}|null>(null);
  const [supplierId,setSupplierId] = useState<string|null>(null);
  const qc = useQueryClient(); const { showToast } = useToast();
  const overview = useQuery({ queryKey:['operations-overview'], queryFn:getOperationsOverview });
  const suppliers = useQuery({ queryKey:['operations-suppliers'], queryFn:getSuppliers });
  const { data: permissions = [] } = useQuery({ queryKey: ['current-permissions'], queryFn: getCurrentPermissions });
  const canViewSuppliers = permissions.includes('inventory.view');
  const canAddSupplier = canViewSuppliers && permissions.includes('inventory.create');
  const canEditSupplier = canViewSuppliers && permissions.includes('inventory.edit');
  const canDeleteSupplier = canViewSuppliers && permissions.includes('inventory.delete') && getStoredUser()?.role === 'admin';
  const removeSupplier = useMutation({ mutationFn:deleteSupplier, onSuccess:()=>{qc.invalidateQueries({queryKey:['operations-suppliers']});showToast('Supplier deleted');}, onError:(e:any)=>showToast(e.message||'Failed to delete supplier','error') });
  const o = overview.data;
  const lowStock = useMemo(() => (o?.low_stock || []).slice(0, 5), [o?.low_stock]);
  const calibrationDue = useMemo(() => (o?.calibration_due || []).slice(0, 5), [o?.calibration_due]);
  const missingBom = useMemo(() => (o?.missing_bom || []).slice(0, 5), [o?.missing_bom]);
  const lowStockPage = usePagination(o?.low_stock || [], 10);
  const calibrationPage = usePagination(o?.calibration_due || [], 10);
  const missingBomPage = usePagination(o?.missing_bom || [], 10);
  const equipmentPage = usePagination(o?.equipment || [], 10);
  const maintenancePage = usePagination(o?.maintenance_due || [], 10);
  const requirementsPage = usePagination(o?.requirements || [], 10);
  const supplierPage = usePagination(suppliers.data || [], 10);
  const selectedSupplier = !suppliers.error ? suppliers.data?.find(record=>record.id===supplierId) : undefined;


  const available=(key:string)=>sectionAvailable(o?.availability,key);
  const refresh = () => { overview.refetch(); suppliers.refetch(); };
  const go = (next: Tab) => setTab(next);

  return <div className="p-4 md:p-6 max-w-[1500px] mx-auto space-y-5">
    <header className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div><h1 className="text-page-title font-semibold">Laboratory Operations</h1><p className="text-sm text-text-secondary mt-1 max-w-3xl">A concise view of stock, assets, suppliers and resource readiness.</p></div>
      <button onClick={refresh} aria-label="Refresh operations" title="Refresh" className="self-start p-2 border border-border rounded-sm hover:bg-surface-raised focus:outline-none focus:ring-2 focus:ring-accent/40"><RefreshCw size={16}/></button>
    </header>

    {o && tab !== 'suppliers' && <ReadAvailabilityNotice availability={o.availability}/>}
    <nav aria-label="Operations sections" className="overflow-x-auto border-b border-border -mx-4 px-4 md:mx-0 md:px-0">
      <div className="flex min-w-max">{tabs.map(([id,label])=><button key={id} onClick={()=>setTab(id)} aria-current={tab===id?'page':undefined} className={`px-3 py-2.5 text-sm border-b-2 whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-inset focus:ring-accent/40 ${tab===id?'border-accent text-text-primary font-medium':'border-transparent text-text-secondary hover:text-text-primary'}`}>{label}</button>)}</div>
    </nav>

    {o && !overview.error && tab==='overview' && <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3"><Metric icon={Box} label="Inventory items" value={o.summary.total_items??'—'}/><Metric icon={AlertTriangle} label="Low stock" value={o.summary.low_stock??'—'} detail={o.summary.low_stock===null?'Inventory unavailable':o.summary.low_stock ? 'Needs attention' : 'All stock healthy'}/><Metric icon={Wrench} label="Equipment / tools" value={o.summary.equipment===null||o.summary.tools===null?'—':o.summary.equipment+o.summary.tools}/><Metric icon={PackageSearch} label="Stock value" value={o.summary.stock_value===null?'—':formatCedis(o.summary.stock_value)} detail={o.summary.stock_value===null ? 'Valuation unavailable' : 'Recorded acquisition value · Not cash'}/></div>
      <div className="grid lg:grid-cols-2 gap-4">
        <Section unavailable={!available('inventory')} title="Low-stock intelligence" description={o.low_stock.length ? `${o.low_stock.length} item${o.low_stock.length===1?'':'s'} need attention` : 'Nothing currently below its threshold'} action={o.low_stock.length>5?<ViewAll onClick={()=>go('stock')}/>:undefined}>
          {lowStock.length ? <div className="space-y-2">{lowStock.map((x:any)=><div key={x.id} className="flex items-center justify-between gap-3 p-2.5 border border-border rounded-sm text-sm"><Link className="min-w-0 truncate hover:text-accent" to={`/inventory/${x.id}`}>{x.name}</Link><span className="font-mono shrink-0">{x.current_quantity} {x.unit||''}</span></div>)}</div> : <Empty>All inventory is currently above its low-stock threshold.</Empty>}
        </Section>
        <Section unavailable={!available('inventory')} title="Calibration due soon" description={o.calibration_due.length ? `${o.calibration_due.length} asset${o.calibration_due.length===1?'':'s'} due within 30 days` : 'No upcoming calibration deadlines'} action={o.calibration_due.length>5?<ViewAll onClick={()=>go('maintenance')}/>:undefined}>
          {calibrationDue.length ? <div className="space-y-2">{calibrationDue.map((x:any)=><div key={x.id} className="flex items-center justify-between gap-3 p-2.5 border border-border rounded-sm text-sm"><Link className="min-w-0 truncate hover:text-accent" to={`/inventory/${x.id}`}>{x.name}</Link><span className="font-mono shrink-0">{String(x.next_calibration_date).slice(0,10)}</span></div>)}</div> : <Empty>No calibration is due within the next 30 days.</Empty>}
        </Section>
      </div>
      <Section state={o.availability?.sections.bom??'available'} title="Project readiness" description={o.missing_bom.length ? `${o.missing_bom.length} BOM component${o.missing_bom.length===1?'':'s'} currently missing` : 'No linked BOM shortages detected'} action={o.missing_bom.length>5?<ViewAll onClick={()=>go('requirements')}/>:undefined}>
        {missingBom.length ? <div className="overflow-auto"><table className="w-full text-sm"><thead><tr className="text-text-secondary text-left"><th className="pb-2 pr-4">Project</th><th className="pb-2 pr-4">Component</th><th className="pb-2 pr-4">Required</th><th className="pb-2">Status</th></tr></thead><tbody>{missingBom.map((x:any)=><tr key={x.id} className="border-t border-border"><td className="py-2.5 pr-4">{x.project_name}</td><td className="pr-4">{x.name}</td><td className="pr-4">{x.required_quantity} {x.unit||''}</td><td className="text-status-danger font-medium">Missing</td></tr>)}</tbody></table></div> : <Empty>{available('bom')?'All currently linked BOM lines have sufficient preferred or alternative stock.':'No shortages in the available BOM records; other projects remain unknown.'}</Empty>}
      </Section>
    </div>}

    {o && !overview.error && tab==='stock' && <div className="space-y-4"><Section unavailable={!available('inventory')} title="Stock intelligence" description="Current inventory composition and exceptions"><div className="grid md:grid-cols-3 gap-3"><Metric icon={Box} label="Components" value={o.summary.components}/><Metric icon={Factory} label="Materials" value={o.summary.materials}/><Metric icon={AlertTriangle} label="Low stock" value={o.summary.low_stock}/></div></Section><Section unavailable={!available('inventory')} title="Low-stock items" description="Items below their configured threshold">{lowStockPage.pagedItems.length ? <div className="space-y-2">{lowStockPage.pagedItems.map((x:any)=><div key={x.id} className="grid grid-cols-[1fr_auto_auto] gap-4 p-2.5 border border-border rounded-sm text-sm"><Link to={`/inventory/${x.id}`} className="min-w-0 truncate hover:text-accent">{x.name}</Link><span>{String(x.type||'').replace(/_/g,' ')}</span><span className="font-mono">{x.current_quantity} {x.unit||''}</span></div>)}</div> : <Empty>No low-stock items.</Empty>}<Pagination page={lowStockPage.page} pageSize={lowStockPage.pageSize} total={o.low_stock.length} totalPages={lowStockPage.totalPages} onPageChange={lowStockPage.setPage} onPageSizeChange={lowStockPage.changePageSize}/></Section></div>}

    {o && !overview.error && tab==='equipment' && <Section unavailable={!available('inventory')} title="Equipment, instruments and tools" description="Operational assets and assignment status"><div className="overflow-auto"><table className="w-full text-sm"><thead><tr className="text-left text-text-secondary"><th className="pb-2 pr-4">Asset</th><th className="pr-4">Status</th><th className="pr-4">Serial / tag</th><th className="pr-4">Assigned</th><th>Calibration</th></tr></thead><tbody>{equipmentPage.pagedItems.map((x:any)=><tr key={x.id} className="border-t border-border"><td className="py-2.5 pr-4"><Link to={`/inventory/${x.id}`} className="hover:text-accent">{x.name}</Link><div className="text-xs text-text-secondary">{[x.manufacturer,x.model_number].filter(Boolean).join(' ')}</div></td><td className="pr-4">{x.status}</td><td className="font-mono text-xs pr-4">{x.serial_number||x.asset_tag||'—'}</td><td className="pr-4">{x.assigned_to||'Unassigned'}</td><td>{x.next_calibration_date||'—'}</td></tr>)}</tbody></table></div>{!o.equipment.length&&<Empty>No equipment or tools are currently recorded.</Empty>}<Pagination page={equipmentPage.page} pageSize={equipmentPage.pageSize} total={o.equipment.length} totalPages={equipmentPage.totalPages} onPageChange={equipmentPage.setPage} onPageSizeChange={equipmentPage.changePageSize}/></Section>}

    {tab === 'suppliers' && <Section title="Suppliers and vendors" description="Manage the saved contacts used in purchase forms."
      action={canAddSupplier && <button type="button" className="ui-button ui-button-sm ui-button-primary whitespace-nowrap"
        onClick={() => setSupplierEditor({})}><Plus size={14}/> Add supplier</button>}>
      {suppliers.isLoading ? <Empty>Loading suppliers…</Empty> :
       suppliers.error ? <p role="alert" className="text-sm text-status-danger">Unable to load suppliers.{' '}
         <button type="button" className="underline" onClick={() => void suppliers.refetch()}>Retry</button></p> :
       !suppliers.data?.length ? <Empty>No suppliers recorded yet.</Empty> :
       <>
         <ul className="divide-y divide-border">
           {supplierPage.pagedItems.map(supplier => <li key={supplier.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
             <div className="min-w-0">
               <button type="button" onClick={() => setSupplierId(supplier.id)}
                 className="max-w-full break-words text-left text-sm font-medium text-accent hover:underline">{supplier.name}</button>
               <p className="break-words text-xs text-text-secondary">
                 {[supplier.contact_name, supplier.email, supplier.phone].filter(Boolean).join(' · ')}
                 {supplier.item_count != null && ` · ${supplier.item_count} linked item${supplier.item_count === 1 ? '' : 's'}`}
               </p>
             </div>
             <div className="flex items-center gap-2">
               {canEditSupplier && <button type="button" aria-label={`Edit ${supplier.name}`} className="ui-button ui-button-sm"
                 onClick={() => setSupplierEditor({ supplier })}>Edit</button>}
               {canDeleteSupplier && <button type="button" aria-label={`Delete ${supplier.name}`}
                 onClick={() => setPendingSupplierDelete(supplier)}
                 className="rounded p-1 text-status-danger hover:bg-status-danger/10"><Trash2 size={15}/></button>}
             </div>
           </li>)}
         </ul>
         <Pagination {...supplierPage} total={suppliers.data.length}
           onPageChange={supplierPage.setPage} onPageSizeChange={supplierPage.changePageSize}/>
       </>}
    </Section>}
    {tab === 'suppliers' && supplierEditor && <SupplierEditor supplier={supplierEditor.supplier} onClose={() => setSupplierEditor(undefined)}/>}
    {tab !== 'suppliers' && tab !== 'locations' && (overview.isLoading
      ? <p role="status" className="text-sm text-text-secondary">Loading laboratory operations…</p>
      : (overview.error || !o) && <p role="alert" className="text-sm text-status-danger">Unable to load laboratory operations. {overview.error?.message}{' '}
        <button type="button" className="underline" onClick={() => void overview.refetch()}>Try again</button></p>)}

    {selectedSupplier&&<SupplierDetails key={selectedSupplier.id} supplier={selectedSupplier} onClose={()=>setSupplierId(null)}/>}
    {pendingSupplierDelete && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4"><div role="alertdialog" aria-modal="true" aria-labelledby="supplier-delete-title" className="w-full max-w-md rounded-lg border border-border bg-surface p-5 shadow-xl" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();setPendingSupplierDelete(null)}if(e.key==='Tab'){const buttons=Array.from(e.currentTarget.querySelectorAll('button')) as HTMLButtonElement[];const active=buttons.indexOf(document.activeElement as HTMLButtonElement);if(e.shiftKey&&active===0){e.preventDefault();buttons[buttons.length-1]?.focus()}else if(!e.shiftKey&&active===buttons.length-1){e.preventDefault();buttons[0]?.focus()}}}}><h3 id="supplier-delete-title" className="text-lg font-semibold">Delete supplier?</h3><p className="my-4 text-sm">Permanently delete "{pendingSupplierDelete.name}"? This cannot be undone.</p><div className="flex justify-end gap-2"><button autoFocus type="button" onClick={()=>setPendingSupplierDelete(null)} className="rounded border border-border px-4 py-2">Cancel</button><button type="button" disabled={removeSupplier.isPending} onClick={()=>{const record=pendingSupplierDelete;setPendingSupplierDelete(null);removeSupplier.mutate(record)}} className="rounded bg-status-danger px-4 py-2 text-white disabled:opacity-50">Delete permanently</button></div></div></div>}
    {o && !overview.error && tab==='maintenance' && <div className="space-y-4"><Section unavailable={!available('maintenance')} title="Maintenance due / scheduled" description="Upcoming maintenance work">{maintenancePage.pagedItems.length?maintenancePage.pagedItems.map((x:any)=><div key={x.id} className="p-3 mb-2 border border-border rounded-sm grid md:grid-cols-[1fr_auto_auto] gap-3 text-sm"><Link to={`/inventory/${x.item_id}`} className="hover:text-accent">{x.name}</Link><span>{x.maintenance_type} · {x.status}</span><span className="font-mono">{x.scheduled_date||'—'}</span></div>):<Empty>No maintenance is currently due or scheduled.</Empty>}<Pagination page={maintenancePage.page} pageSize={maintenancePage.pageSize} total={o.maintenance_due.length} totalPages={maintenancePage.totalPages} onPageChange={maintenancePage.setPage} onPageSizeChange={maintenancePage.changePageSize}/></Section><Section unavailable={!available('inventory')} title="Calibration" description="Assets with upcoming calibration">{calibrationPage.pagedItems.length?calibrationPage.pagedItems.map((x:any)=><div key={x.id} className="flex justify-between gap-3 p-2.5 mb-2 border border-border rounded-sm text-sm"><span className="truncate">{x.name}</span><span className="font-mono shrink-0">{String(x.next_calibration_date).slice(0,10)}</span></div>):<Empty>No upcoming calibration is recorded.</Empty>}<Pagination page={calibrationPage.page} pageSize={calibrationPage.pageSize} total={o.calibration_due.length} totalPages={calibrationPage.totalPages} onPageChange={calibrationPage.setPage} onPageSizeChange={calibrationPage.changePageSize}/></Section></div>}

    {o && !overview.error && tab==='requirements' && <Section state={o.availability?.sections.requirements??'available'} title="Project resource requirements" description="Open requirements and available quantities">{requirementsPage.pagedItems.length?<div className="space-y-2">{requirementsPage.pagedItems.map((x:any)=><div key={x.id} className="grid md:grid-cols-[1fr_1.2fr_auto_auto] gap-3 p-3 border border-border rounded-sm text-sm"><span className="font-medium">{x.project_name}</span><span>{x.name} · {x.quantity} {x.unit||''}</span><span>{x.status}</span><span>{x.preferred_quantity??'—'} available</span></div>)}</div>:<Empty>No open resource requirements.</Empty>}<Pagination page={requirementsPage.page} pageSize={requirementsPage.pageSize} total={o.requirements.length} totalPages={requirementsPage.totalPages} onPageChange={requirementsPage.setPage} onPageSizeChange={requirementsPage.changePageSize}/></Section>}
    {tab==='locations' && <Section title="Locations" description="Manage inventory locations from the main inventory workflow"><div className="text-sm text-text-secondary mb-3">Locations remain managed from Inventory so location changes stay connected to stock records.</div><Link to="/inventory" className="inline-flex items-center gap-2 px-3 py-2 bg-accent text-bg rounded-sm text-sm"><MapPin size={15}/>Open Inventory</Link></Section>}
  </div>;
}
