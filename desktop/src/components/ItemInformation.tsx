import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { Markdown } from '@tiptap/markdown';
import { TableKit } from '@tiptap/extension-table';
import StarterKit from '@tiptap/starter-kit';
import { Bold, Code, Heading2, Italic, List, ListOrdered, Pencil, Table, Trash2 } from 'lucide-react';
import { getCurrentPermissions } from '../api/auth';
import { normalizeClientError } from '../api/http';
import { updateItem, type Item } from '../api/items';
import { safeNoteUrl } from '../lib/noteFormatting';
import { IslandButton } from './EditorIsland';

function InformationEditor({ value, onChange, disabled = false }: {
  value: string;
  onChange?: (markdown: string) => void;
  disabled?: boolean;
}) {
  const editing = !!onChange;
  const lastValue = useRef(value);
  const extensions = useMemo(() => [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      link: {
        openOnClick: false,
        isAllowedUri: url => !!safeNoteUrl(url),
        HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer' },
      },
    }),
    TableKit.configure({ table: { resizable: false, renderWrapper: true } }),
    Markdown,
  ], []);
  const editor = useEditor({
    extensions,
    content: value,
    contentType: 'markdown',
    editable: editing && !disabled,
    autofocus: editing ? 'end' : false,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: editing ? { role: 'textbox', 'aria-label': 'Item information', 'aria-multiline': 'true' } : {},
      handleDOMEvents: {
        click: (view, event) => {
          const anchor = (event.target as Element)?.closest?.('a[href]');
          if (!anchor || (!view.editable && safeNoteUrl(anchor.getAttribute('href') ?? ''))) return false;
          event.preventDefault();
          return true;
        },
      },
    },
    onUpdate: ({ editor, transaction }) => {
      if (!onChange || !transaction.docChanged) return;
      lastValue.current = editor.isEmpty ? '' : editor.getMarkdown();
      onChange(lastValue.current);
    },
  });
  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({
      heading: editor?.isActive('heading', { level: 2 }),
      bold: editor?.isActive('bold'),
      italic: editor?.isActive('italic'),
      bullet: editor?.isActive('bulletList'),
      numbered: editor?.isActive('orderedList'),
      code: editor?.isActive('code'),
      table: editor?.isActive('table'),
    }),
  });
  useEffect(() => {
    if (!editor || value === lastValue.current) return;
    editor.commands.setContent(value, { contentType: 'markdown', emitUpdate: false });
    lastValue.current = value;
  }, [editor, value]);
  useEffect(() => {
    editor?.setEditable(editing && !disabled, false);
  }, [editor, editing, disabled]);

  const noTools = disabled || !editor;
  return <div className={editing ? 'rounded-md border border-border bg-bg' : undefined}>
    {editing && <div role="toolbar" aria-label="Format item information" className="flex flex-wrap items-center gap-1 border-b border-border px-2 py-1">
      <IslandButton label="Heading" disabled={noTools} pressed={active?.heading} onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}><Heading2 size={15}/></IslandButton>
      <IslandButton label="Bold" disabled={noTools} pressed={active?.bold} onClick={() => editor?.chain().focus().toggleBold().run()}><Bold size={15}/></IslandButton>
      <IslandButton label="Italic" disabled={noTools} pressed={active?.italic} onClick={() => editor?.chain().focus().toggleItalic().run()}><Italic size={15}/></IslandButton>
      <IslandButton label="Bulleted list" disabled={noTools} pressed={active?.bullet} onClick={() => editor?.chain().focus().toggleBulletList().run()}><List size={15}/></IslandButton>
      <IslandButton label="Numbered list" disabled={noTools} pressed={active?.numbered} onClick={() => editor?.chain().focus().toggleOrderedList().run()}><ListOrdered size={15}/></IslandButton>
      <IslandButton label="Inline code" disabled={noTools} pressed={active?.code} onClick={() => editor?.chain().focus().toggleCode().run()}><Code size={15}/></IslandButton>
      <IslandButton label="Insert table" disabled={noTools || active?.table} onClick={() => editor?.chain().focus().insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run()}><Table size={15}/></IslandButton>
      {active?.table && <IslandButton label="Remove table" disabled={noTools} onClick={() => editor?.chain().focus().deleteTable().run()}><Trash2 size={15}/></IslandButton>}
    </div>}
    <EditorContent editor={editor} className={`note-rich-surface item-information-content text-sm leading-relaxed ${editing ? 'item-information-edit px-3 py-2' : 'pt-0'}`}/>
  </div>;
}

export default function ItemInformation({ item, disabled }: { item: Item; disabled?: boolean }) {
  const stored = item.reference_markdown ?? '';
  const [draft, setDraft] = useState<{ value: string; base: string; version?: number }>();
  const client = useQueryClient();
  const { data: permissions = [] } = useQuery({ queryKey: ['current-permissions'], queryFn: getCurrentPermissions });
  const canEdit = permissions.includes('inventory.edit');
  const save = useMutation({
    mutationFn: async (draft: { value: string; version?: number }) => {
      try {
        return await updateItem(item.id, { reference_markdown: draft.value.trim() ? draft.value : null }, draft.version);
      } catch (error) {
        throw normalizeClientError(error, 'Unable to save item information.');
      }
    },
    onSuccess: saved => {
      client.setQueryData(['item', item.id], saved);
      void client.invalidateQueries({ queryKey: ['item', item.id] });
      void client.invalidateQueries({ queryKey: ['items'] });
      setDraft(undefined);
    },
  });
  const conflict = !!draft && stored !== draft.base;
  const editing = draft && canEdit;
  return <section aria-labelledby="item-information-heading" className="min-w-0 w-full rounded-md border border-border bg-surface p-4 sm:p-5">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h3 id="item-information-heading" className="text-section-header font-ui font-semibold">Item information</h3>
      {canEdit && !editing && <button type="button" disabled={disabled} className="ui-button ui-button-sm"
        onClick={() => { save.reset(); setDraft({ value: stored, base: stored, version: item.sync_version }); }}>
        <Pencil size={14}/> {stored.trim() ? 'Edit information' : 'Add information'}
      </button>}
    </div>
    {editing ? <div className="space-y-3">
      <InformationEditor key="edit" value={draft.value} disabled={save.isPending || disabled}
        onChange={value => setDraft(current => current && { ...current, value })}/>
      {conflict && <p role="status" className="text-sm text-status-warning">The saved information changed while you were editing. Copy your draft before cancelling to reopen the latest version.</p>}
      {save.error && <p role="alert" className="text-sm text-status-danger">{save.error.message}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="ui-button ui-button-sm" disabled={save.isPending} onClick={() => setDraft(undefined)}>Cancel</button>
        <button type="button" className="ui-button ui-button-sm ui-button-primary"
          disabled={save.isPending || disabled || conflict || draft.value === draft.base}
          onClick={() => save.mutate(draft)}>{save.isPending ? 'Saving…' : 'Save information'}</button>
      </div>
    </div> : stored.trim() ? <InformationEditor key="read" value={stored}/>
      : <p className="text-sm text-text-secondary">Add specifications, pinouts, setup notes, or other reference information.</p>}
  </section>;
}
