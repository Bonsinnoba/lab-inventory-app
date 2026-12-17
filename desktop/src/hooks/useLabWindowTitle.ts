import { useEffect } from 'react';
import { DEFAULT_LAB_NAME } from '../api/lab-identity';
import { isTauriRuntime } from '../lib/runtime';

let nativeTitle: Promise<string> | undefined;

export function useLabWindowTitle(labName: string) {
  useEffect(() => {
    const title = labName === DEFAULT_LAB_NAME ? undefined : `${labName} — LabOS`;
    const original = document.title;
    if (title) document.title = title;
    let active = true;
    if (isTauriRuntime()) {
      void import('@tauri-apps/api/window').then(async ({ appWindow }) => {
        nativeTitle ??= appWindow.title();
        const originalNativeTitle = await nativeTitle;
        if (active) await appWindow.setTitle(title ?? originalNativeTitle);
      }).catch(() => undefined);
    }
    return () => {
      active = false;
      document.title = original;
    };
  }, [labName]);
}
