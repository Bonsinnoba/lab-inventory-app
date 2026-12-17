import { useQuery } from '@tanstack/react-query';
import { API_BASE } from '../lib/config';
import { captureAccountSession, isAccountSessionCurrent } from './auth';
import { apiFetch, getApiErrorMessage } from './http';
import { isTauriRuntime } from '../lib/runtime';

export const DEFAULT_LAB_NAME = 'LabOS';
export type LabIdentity = { name: string; version: number };
export const labIdentityKey = (accountId?: string) => ['lab-identity', API_BASE, accountId] as const;
const cacheKey = (accountId: string) => `labos.lab-name:${API_BASE}:${accountId}`;
export const localLabNameKey = (accountId?: string) => ['local-lab-name', API_BASE, accountId] as const;
const localNameStorageKey = (accountId: string) => `labos.local-lab-name:${API_BASE}:${accountId}`;

function readLocalLabName(accountId?: string): string | null {
  if (!accountId || !isTauriRuntime()) return null;
  try { return localStorage.getItem(localNameStorageKey(accountId)); }
  catch { return null; }
}

export function saveLocalLabName(accountId: string, value: string | null): string | null {
  if (!isTauriRuntime() || captureAccountSession()?.accountId !== accountId) {
    throw new Error('Sign in to this desktop workspace to save its name.');
  }
  const key = localNameStorageKey(accountId);
  if (value === null) {
    localStorage.removeItem(key);
    return null;
  }
  const name = value.trim();
  if (!name || name.length > 80) throw new Error('Enter a lab name between 1 and 80 characters.');
  localStorage.setItem(key, name);
  return name;
}

export function useLocalLabName(accountId?: string) {
  return useQuery({
    queryKey: localLabNameKey(accountId),
    queryFn: () => readLocalLabName(accountId),
    initialData: () => readLocalLabName(accountId),
    staleTime: Infinity,
    networkMode: 'always',
  }).data;
}

export function hasOnlineLabSession(accountId?: string): boolean {
  const session = captureAccountSession();
  return !!session && session.accountId === accountId && !session.token.startsWith('local:');
}

export function cachedLabName(accountId?: string): string {
  if (!accountId) return DEFAULT_LAB_NAME;
  try { return localStorage.getItem(cacheKey(accountId)) || DEFAULT_LAB_NAME; }
  catch { return DEFAULT_LAB_NAME; }
}

export async function requestLabIdentity(accountId: string, change?: LabIdentity, signal?: AbortSignal): Promise<LabIdentity> {
  const session = captureAccountSession();
  if (!session || session.accountId !== accountId || session.token.startsWith('local:')) {
    throw new Error('Sign in online to manage the lab name.');
  }
  const response = await apiFetch('/lab-identity', {
    method: change ? 'PUT' : 'GET', body: change ? JSON.stringify(change) : undefined, cache: 'no-store', signal,
  }, { timeoutMs: 5000 });
  if (!response.ok) throw new Error(await getApiErrorMessage(response, 'Lab name is unavailable'));
  const identity: LabIdentity = await response.json();
  if (typeof identity?.name !== 'string' || !Number.isSafeInteger(identity.version)) throw new Error('Invalid lab identity response.');
  if (signal?.aborted || !isAccountSessionCurrent(session)) throw new Error('The lab session changed.');
  try { localStorage.setItem(cacheKey(accountId), identity.name); } catch { /* The live lab name remains available. */ }
  return identity;
}

export function useLabIdentity(accountId?: string, pollingPaused = false) {
  return useQuery({
    queryKey: labIdentityKey(accountId),
    enabled: hasOnlineLabSession(accountId),
    queryFn: ({ signal }) => requestLabIdentity(accountId!, undefined, signal),
    staleTime: 60_000,
    refetchInterval: pollingPaused ? false : 60_000,
    refetchOnReconnect: !pollingPaused,
    refetchOnWindowFocus: !pollingPaused,
    retry: false,
  });
}
