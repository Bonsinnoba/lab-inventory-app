import { invoke } from '@tauri-apps/api/tauri';
import { isTauriRuntime } from '../lib/runtime';

const STORAGE_KEY = 'labos.local-containers.preferences.v1';

export type LocalContainerPolicy = 'stop-after-first-sync' | 'keep-until-exit';
export type LocalContainerPreferences = {
  enabled: boolean;
  policy: LocalContainerPolicy;
  projectRoot: string;
};
export type LocalContainerStatus = {
  state: 'disabled' | 'starting' | 'checking' | 'running' | 'stopped' | 'error';
  message: string;
};

const defaults: LocalContainerPreferences = {
  enabled: false,
  policy: 'keep-until-exit',
  projectRoot: '',
};

export function readLocalContainerPreferences(): LocalContainerPreferences {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!value || typeof value !== 'object') return { ...defaults };
    return {
      enabled: value.enabled === true,
      policy: value.policy === 'stop-after-first-sync' ? 'stop-after-first-sync' : 'keep-until-exit',
      projectRoot: typeof value.projectRoot === 'string' ? value.projectRoot : '',
    };
  } catch {
    return { ...defaults };
  }
}

export function writeLocalContainerPreferences(value: LocalContainerPreferences): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); } catch { /* local preference is optional */ }
}

export async function startLocalContainers(projectRoot: string, apiPort: number): Promise<{ started_by_app: boolean }> {
  if (!isTauriRuntime()) throw new Error('Local containers are available in the desktop app only.');
  const result = await invoke<{ started_by_app: boolean }>('start_local_containers', { projectRoot, apiPort });
  return result;
}

export async function stopLocalContainers(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return invoke<boolean>('stop_local_containers');
}

export async function waitForLocalApi(isReachable: () => Promise<boolean>, timeoutMs = 300_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isReachable()) return;
    await new Promise(resolve => window.setTimeout(resolve, 2000));
  }
  throw new Error('The LabOS API did not become healthy in time. Check Docker Desktop and retry.');
}
