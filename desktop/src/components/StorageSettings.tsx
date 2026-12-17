import ProjectCopyRetention from './ProjectCopyRetention';
import DeviceCopyStorage from './DeviceCopyStorage';
import { captureAccountSession } from '../api/auth';
import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/tauri';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/http';
import { isTauriRuntime } from '../lib/runtime';
import { useBackgroundPollingPaused } from '../lib/backgroundPolling';

type Metrics = {
  cpu_percent: number | null;
  disk_available_bytes: number | null;
  disk_total_bytes: number | null;
};
type Sample = Metrics & {
  sampled_at: string | number;
  storage_pressure?: 'normal' | 'low' | 'unknown';
  reserve_bytes?: number;
  compressed_export_running?: boolean;
  previews_running?: number;
};
type Inventory = {
  sampled_at: string;
  stale: boolean;
  database_bytes: number | null;
  current_file_bytes: number | null;
  downloaded_media_bytes: number | null;
  historical_version_bytes: number | null;
  unpublished_upload_expected_bytes: number | null;
  preview_bytes?: number | null;
  temporary_upload_bytes?: number | null;
  backup_archive_bytes?: number | null;
  partial?: boolean;
  unknown_size_records: number | null;
  downloading: number | null;
  waiting: number | null;
  paused: number | null;
};

function formatSize(bytes: number | null) {
  if (bytes === null) return 'Unavailable';
  const unit = bytes >= 1024 ** 3 ? 3 : bytes >= 1024 ** 2 ? 2 : bytes >= 1024 ? 1 : 0;
  return `${(bytes / 1024 ** unit).toLocaleString(undefined, { maximumFractionDigits: 1 })} ${['B', 'KiB', 'MiB', 'GiB'][unit]}`;
}

const storageLabels = [
  ['database_bytes', 'PostgreSQL database'],
  ['current_file_bytes', 'Current resource files'],
  ['downloaded_media_bytes', 'Downloaded media'],
  ['historical_version_bytes', 'Historical file versions'],
  ['unpublished_upload_expected_bytes', 'Expected size of unpublished uploads'],
  ['preview_bytes', 'Video previews on disk'],
  ['temporary_upload_bytes', 'Incoming upload files on disk'],
  ['backup_archive_bytes', 'Database archives in configured backup folder'],
] as const;

function ServerStorageInventory({ accountId }: { accountId?: string }) {
  const { data, isFetching, isError, refetch } = useQuery<Inventory>({
    queryKey: ['server-storage-inventory', accountId],
    queryFn: async ({ signal }) => {
      const response = await apiFetch('/system/storage-inventory', { signal });
      if (!response.ok) throw new Error('Server inventory is unavailable');
      return response.json();
    },
    enabled: false,
    gcTime: 0,
    retry: false,
  });
  return <section className="mt-5 space-y-3 border-t border-border pt-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="font-medium">Server storage inventory</h4>
      <button type="button" disabled={isFetching} onClick={() => void refetch()}
        className="rounded border border-border px-3 py-2 text-sm disabled:opacity-50">
        {isFetching ? 'Reading…' : data ? 'Refresh inventory' : 'Read inventory'}
      </button>
    </div>
    {(isError || data?.stale) && <p role="status" className="text-sm text-text-secondary">
      {data ? 'Refresh unavailable. Showing the last completed inventory.' : 'Server inventory is unavailable.'}
    </p>}
    {data && <>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        {storageLabels.map(([key, label]) => <div key={key} className="flex justify-between gap-2 rounded border border-border p-2">
          <dt>{label}</dt><dd>{formatSize(data[key] ?? null)}</dd>
        </div>)}
      </dl>
      <p className="text-sm">Download jobs · {data.downloading ?? 'Unknown'} running · {data.waiting ?? 'Unknown'} waiting · {data.paused ?? 'Unknown'} paused</p>
      {Boolean(data.unknown_size_records) && <p className="text-sm text-text-secondary">{data.unknown_size_records} records have no stored size.</p>}
      {data.partial && <p role="status" className="text-sm text-text-secondary">The file scan was incomplete. Measured file sizes may be lower bounds.</p>}
      <p className="text-xs text-text-secondary">
        Recorded sizes can share file bytes. Disk readings cover the named LabOS folders. PostgreSQL measures its own data separately. Sampled {new Date(data.sampled_at).toLocaleString()}.
      </p>
    </>}
  </section>;
}

function StorageCard({ server, accountId }: { server: boolean; accountId?: string }) {
  const pollingPaused=useBackgroundPollingPaused();
  const [trend, setTrend] = useState<number[]>([]);
  const title = server ? 'Lab server' : 'This PC';
  const { data, isError, isPending } = useQuery<Sample>({
    queryKey: ['storage-status', server ? 'server' : 'pc', accountId],
    queryFn: async ({ signal }) => {
      if (server) {
        const response = await apiFetch('/system/storage-status', { signal });
        if (!response.ok) throw new Error('Server readings are unavailable');
        return response.json();
      }
      const { sampled_at_ms, ...metrics } = await invoke<Metrics & { sampled_at_ms: number }>('local_storage_status');
      return { ...metrics, sampled_at: sampled_at_ms };
    },
    refetchInterval: pollingPaused ? false : 5000,
    refetchOnReconnect: !pollingPaused,
    refetchOnWindowFocus: !pollingPaused,
    staleTime: 5000,
    gcTime: 0,
    retry: false,
  });
  useEffect(() => {
    if (data?.cpu_percent != null) {
      const cpu = data.cpu_percent;
      setTrend(values => [...values.slice(-11), cpu]);
    }
  }, [data]);

  return (
    <article className="rounded-lg border border-border bg-bg p-4">
      <h4 className="font-medium">{title}</h4>
      <p className="mt-1 text-sm text-text-secondary">
        {server ? 'CPU visible to the server and capacity of its resource volume.' : 'Windows CPU and capacity of the LabOS data volume.'}
      </p>
      {isError && <p role="status" className="mt-2 text-sm text-text-secondary">
        {data ? 'Refresh failed. Showing the last available reading.' : 'Readings are unavailable.'}
      </p>}
      {isPending && <p className="mt-2 text-sm text-text-secondary">Reading storage state…</p>}
      {data && <>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex justify-between gap-3"><dt>CPU</dt><dd>{data.cpu_percent === null ? 'Awaiting a CPU sample' : `${data.cpu_percent}%`}</dd></div>
          <div className="flex justify-between gap-3"><dt>Available space</dt><dd>{formatSize(data.disk_available_bytes)}</dd></div>
          <div className="flex justify-between gap-3"><dt>Volume capacity</dt><dd>{formatSize(data.disk_total_bytes)}</dd></div>
        </dl>
        {server && data.storage_pressure && data.storage_pressure !== 'normal' &&
          <p role="status" className="mt-2 text-sm text-text-secondary">
            {data.storage_pressure === 'low'
              ? `New server downloads and previews are paused below ${formatSize(data.reserve_bytes ?? null)} available.`
              : 'New server downloads and previews are paused until storage can be checked.'}
          </p>}
        {server && data.previews_running !== undefined && <p className="mt-2 text-sm">
          {data.previews_running} previews running · Compressed export {data.compressed_export_running ? 'running' : 'idle'}
        </p>}
        {trend.length > 0 && <div className="mt-3 flex h-8 items-end gap-1"
          role="img" aria-label={`Recent CPU samples, oldest first: ${trend.join('%, ')}%`}>
          {trend.map((sample, index) => <span key={index} className="w-2 rounded-sm bg-accent"
            style={{ height: `${Math.max(4, sample)}%` }} title={`${sample}%`} />)}
        </div>}
        <p className="mt-2 text-xs text-text-secondary">Last sampled {new Date(data.sampled_at).toLocaleTimeString()}</p>
      </>}
    </article>
  );
}

export default function StorageSettings({ admin, accountId }: { admin: boolean; accountId?: string }) {
  const native = isTauriRuntime();
  if (!native && !admin) return null;
  return (
    <section id="storage" className="scroll-mt-6 rounded-md border border-border bg-surface p-6">
      <h3 className="font-semibold">Storage and CPU</h3>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {native && <StorageCard key={`pc-${accountId}`} server={false} accountId={accountId} />}
        {admin && <StorageCard key={`server-${accountId}`} server accountId={accountId} />}
      </div>
      {admin && <>
        <ServerStorageInventory key={accountId} accountId={accountId} />
        <ProjectCopyRetention key={`server-${captureAccountSession()?.generation}`} server />
      </>}
      {native && <div className="mt-4">
        <h4 className="mb-2 font-medium">Device resource copies</h4>
        <DeviceCopyStorage key={captureAccountSession()?.generation} />
        <ProjectCopyRetention key={captureAccountSession()?.generation} />
      </div>}
    </section>
  );
}
