import { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { downloadFinanceTemplate, importFinanceExcel, previewFinanceExcel, type FinancePreview } from '../api/excel-finance';
import { normalizeClientError } from '../api/http';
import { useToast } from '../contexts/ToastContext';

function saveBlob(blob: Blob, filename: string) { const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = filename; link.click(); URL.revokeObjectURL(url); }

export default function ExcelFinanceModal({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const input = useRef<HTMLInputElement>(null); const { showToast } = useToast();
  const [file, setFile] = useState<File | null>(null); const [preview, setPreview] = useState<FinancePreview | null>(null); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const choose = (next: File | null) => { setFile(next); setPreview(null); setError(''); };
  const validate = async () => {
    if (!file) return;
    setBusy(true);
    setError('');
    setPreview(null);
    try {
      setPreview(await previewFinanceExcel(file));
    } catch (error) {
      setError(normalizeClientError(error, 'Unable to validate workbook').message);
    } finally {
      setBusy(false);
    }
  };
  const readyToImport = !!preview?.ready_rows && preview.error_rows === 0;
  const importFile = async () => {
    if (!file || !readyToImport) return;
    setBusy(true);
    setError('');
    try {
      const result = await importFinanceExcel(file);
      onImported();
      showToast(`${result.imported} transaction${result.imported === 1 ? '' : 's'} ${result.pending_sync ? 'saved on this PC · pending sync' : 'imported'}`);
      onClose();
    } catch (error) {
      setError(normalizeClientError(error, 'Financial Excel import failed').message);
    } finally {
      setBusy(false);
    }
  };
  return <div className="fixed inset-0 z-[70] bg-black/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="excel-finance-title">
    <div className="w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden bg-surface border border-border rounded-lg shadow-2xl">
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-border shrink-0"><div><div className="text-[11px] uppercase tracking-[0.16em] text-accent">Excel workflow</div><h2 id="excel-finance-title" className="text-lg font-semibold mt-1">Financial transactions via Excel</h2><p className="mt-1 text-sm text-text-secondary">Work in Excel, validate the whole workbook, then import the transactions safely.</p></div><div className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" onClick={onClose} disabled={busy} className="px-2.5 py-1.5 border border-border rounded-sm text-sm disabled:opacity-50">Close</button>
        <button type="button" onClick={validate} disabled={!file || busy} className="px-2.5 py-1.5 border border-accent text-accent rounded-sm text-sm disabled:opacity-50">Validate</button>
        <button type="button" onClick={importFile} disabled={!readyToImport || busy} className="px-2.5 py-1.5 bg-accent text-bg rounded-sm text-sm disabled:opacity-50">{busy && preview ? 'Importing…' : 'Import'}</button>
      </div></div>
      <div className="p-4 space-y-5 overflow-y-auto min-h-0">
        <div className="grid grid-cols-2 gap-3"><button type="button" onClick={async () => { try { saveBlob(await downloadFinanceTemplate(), 'LabOS-Financial-Transactions-Template.xlsx'); } catch (e: any) { showToast(e?.message || 'Unable to download template', 'error'); } }} className="flex items-center gap-3 p-4 border border-border rounded-md hover:border-accent hover:bg-surface-raised text-left"><span className="p-2 rounded-sm bg-accent/10 text-accent"><Download size={18}/></span><span><strong className="block text-sm">Download template</strong><span className="text-xs text-text-secondary">Fill the Transactions sheet in Excel.</span></span></button><button type="button" onClick={() => input.current?.click()} className="flex items-center gap-3 p-4 border border-border rounded-md hover:border-accent hover:bg-surface-raised text-left"><span className="p-2 rounded-sm bg-accent/10 text-accent"><Upload size={18}/></span><span><strong className="block text-sm">Choose workbook</strong><span className="text-xs text-text-secondary">Upload a LabOS .xlsx workbook.</span></span></button></div>
        <input ref={input} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={e => choose(e.target.files?.[0] || null)} />
        {file && <div className="flex items-center justify-between gap-3 p-3 border border-border bg-surface-raised rounded-md"><div className="flex items-center gap-3 min-w-0"><FileSpreadsheet size={20} className="text-accent shrink-0"/><div className="min-w-0"><div className="text-sm font-medium truncate">{file.name}</div><div className="text-xs text-text-secondary">{preview ? 'Validation complete' : busy ? 'Validating…' : 'Ready for validation'}</div></div></div><button type="button" onClick={() => choose(null)} disabled={busy} className="p-1.5 text-text-secondary hover:text-text-primary disabled:opacity-50" aria-label="Remove file"><X size={16}/></button></div>}
        {error && <div className="flex gap-2 p-3 border border-status-danger/30 bg-status-danger/5 rounded-md text-sm text-status-danger"><AlertTriangle size={17} className="shrink-0"/>{error}</div>}
        {preview && <div className="space-y-3"><div className="grid grid-cols-4 gap-2">{[['Rows',preview.total_rows],['Ready',preview.ready_rows],['Create',preview.creates],['Update',preview.updates]].map(([label,value]) => <div key={String(label)} className="p-3 border border-border rounded-md"><div className="text-xs text-text-secondary">{label}</div><div className="mt-1 text-lg font-semibold font-mono">{value}</div></div>)}</div>{preview.error_rows ? <div className="flex gap-2 p-3 border border-status-warning/30 bg-status-warning/5 rounded-md text-sm"><AlertTriangle size={17} className="text-status-warning shrink-0"/><div><strong>{preview.error_rows} row{preview.error_rows === 1 ? '' : 's'} need attention.</strong><ul className="mt-1 text-text-secondary">{preview.errors.slice(0, 6).map(e => <li key={e.row}>Row {e.row}: {e.errors.join(', ')}</li>)}</ul></div></div> : <div className="flex gap-2 p-3 border border-status-success/30 bg-status-success/5 rounded-md text-sm"><CheckCircle2 size={17} className="text-status-success shrink-0"/>All rows passed validation. No changes are made until you import.</div>}</div>}
      </div>

    </div>
  </div>;
}
