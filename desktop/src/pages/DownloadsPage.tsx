import {useManualRefresh} from '../hooks/useManualRefresh';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CalendarClock, CheckCircle2, Clock3, Download, HardDrive, Music2, Pause, Play, RefreshCw, Save, Settings2, Trash2, X } from 'lucide-react';
import { getDownloadJobs, getDownloadSettings, getMediaToolsStatus, saveDownloadSettings, updateDownloadJob, startDownloadJob, removeDownloadJob, downloadQualities, downloadQualityLabel, type DownloadJob, type DownloadSettings, type DownloadQuality } from '../api/mediaDownloads';
import { useToast } from '../contexts/ToastContext';
import { readDownloadSnapshot } from '../api/downloads-local';
import { isTauriRuntime } from '../lib/runtime';
import {captureAccountSession,isAccountSessionCurrent} from '../api/auth';
import {readDownloadDeviceState,downloadDeviceLabel} from '../api/download-device-state';
import DownloadResourcePreview from '../components/DownloadResourcePreview';
import DownloadIntake from '../components/DownloadIntake';
import { readDownloadIntake } from '../api/download-intake';
import { moveDownloadToMusic } from '../api/download-music';
import { useBackgroundPollingPaused } from '../lib/backgroundPolling';

const toDateTimeLocal = (value?: string|null) => { if (!value) return ''; const d = new Date(value); const pad = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fromDateTimeLocal = (value: string) => value ? new Date(value).toISOString() : null;
const controlClass = 'bg-surface-raised border border-border rounded-sm px-2.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent/40 focus:border-accent disabled:opacity-50';
const iconButtonClass = 'p-2 border border-border rounded-sm hover:bg-surface-raised focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:opacity-50 disabled:cursor-not-allowed';

function Metric({ label, value, detail }: { label: string; value: number | string; detail?: string }) {
  return <div className="bg-surface border border-border rounded-md p-4"><div className="text-xs uppercase tracking-wide text-text-secondary">{label}</div><div className="text-2xl font-semibold mt-1">{value}</div>{detail && <div className="text-xs text-text-secondary mt-1">{detail}</div>}</div>;
}

function SectionHeader({ icon, title, detail, action }: { icon: React.ReactNode; title: string; detail?: string; action?: React.ReactNode }) {
  return <div className="flex items-center justify-between gap-3 mb-3"><div className="flex items-start gap-2.5 min-w-0"><div className="mt-0.5 text-text-secondary">{icon}</div><div className="min-w-0"><h3 className="font-semibold">{title}</h3>{detail && <p className="text-xs text-text-secondary mt-0.5">{detail}</p>}</div></div>{action}</div>;
}

function LoadingRows() {
  return <div className="space-y-2">{[1, 2, 3].map(i => <div key={i} className="h-20 rounded-md border border-border bg-surface animate-pulse" />)}</div>;
}

export default function DownloadsPage() {
  const manualRefresh=useManualRefresh();
  const qc = useQueryClient();
  const account=captureAccountSession();
  const pollingPaused=useBackgroundPollingPaused();
  const intake=useQuery({queryKey:['media-downloads','intake',account?.accountId,account?.generation],queryFn:readDownloadIntake,enabled:!!account,refetchInterval:pollingPaused?false:5000,refetchOnReconnect:!pollingPaused});
  const waiting=!intake.isError&&intake.data&&isAccountSessionCurrent(intake.data.session)?intake.data.resources:[];
  const device=useQuery({queryKey:['media-downloads','pc-files',account?.accountId,account?.generation],queryFn:readDownloadDeviceState,enabled:isTauriRuntime()&&!!account,refetchInterval:pollingPaused?false:30000,refetchOnReconnect:!pollingPaused});
  const deviceState=!device.isError&&device.data&&isAccountSessionCurrent(device.data.session)?device.data:undefined;
  const { showToast } = useToast();
  const jobs = useQuery({ queryKey: ['media-downloads', 'queue',account?.accountId,account?.generation], queryFn: getDownloadJobs, refetchInterval: pollingPaused?false:5000, refetchOnReconnect:!pollingPaused });
  const settings = useQuery({ queryKey: ['media-downloads', 'settings',account?.accountId,account?.generation], queryFn: getDownloadSettings });
  const tools = useQuery({ queryKey: ['media-downloads', 'tools',account?.accountId,account?.generation], queryFn: getMediaToolsStatus, refetchInterval: pollingPaused?false:30000, refetchOnReconnect:!pollingPaused });
  const snapshot=useQuery({queryKey:['media-downloads','snapshot',account?.accountId,account?.generation],queryFn:readDownloadSnapshot,enabled:isTauriRuntime(),refetchInterval:pollingPaused?false:5000,refetchOnReconnect:!pollingPaused});
  const [form, setForm] = useState<DownloadSettings | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [editBase,setEditBase]=useState<DownloadJob|null>(null);
  const [draft, setDraft] = useState<{ quality: DownloadQuality; scheduled_for: string; priority: number }>({ quality: '720p', scheduled_for: '', priority: 0 });

  useEffect(() => { if(settings.error)setForm(null);else if(settings.data)setForm(settings.data); }, [settings.data,settings.error]);

  const save = useMutation({ mutationFn: () => saveDownloadSettings(form || {}), onSuccess: d => { setForm(d); qc.invalidateQueries({ queryKey: ['media-downloads', 'settings'] }); showToast(d.pending_sync?'Download settings saved locally; awaiting sync':'Download settings accepted by server'); }, onError: (e: any) => showToast(e?.message || 'Failed to save settings', 'error') });
  const change = useMutation({ mutationFn: ({ job, changes }: { job: DownloadJob; changes: Partial<Pick<DownloadJob, 'status' | 'quality' | 'scheduled_for' | 'priority'>> }) => updateDownloadJob(job, changes), onSuccess: d => { showToast(d.pending_action?'Action saved locally; waiting for synchronization':'Download action accepted'); setEditing(null); qc.invalidateQueries({ queryKey: ['media-downloads', 'queue'] }); }, onError: (e: any) => showToast(e?.message || 'Failed to update download', 'error') });
  const start = useMutation({ mutationFn: startDownloadJob, onSuccess: () => { showToast(isTauriRuntime()?'Action saved locally; waiting for synchronization':'Download action accepted'); return qc.invalidateQueries({ queryKey: ['media-downloads', 'queue'] }); }, onError: (e: any) => showToast(e?.message || 'Failed to start download', 'error') });
  const remove = useMutation({ mutationFn: removeDownloadJob, onSuccess: () => { showToast(isTauriRuntime()?'Action saved locally; waiting for synchronization':'Download action accepted'); return qc.invalidateQueries({ queryKey: ['media-downloads', 'queue'] }); }, onError: (e: any) => showToast(e?.message || 'Failed to remove download', 'error') });

  const moveToMusic = useMutation({
    mutationFn: (job: DownloadJob) => moveDownloadToMusic(job.resource_id, job.resource_name,
      deviceState?.copies[job.resource_id]?.state === 'ready'),
    onSuccess: async added => {
      if (added) window.dispatchEvent(new Event('labos:music-library-updated'));
      showToast(added ? 'Audio added to your Music library on this PC' : 'This audio is already in your Music library');
      await qc.invalidateQueries({queryKey: ['media-downloads', 'pc-files']});
    },
    onError: (error: Error) => showToast(error.message || 'Unable to add this download to Music', 'error'),
  });

  const visibleJobs=jobs.isError?[]:(jobs.data||[]);
  const active = visibleJobs.filter(j => ['queued', 'scheduled', 'downloading', 'paused'].includes(j.status));
  const history = visibleJobs.filter(j => !active.includes(j));
  const completed = history.filter(j => j.status === 'completed');
  const failed = history.filter(j => j.status === 'failed');
  const availableTools = tools.data ? [tools.data.yt_dlp, tools.data.ffmpeg, tools.data.node].filter(Boolean).filter(t => t.available).length : 0;
  const formatBytes = (n?: number) => n == null ? '—' : n < 1024 * 1024 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
  const beginEdit = (j: DownloadJob) => { setEditing(j.id); setEditBase(j); setDraft({ quality: (downloadQualities.includes(j.quality as DownloadQuality) ? j.quality : '720p') as DownloadQuality, scheduled_for: toDateTimeLocal(j.scheduled_for), priority: j.priority || 0 }); };
  const saveJob = (j: DownloadJob) => change.mutate({ job: editBase||j, changes: { quality: draft.quality, scheduled_for: fromDateTimeLocal(draft.scheduled_for), priority: draft.priority, status: draft.scheduled_for ? 'scheduled' : 'queued' } });
  const refresh = () => manualRefresh.refresh(()=>qc.invalidateQueries({ queryKey: ['media-downloads'] }));


  const toolRows = tools.data ? [['yt-dlp', tools.data.yt_dlp], ['FFmpeg', tools.data.ffmpeg], ['Node.js', tools.data.node]] as const : [];
  const toolDetail = tools.data?.checked_at
    ? `${tools.data.cached ? 'Saved server check' : 'Server check'}: ${new Date(tools.data.checked_at).toLocaleString()}. This is not a live worker or PC file-availability check.`
    : 'Last known server tools, not tools installed on this PC. Connect and synchronize to obtain the first check.';
  return <div className="p-6 max-w-[1200px] mx-auto space-y-6">
    <header className="flex items-start justify-between gap-4">
      <div><div className="text-xs uppercase tracking-[0.16em] text-text-secondary">Media operations</div><h2 className="text-page-title font-ui font-semibold mt-1">Downloads</h2><p className="text-sm text-text-secondary mt-1 max-w-2xl">Saved media links appear here automatically. Choose video or audio only and set a schedule. Adding a link never starts a download.</p></div>
      <button onClick={refresh} disabled={manualRefresh.refreshing} className="shrink-0 flex items-center gap-2 px-3 py-2 border border-border rounded-sm text-sm hover:bg-surface-raised focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:opacity-50"><RefreshCw size={15} className={(manualRefresh.refreshing) ? 'animate-spin' : ''}/>Refresh</button>
    </header>

    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3"><Metric label="Queued" value={jobs.isError||jobs.isPending?'—':active.length} detail="Waiting or downloading"/><Metric label="Completed" value={jobs.isError||jobs.isPending?'—':completed.length} detail="Completed on server"/><Metric label="Needs attention" value={jobs.isError||jobs.isPending?'—':failed.length} detail="Failed downloads"/><Metric label="Media tools" value={tools.isError || tools.isPending ? '—' : `${availableTools}/3`} detail="Last checked on server"/></div>

    {isTauriRuntime()&&<aside role="status" className="border border-border rounded-md p-3 text-xs text-text-secondary">
      {snapshot.isError?`Unable to read the saved download snapshot: ${snapshot.error.message}`:snapshot.isPending?'Reading the saved download snapshot…':snapshot.data?.last_synced_at?`Local download snapshot from ${new Date(snapshot.data.last_synced_at).toLocaleString()}.`:'No complete server download snapshot has been synchronized yet.'}
      {(snapshot.isError||!snapshot.data?.snapshot_complete)&&' Queue totals are not verified.'} Queue, control and settings intentions are saved on this PC pending synchronization. Downloads execute on the server; completed there does not mean the file is available on this PC. PC status below describes the current resource copy, not a retained file for each historical job.
      {!!snapshot.data?.pending_removal_count&&` ${snapshot.data.pending_removal_count} history removal(s) awaiting synchronization; resource files are not deleted.`}
    </aside>}
    {form?<section className="bg-surface border border-border rounded-md p-4">
      <SectionHeader icon={<Settings2 size={17}/>} title="Download schedule" detail="Global defaults apply unless a queued job has its own schedule." action={<button onClick={() => save.mutate()} disabled={save.isPending} className="flex items-center gap-2 px-3 py-1.5 bg-accent text-bg rounded-sm text-sm hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:opacity-50"><Save size={15}/>{save.isPending ? 'Saving…' : 'Save settings'}</button>}/>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <label className="text-xs text-text-secondary">Mode<select aria-label="Download mode" value={form.mode} onChange={e => setForm({ ...form, mode: e.target.value as DownloadSettings['mode'] })} className={`mt-1 w-full ${controlClass}`}><option value="scheduled">Scheduled</option><option value="manual">Manual</option><option value="always">Always allowed</option></select></label>
        <label className="text-xs text-text-secondary">Start<input aria-label="Download window start" type="time" value={form.window_start} onChange={e => setForm({ ...form, window_start: e.target.value })} disabled={form.mode !== 'scheduled'} className={`mt-1 w-full ${controlClass}`}/></label>
        <label className="text-xs text-text-secondary">End<input aria-label="Download window end" type="time" value={form.window_end} onChange={e => setForm({ ...form, window_end: e.target.value })} disabled={form.mode !== 'scheduled'} className={`mt-1 w-full ${controlClass}`}/></label>
        <label className="text-xs text-text-secondary">Default format<select aria-label="Default download format" value={form.default_quality} onChange={e => setForm({ ...form, default_quality: e.target.value as DownloadQuality })} className={`mt-1 w-full ${controlClass}`}>{downloadQualities.map(q => <option key={q} value={q}>{downloadQualityLabel(q)}</option>)}</select></label>
        <label className="text-xs text-text-secondary">Concurrent<input aria-label="Concurrent downloads" type="number" min={1} max={3} value={form.concurrent_downloads} onChange={e => setForm({ ...form, concurrent_downloads: Math.max(1, Math.min(3, Number(e.target.value) || 1)) })} className={`mt-1 w-full ${controlClass}`}/></label>
      </div>
      <label className="flex items-center gap-2 mt-3 text-sm"><input type="checkbox" checked={form.enabled} onChange={e => setForm({ ...form, enabled: e.target.checked })} className="accent-accent"/>Enable download worker</label>
      {form.pending_sync&&<p role="status" className="text-xs text-status-warning mt-3">{form.sync_conflict?'Settings conflict — review it in Sync before reapplying.':'Settings saved locally, awaiting server acceptance. The worker still uses its last accepted settings.'}</p>}
    </section>:<section className="bg-surface border border-border rounded-md p-4"><h3 className="font-semibold">Download settings unavailable</h3><p className="text-sm text-text-secondary mt-2">{settings.isPending?'Loading local settings…':'Connect and synchronize to download settings, or check your access. Available queue entries remain visible.'}</p></section>}

    <section className="bg-surface border border-border rounded-md p-4">
      <SectionHeader icon={<CheckCircle2 size={17}/>} title="Download system" detail={toolDetail} action={manualRefresh.refreshing ? <span className="text-xs text-text-secondary">{isTauriRuntime()?'Reading saved check…':'Checking…'}</span> : undefined}/>
      {tools.isError ? <div className="rounded-sm border border-border bg-surface-raised p-3 text-sm text-text-secondary flex items-start gap-2"><AlertCircle size={16} className="mt-0.5 shrink-0"/>{tools.error.message || 'Unable to read the last server tool check.'} <button onClick={() => tools.refetch()} className="underline underline-offset-2 focus:outline-none focus:ring-2 focus:ring-accent/40 rounded-sm">Try again</button></div> : <div className="grid grid-cols-1 md:grid-cols-3 gap-2">{toolRows.map(([name, tool]) => <div key={name} className="rounded-sm border border-border bg-surface-raised p-3"><div className="flex items-center justify-between"><span className="text-sm font-medium">{name}</span>{tool.available ? <CheckCircle2 size={16}/> : <AlertCircle size={16}/>}</div><div className="text-xs text-text-secondary mt-1 break-all">{tool.available ? tool.path : tool.error || 'Unavailable'}</div></div>)}</div>}
    </section>

    <section>
      <SectionHeader icon={<CalendarClock size={17}/>} title="Awaiting schedule" detail="Media links saved in Resources, projects and notes appear here automatically." action={<span className="text-xs text-text-secondary">{intake.isError||intake.isPending?'—':waiting.length} links</span>}/>
      {intake.isError?<p role="alert" className="text-sm text-status-danger mb-4">Unable to read links awaiting scheduling: {intake.error.message}</p>:intake.isPending?<LoadingRows/>:waiting.length?<div className="space-y-2 mb-6">{waiting.map(resource=><DownloadIntake key={`${account?.accountId}:${account?.generation}:${resource.id}`} resource={resource} defaultQuality={form?.default_quality}/>)}</div>:<p className="text-sm text-text-secondary mb-6">No saved media links awaiting a schedule.</p>}
      {intake.data&&!intake.data.complete&&<p className="text-xs text-text-secondary mb-4">Showing links saved on this PC. Server queue completeness is not yet verified; scheduling checks for an existing request.</p>}
      <SectionHeader icon={<Download size={17}/>} title="Queue" detail={manualRefresh.refreshing ? 'Updating every few seconds' : 'Active and scheduled download work'} action={<span className="text-xs text-text-secondary">{jobs.isError||jobs.isPending?'—':active.length} active</span>}/>
      {jobs.isError ? <div className="border border-border bg-surface rounded-md p-6 text-center text-sm"><AlertCircle className="mx-auto mb-2 text-text-secondary" size={20}/><p>Unable to load the download queue.</p><button onClick={() => jobs.refetch()} className="mt-3 px-3 py-1.5 border border-border rounded-sm hover:bg-surface-raised focus:outline-none focus:ring-2 focus:ring-accent/40">Try again</button></div> : jobs.isPending ? <LoadingRows/> : active.length === 0 ? <div className="border border-dashed border-border rounded-md p-8 text-center text-sm text-text-secondary"><Download className="mx-auto mb-2 opacity-60" size={20}/><p>No downloads waiting.</p><p className="text-xs mt-1">Queued media will appear here when work is available.</p></div> : <div className="space-y-2">{active.map(j => <div key={j.id} className="bg-surface border border-border rounded-md p-3 hover:border-text-secondary/40 transition-colors">
<div className="flex gap-3 items-center"><DownloadResourcePreview job={j} resource={deviceState?.resources[j.resource_id]}/><div className="min-w-0 flex-1"><div className="text-sm font-medium truncate">{j.resource_name}</div><div className="text-xs text-text-secondary mt-1 flex flex-wrap gap-3"><span className="capitalize">{j.sync_state==='pending_sync'?(j.pending_action?`${j.pending_action} pending sync · last known: ${j.status}`:'Pending sync — not yet accepted'):j.sync_state==='conflict'?'Sync conflict — review required':`${j.status} on server`}</span><span>{downloadQualityLabel(j.quality)}</span>{j.scheduled_for && <span><Clock3 size={12} className="inline mr-1"/>{new Date(j.scheduled_for).toLocaleString()}</span>}</div><div className="h-1.5 bg-bg rounded-full overflow-hidden mt-2" role="progressbar" aria-label={`Download progress for ${j.resource_name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Number(j.progress) || 0}><div className="h-full bg-accent" style={{ width: `${Number(j.progress) || 0}%` }}/></div></div><div className="flex gap-1 shrink-0">{j.status === 'downloading' ? <button aria-label="Pause download" title="Pause" onClick={() => change.mutate({ job: j, changes: { status: 'paused' } })} disabled={change.isPending || j.sync_state==='pending_sync' || j.sync_state==='conflict'} className={iconButtonClass}><Pause size={15}/></button> : j.status === 'paused' ? <button aria-label="Resume download" title="Resume" onClick={() => start.mutate(j)} disabled={change.isPending || j.sync_state==='pending_sync' || j.sync_state==='conflict'} className={iconButtonClass}><Play size={15}/></button> : form?.mode === 'manual' && <button aria-label="Start download now" title="Start now" onClick={() => start.mutate(j)} disabled={start.isPending || j.sync_state==='pending_sync' || j.sync_state==='conflict'} className={iconButtonClass}><Play size={15}/></button>}<button aria-label="Schedule or edit download" title="Schedule / edit" onClick={() => beginEdit(j)} disabled={j.sync_state==='pending_sync'||j.sync_state==='conflict'} className={iconButtonClass}><CalendarClock size={15}/></button><button aria-label="Cancel download" title="Cancel" onClick={() => change.mutate({ job: j, changes: { status: 'cancelled' } })} disabled={change.isPending || j.sync_state==='pending_sync' || j.sync_state==='conflict'} className={iconButtonClass}><X size={15}/></button></div></div>
        {editing === j.id && <div className="mt-3 pt-3 border-t border-border grid grid-cols-1 md:grid-cols-4 gap-2"><label className="text-xs text-text-secondary">Format<select value={draft.quality} onChange={e => setDraft({ ...draft, quality: e.target.value as DownloadQuality })} className={`mt-1 w-full ${controlClass}`}>{downloadQualities.map(q => <option key={q} value={q}>{downloadQualityLabel(q)}</option>)}</select></label><label className="text-xs text-text-secondary md:col-span-2">Schedule<input type="datetime-local" value={draft.scheduled_for} onChange={e => setDraft({ ...draft, scheduled_for: e.target.value })} className={`mt-1 w-full ${controlClass}`}/></label><label className="text-xs text-text-secondary">Priority<input type="number" min={-100} max={100} value={draft.priority} onChange={e => setDraft({ ...draft, priority: Number(e.target.value) || 0 })} className={`mt-1 w-full ${controlClass}`}/></label><div className="md:col-span-4 flex gap-2 justify-end"><button onClick={() => setEditing(null)} className="px-3 py-1.5 border border-border rounded-sm text-sm hover:bg-surface-raised focus:outline-none focus:ring-2 focus:ring-accent/40">Cancel</button><button onClick={() => saveJob(j)} disabled={change.isPending} className="px-3 py-1.5 bg-accent text-bg rounded-sm text-sm focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:opacity-50">{change.isPending ? 'Saving…' : 'Save job'}</button></div></div>}
      </div>)}</div>}
    </section>

    <section>
      <SectionHeader icon={<HardDrive size={17}/>} title="History" detail="Completed, failed, and cancelled downloads" action={<span className="text-xs text-text-secondary">{jobs.isError||jobs.isPending?'—':completed.length} completed · {jobs.isError||jobs.isPending?'—':history.length} total</span>}/>
      {jobs.isError||jobs.isPending?<p className="text-sm text-text-secondary">Download history is unavailable; this is not an empty history.</p>:history.length === 0 ? <div className="border border-dashed border-border rounded-md p-8 text-center text-sm text-text-secondary"><HardDrive className="mx-auto mb-2 opacity-60" size={20}/><p>No download history yet.</p><p className="text-xs mt-1">Finished jobs will appear here for retry or cleanup.</p></div> : <div className="space-y-2">{history.map(j => <div key={j.id} className="bg-surface border border-border rounded-md p-3 flex items-center gap-3 hover:border-text-secondary/40 transition-colors"><DownloadResourcePreview job={j} resource={deviceState?.resources[j.resource_id]}/><div className="flex-1 min-w-0"><div className="text-sm font-medium truncate">{j.resource_name}</div><div className="text-xs text-text-secondary mt-1 capitalize">{j.pending_action?`${j.pending_action} ${j.sync_state==='conflict'?'conflict':'pending sync'} · `:''}{j.status} on server · {downloadQualityLabel(j.quality)} · {formatBytes(j.local_media_size_bytes || j.total_bytes)}{j.error_message ? ` · ${j.error_message}` : ''}</div>{isTauriRuntime()&&<div className="text-xs text-text-secondary mt-1">{downloadDeviceLabel(deviceState,j.resource_id)}</div>}</div>{isTauriRuntime() && j.status === 'completed' && j.quality === 'audio' && <button type="button"
        onClick={() => moveToMusic.mutate(j)} disabled={moveToMusic.isPending}
        className="flex shrink-0 items-center gap-2 rounded-sm border border-border px-2.5 py-2 text-xs hover:bg-surface-raised disabled:opacity-50"
        title="Add the audio to this PC’s Music library. Keep the shared download.">
        <Music2 size={15} aria-hidden="true"/>{moveToMusic.isPending && moveToMusic.variables.id === j.id ? 'Adding…' : 'Move to Music'}
      </button>}{j.status === 'failed' && <button onClick={() => start.mutate(j)} disabled={start.isPending||j.sync_state==='pending_sync'||j.sync_state==='conflict'} className={iconButtonClass} title="Retry" aria-label="Retry download"><Play size={15}/></button>}<button onClick={() => remove.mutate(j)} disabled={remove.isPending||j.sync_state==='pending_sync'||j.sync_state==='conflict'} className={iconButtonClass} title="Remove" aria-label="Remove download"><Trash2 size={15}/></button></div>)}</div>}
    </section>
  </div>;
}
