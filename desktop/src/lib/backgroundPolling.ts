import { useSyncExternalStore } from 'react';

const storageKey = 'labos-pause-background-polling';
const changeEvent = 'labos:background-polling-changed';
let fallbackValue = false;

function snapshot() {
  try { return localStorage.getItem(storageKey) === 'true'; }
  catch { return fallbackValue; }
}

function subscribe(listener: () => void) {
  window.addEventListener(changeEvent, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(changeEvent, listener);
    window.removeEventListener('storage', listener);
  };
}

export function useBackgroundPollingPaused() {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}

export function setBackgroundPollingPaused(paused: boolean) {
  fallbackValue = paused;
  try { localStorage.setItem(storageKey, String(paused)); }
  catch { /* Keep the choice for this window if persistent storage is unavailable. */ }
  window.dispatchEvent(new Event(changeEvent));
}
