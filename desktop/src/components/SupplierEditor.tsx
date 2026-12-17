import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { normalizeClientError } from '../api/http';
import { createSupplier, updateSupplier, type Supplier } from '../api/operations';
import RecordDetailsDialog from './RecordDetailsDialog';

const fields = [
  ['name', 'Supplier name', 'text'],
  ['contact_name', 'Contact name', 'text'],
  ['email', 'Email', 'email'],
  ['phone', 'Phone', 'tel'],
  ['website', 'Website', 'text'],
] as const;
const input = 'mt-1 block w-full rounded-sm border border-border bg-bg px-2.5 py-1.5 text-sm';

export default function SupplierEditor({ supplier, initialName = '', onClose, onSaved }: {
  supplier?: Supplier;
  initialName?: string;
  onClose: () => void;
  onSaved?: (supplier: Supplier) => void;
}) {
  const [form, setForm] = useState({
    name: supplier?.name ?? initialName,
    contact_name: supplier?.contact_name ?? '',
    email: supplier?.email ?? '',
    phone: supplier?.phone ?? '',
    website: supplier?.website ?? '',
    notes: supplier?.notes ?? '',
  });
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: async () => {
      const record = {
        ...form,
        name: form.name.trim(),
        contact_name: form.contact_name.trim() || null,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        website: form.website.trim() || null,
      };
      try {
        return supplier
          ? await updateSupplier(supplier.id, record, supplier.sync_version)
          : await createSupplier(record);
      } catch (error) {
        throw normalizeClientError(error, 'Unable to save supplier');
      }
    },
    onSuccess: saved => {
      client.setQueryData<Supplier[]>(['operations-suppliers'], records => {
        if (!records) return records;
        return [...records.filter(record => record.id !== saved.id), saved]
          .sort((a, b) => a.name.localeCompare(b.name));
      });
      void client.invalidateQueries({ queryKey: ['operations-suppliers'] });
      onSaved?.(saved);
      onClose();
    },
  });
  return <RecordDetailsDialog title={supplier ? 'Edit supplier' : 'Add supplier'} kind="Suppliers and vendors"
    onClose={() => { if (!save.isPending) onClose(); }}>
    <form className="space-y-3" onSubmit={event => {
      event.preventDefault();
      event.stopPropagation();
      if (form.name.trim() && !save.isPending) save.mutate();
    }}>
      <fieldset disabled={save.isPending} className="grid gap-3 sm:grid-cols-2">
        {fields.map(([key, label, type]) => <label key={key} className={key === 'name' ? 'sm:col-span-2 text-xs' : 'text-xs'}>
          {label}
          <input className={input} required={key === 'name'} maxLength={1000} type={type} value={form[key]}
            onChange={event => setForm({ ...form, [key]: event.target.value })} />
        </label>)}
        <label className="sm:col-span-2 text-xs">Notes
          <textarea className={input} rows={3} maxLength={10000} value={form.notes}
            onChange={event => setForm({ ...form, notes: event.target.value })} />
        </label>
      </fieldset>
      {save.error && <p role="alert" className="text-sm text-status-danger">{save.error.message}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="ui-button ui-button-sm" onClick={onClose} disabled={save.isPending}>Cancel</button>
        <button type="submit" className="ui-button ui-button-sm ui-button-primary disabled:opacity-50"
          disabled={save.isPending || !form.name.trim()}>{save.isPending ? 'Saving…' : 'Save supplier'}</button>
      </div>
    </form>
  </RecordDetailsDialog>;
}
