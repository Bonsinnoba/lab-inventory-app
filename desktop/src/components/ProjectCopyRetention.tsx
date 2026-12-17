import { useState } from 'react';
import { invoke } from '@tauri-apps/api/tauri';
import { useQuery } from '@tanstack/react-query';
import { captureAccountSession, isAccountSessionCurrent } from '../api/auth';
import { getProjects } from '../api/projects';
import { getAllResourceMetadata, type Resource } from '../api/resources';
import { apiFetch, getApiErrorMessage } from '../api/http';

type Preview = { copies: number; bytes: number | null; snapshot: string };
type Scope = 'project' | 'folder' | 'file';
type Rule = { project_id: string; file_group: string; expires_at: number | null; copies: number; scope_kind?: Scope; include_future?: boolean };
const groups: Record<string, string> = { all: 'All files', pdf: 'PDFs', image: 'Images', video: 'Videos' };
const field = 'rounded border border-border bg-bg p-2 text-sm';
const button = 'rounded border border-border px-3 py-2 text-sm disabled:opacity-50';

async function retention<T>(server: boolean, action: string, projectId?: string, fileGroup?: string, expiresAt?: number | null, reviewedSnapshot?: string, scopeKind: Scope = 'project', includeFuture = false) {
  const session = captureAccountSession();
  if (!session) throw new Error('Sign in to manage project copies.');
  if (server) {
    const init = action === 'list' ? {} : {
      method: 'POST',
      body: JSON.stringify({ action, project_id: projectId, file_group: fileGroup, expires_at: expiresAt, reviewed_snapshot: reviewedSnapshot, scope_kind: scopeKind, include_future: includeFuture }),
    };
    const response = await apiFetch('/system/resource-retention', init);
    if (!response.ok) throw new Error(await getApiErrorMessage(response, 'Server retention is unavailable.'));
    const result: T = await response.json();
    if (!isAccountSessionCurrent(session)) throw new Error('Your sign-in changed.');
    return result;
  }
  const token = await invoke<string>('local_authorization_guard', { expectedAccountId: session.accountId });
  if (!isAccountSessionCurrent(session)) throw new Error('Your sign-in changed.');
  const result = await invoke<T>('manage_local_copy_retention', {
    action, projectId, fileGroup, expiresAt, reviewedSnapshot, scopeKind, includeFuture,
    expectedAccountId: session.accountId, expectedSessionToken: token,
  });
  if (!isAccountSessionCurrent(session)) throw new Error('Your sign-in changed.');
  return result;
}

export default function ProjectCopyRetention({ server = false }: { server?: boolean }) {
  const session = captureAccountSession();
  const [project, setProject] = useState('');
  const [scope, setScope] = useState<Scope>('project');
  const [future, setFuture] = useState(false);
  const [group, setGroup] = useState('all');
  const [date, setDate] = useState('');
  const [forever, setForever] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const sessionKey = [session?.accountId, session?.generation];
  const projects = useQuery({ queryKey: ['retention-projects', ...sessionKey], queryFn: getProjects, enabled: !!session, retry: false });
  const rules = useQuery({ queryKey: ['retention-rules', server, ...sessionKey], queryFn: () => retention<Rule[]>(server, 'list'), enabled: !!session, retry: false });
  const resources = useQuery({
    queryKey: ['retention-resources', server, ...sessionKey],
    queryFn: async (): Promise<Resource[]> => {
      if (!server) return getAllResourceMetadata();
      const response = await apiFetch('/resources?include_descendants=true');
      if (!response.ok) throw new Error(await getApiErrorMessage(response, 'Resources are unavailable.'));
      return response.json();
    },
    enabled: !!session && (scope !== 'project' || !!rules.data?.some(rule => rule.scope_kind && rule.scope_kind !== 'project')),
    retry: false,
  });
  const choices = scope === 'project' ? projects.data : resources.data?.filter(item => scope === 'folder'
    ? item.kind === 'folder' : item.kind === 'file' || (item.kind === 'link' && !!item.local_media_filename));

  async function run(action: 'preview' | 'save' | 'release', rule?: Rule) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (action === 'preview') {
        setPreview(null);
        setPreview(await retention<Preview>(server, action, project, group, undefined, undefined, scope, future));
      } else if (action === 'release' && rule) {
        await retention(server, action, rule.project_id, rule.file_group, undefined, undefined, rule.scope_kind);
        setMessage(server ? 'Server retention released.' : 'Retention released. Copies can be reviewed by normal cleanup.');
        await rules.refetch();
      } else if (action === 'save' && preview) {
        const expiry = forever ? null : Math.floor(new Date(`${date}T23:59:59`).getTime() / 1000);
        if (expiry !== null && (!Number.isFinite(expiry) || expiry <= Date.now() / 1000)) {
          throw new Error('Choose a future end date or keep indefinitely.');
        }
        await retention(server, action, project, group, expiry, preview.snapshot, scope, future);
        setPreview(null);
        setMessage(server ? 'Server file retention saved.' : 'Project copy retention saved.');
        await rules.refetch();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  if (!session) return null;
  return <section className="mt-5 space-y-3 border-t border-border pt-4">
    <h4 className="font-medium">{server ? 'Keep files on the server' : 'Keep copies on this PC'}</h4>
    <p className="text-sm text-text-secondary">{server ? 'Protect file records against deletion. Access rules still apply.' : 'Protect verified copies already on this PC. Future attachments are protected once copied. Access rules still apply.'}</p>
    {(projects.isError || resources.isError || rules.isError) && <p role="status" className="text-sm text-text-secondary">Some project or retention information is unavailable.</p>}
    <div className="flex flex-wrap items-end gap-3">
      <label className="grid gap-1 text-sm">Scope
        <select className={field} value={scope} disabled={busy} onChange={event => {
          setScope(event.target.value as Scope);setProject('');setGroup('all');setFuture(false);setPreview(null);
        }}>
          <option value="project">Project</option><option value="folder">Folder</option><option value="file">File</option>
        </select>
      </label>
      <label className="grid gap-1 text-sm">Selection
        <select className={field} value={project} disabled={busy} onChange={event => {setProject(event.target.value); setPreview(null);}}>
          <option value="">Choose a {scope}</option>
          {choices?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm">Files
        <select className={field} value={group} disabled={busy || scope === 'file'} onChange={event => {setGroup(event.target.value); setPreview(null);}}>
          {Object.entries(groups).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm">Keep through
        <input className={field} type="date" value={date} disabled={busy || forever} onChange={event => setDate(event.target.value)} />
      </label>
      <label className="flex gap-2 py-2 text-sm"><input type="checkbox" checked={forever} disabled={busy} onChange={event => setForever(event.target.checked)} />Keep indefinitely</label>
      {scope !== 'file' && <label className="flex gap-2 py-2 text-sm"><input type="checkbox" checked={future} disabled={busy}
        onChange={event => {setFuture(event.target.checked);setPreview(null);}} />Include future attachments</label>}
      <button className={button} type="button" disabled={busy || !project} onClick={() => void run('preview')}>{server ? 'Review files' : 'Review copies'}</button>
    </div>
    {preview && <div className="flex flex-wrap items-center gap-3 text-sm">
      <p>{preview.copies} {server ? 'server records' : 'ready copies'} · {preview.bytes === null ? 'size unavailable' : `${(preview.bytes / 1024 ** 2).toFixed(1)} MiB recorded`}</p>
      <button className={button} type="button" disabled={busy || (!preview.copies && !future) || (!forever && !date)} onClick={() => void run('save')}>Save retention</button>
    </div>}
    {rules.data?.map(rule => {
      const kind = rule.scope_kind ?? 'project';
      const item = (kind === 'project' ? projects.data : resources.data)?.find(entry => entry.id === rule.project_id);
      const expiry = rule.expires_at === null ? null : new Date(rule.expires_at * 1000);
      return <div key={`${rule.project_id}:${rule.file_group}`} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border p-2 text-sm">
        <div>{item?.name ?? (kind === 'project' ? 'Project unavailable' : `${kind === 'file' ? 'File' : 'Folder'} ${rule.project_id.slice(0,8)}`)} · {groups[rule.file_group]} · {rule.copies} reviewed {server ? 'files' : 'copies'} · {expiry ? `${expiry.getTime() <= Date.now() ? 'Expired' : 'Through'} ${expiry.toLocaleDateString()}` : 'Indefinite'}{rule.include_future ? ' · Includes future attachments' : ''}</div>
        <button className={button} type="button" disabled={busy} onClick={() => void run('release', rule)}>Release</button>
      </div>;
    })}
    {message && <p role="status" className="text-sm">{message}</p>}
    {error && <p role="alert" className="text-sm text-status-danger">{error}</p>}
  </section>;
}
