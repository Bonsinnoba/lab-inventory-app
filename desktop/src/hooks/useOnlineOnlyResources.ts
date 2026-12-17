import { useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { isSyncServerReachable } from '../api/sync-health';
import { getToken } from '../api/auth';
import { useBackgroundPollingPaused } from '../lib/backgroundPolling';

const key = 'labos-hide-online-only-resources';
const event = 'labos:online-only-preference-updated';
const subscribe = (listener: () => void) => {
  window.addEventListener(event, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(event, listener);
    window.removeEventListener('storage', listener);
  };
};
const hidden = () => {
  try { return localStorage.getItem(key) === 'true'; } catch { return false; }
};
const browserOnline = () => navigator.onLine;
const subscribeConnection = (listener: () => void) => {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
};

export function useHideOnlineOnlyResources() {
  return useSyncExternalStore(subscribe, hidden);
}

export function setHideOnlineOnlyResources(value: boolean) {
  localStorage.setItem(key, String(value));
  window.dispatchEvent(new Event(event));
}

export function useResourceServerReachable(enabled: boolean) {
  const online = useSyncExternalStore(subscribeConnection, browserOnline);
  const pollingPaused = useBackgroundPollingPaused();
  const token = getToken();
  const connected = !!token && !token.startsWith('local:');
  const { data } = useQuery({
    queryKey: ['resource-server-reachable'],
    queryFn: isSyncServerReachable,
    enabled: enabled && connected && online,
    staleTime: 10_000,
    refetchInterval: pollingPaused ? false : 15_000,
    refetchOnReconnect: !pollingPaused,
    refetchOnWindowFocus: !pollingPaused,
    retry: false,
  });
  return connected && online && data === true;
}
