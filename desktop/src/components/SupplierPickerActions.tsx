import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getCurrentPermissions } from '../api/auth';
import type { Supplier } from '../api/operations';
import SupplierEditor from './SupplierEditor';

export default function SupplierPickerActions({ supplier, vendor, onSelect, disabled }: {
  supplier?: Supplier;
  vendor?: string | null;
  onSelect: (id: string) => void;
  disabled?: boolean;
}) {
  const { data: permissions = [] } = useQuery({ queryKey: ['current-permissions'], queryFn: getCurrentPermissions });
  const [editor, setEditor] = useState<{ supplier?: Supplier }>();
  if (!permissions.includes('inventory.view')) return null;
  return <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
    {permissions.includes('inventory.create') && <button type="button" disabled={disabled}
      className="text-accent hover:underline disabled:opacity-50" onClick={() => setEditor({})}>Add supplier</button>}
    {supplier && permissions.includes('inventory.edit') && <button type="button" disabled={disabled}
      className="text-accent hover:underline disabled:opacity-50" onClick={() => setEditor({ supplier })}>Edit supplier</button>}
    {editor && <SupplierEditor supplier={editor.supplier} initialName={vendor?.trim()}
      onClose={() => setEditor(undefined)} onSaved={saved => onSelect(saved.id)} />}
  </div>;
}
