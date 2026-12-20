import { CircuitBoard, FilePlus2, FileText, FolderPlus, FolderUp, Link as LinkIcon, Plus, RefreshCw, Upload } from 'lucide-react';
import MenuButton from './MenuButton';

export interface ResourceToolbarProps {
  desktop: boolean; canCreate: boolean; uploading: boolean; offlineBlocked: boolean; refreshing: boolean;
  onRefresh: () => void; onUploadFiles: () => void; onUploadFolder: () => void; onNewFolder: () => void;
  onNewWiring: () => void; onNewDocument: (format: 'docx' | 'pdf') => void; onAddLink: () => void;
}

/** Three controls instead of seven: Refresh, Upload menu, New menu. Disabled rules match the old buttons. */
export default function ResourceToolbar(p: ResourceToolbarProps) {
  const upload = !p.canCreate || p.uploading || p.offlineBlocked;
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <button type="button" onClick={p.onRefresh} disabled={p.refreshing} aria-label="Refresh resources" title="Refresh"
        className="inline-flex items-center justify-center w-9 h-9 bg-surface-raised border border-border rounded-sm hover:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:opacity-50">
        <RefreshCw size={16} className={p.refreshing ? 'animate-spin' : ''} />
      </button>
      <MenuButton label="Upload" variant="primary" icon={<Upload size={16} />} title="Upload files or a folder" items={[
        { id: 'files', label: 'Files…', icon: <FilePlus2 size={16} />, disabled: upload, onSelect: p.onUploadFiles },
        { id: 'folder', label: 'Folder…', icon: <FolderUp size={16} />, disabled: upload, onSelect: p.onUploadFolder },
      ]} />
      <MenuButton label="New" icon={<Plus size={16} />} title="Create something new" items={[
        ...(p.desktop ? [{ id: 'new-folder', label: 'New folder', icon: <FolderPlus size={16} />, disabled: !p.canCreate || p.uploading, onSelect: p.onNewFolder }] : []),
        { id: 'wiring', label: 'Wiring diagram', icon: <CircuitBoard size={16} />, disabled: !p.canCreate, onSelect: p.onNewWiring },
        { id: 'docx', label: 'Word document (.docx)', icon: <FileText size={16} />, disabled: !p.canCreate || p.offlineBlocked, onSelect: () => p.onNewDocument('docx') },
        { id: 'pdf', label: 'PDF (.pdf)', icon: <FileText size={16} />, disabled: !p.canCreate || p.offlineBlocked, onSelect: () => p.onNewDocument('pdf') },
        { id: 'link', label: 'Link…', icon: <LinkIcon size={16} />, disabled: !p.canCreate || p.uploading, onSelect: p.onAddLink },
      ]} />
    </div>
  );
}
