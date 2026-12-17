import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { cachedLabName, hasOnlineLabSession, labIdentityKey, localLabNameKey, requestLabIdentity, saveLocalLabName, useLabIdentity, useLocalLabName } from '../api/lab-identity';
import type { LabIdentity } from '../api/lab-identity';
import { isTauriRuntime } from '../lib/runtime';
import { useBackgroundPollingPaused } from '../lib/backgroundPolling';

export default function LabIdentitySettings({ accountId }: { accountId: string }) {
  const identity = useLabIdentity(accountId, useBackgroundPollingPaused());
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<LabIdentity>();
  const localName = useLocalLabName(accountId);
  const [localDraft, setLocalDraft] = useState<string>();
  const [localStatus, setLocalStatus] = useState<{ text: string; error?: boolean }>();
  const onlineSession = hasOnlineLabSession(accountId);
  const current = identity.data;
  const sharedEditable = onlineSession && !!current && !identity.isError && identity.fetchStatus !== 'paused';
  const changed = !!draft && !!current && draft.version !== current.version;
  const save = useMutation({
    mutationFn: async (value: LabIdentity) => {
      await queryClient.cancelQueries({ queryKey: labIdentityKey(accountId), exact: true });
      return requestLabIdentity(accountId, { ...value, name: value.name.trim() });
    },
    onSuccess: async saved => {
      await queryClient.cancelQueries({ queryKey: labIdentityKey(accountId), exact: true });
      queryClient.setQueryData(labIdentityKey(accountId), saved);
      setDraft(undefined);
    },
    onError: () => { void identity.refetch(); },
    networkMode: 'always',
  });
  const name = draft?.name ?? current?.name ?? cachedLabName(accountId);
  const sharedName = current?.name ?? cachedLabName(accountId);
  const localValue = localDraft ?? localName ?? sharedName;
  const saveDisplayName = (value: string | null) => {
    try {
      const saved = saveLocalLabName(accountId, value);
      queryClient.setQueryData(localLabNameKey(accountId), saved);
      setLocalDraft(undefined);
      setLocalStatus({ text: saved ? 'Lab name saved on this PC.' : 'This PC is using the shared lab name.' });
    } catch (error) {
      setLocalStatus({ text: error instanceof Error ? error.message : 'Unable to save the lab name on this PC.', error: true });
    }
  };

  return (
    <section id="laboratory" className="scroll-mt-6 rounded-md border border-border bg-surface p-5 md:p-6">
      <h3 className="font-semibold">Laboratory</h3>
      {isTauriRuntime() && <form className="mt-4 max-w-lg space-y-2" onSubmit={event => {
        event.preventDefault();
        saveDisplayName(localValue);
      }}>
        <label className="block text-sm">Lab name on this PC
          <input className="mt-1 block w-full rounded-sm border border-border bg-bg px-3 py-2 text-text-primary"
            value={localValue} required maxLength={80}
            onChange={event => { setLocalDraft(event.target.value); setLocalStatus(undefined); }} />
        </label>
        <p className="text-xs text-text-secondary">Works offline and sets the name shown on this PC.</p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" className="ui-button ui-button-sm ui-button-primary disabled:opacity-50"
            disabled={!localValue.trim() || localValue.trim() === (localName ?? sharedName)}>Save on this PC</button>
          {localName && <button type="button" className="ui-button ui-button-sm" onClick={() => saveDisplayName(null)}>Use shared name</button>}
        </div>
        {localStatus && <p role={localStatus.error ? 'alert' : 'status'}
          className={`text-sm ${localStatus.error ? 'text-status-danger' : 'text-text-secondary'}`}>{localStatus.text}</p>}
      </form>}
      <form className="mt-4 max-w-lg space-y-3" onSubmit={event => {
        event.preventDefault();
        if (draft && sharedEditable && !changed && !save.isPending) save.mutate(draft);
      }}>
        <label className="block text-sm">Shared lab name
          <input className="mt-1 block w-full rounded-sm border border-border bg-bg px-3 py-2 text-text-primary" required maxLength={80}
            value={name} readOnly={!sharedEditable || save.isPending}
            onChange={event => {
              save.reset();
              if (current) setDraft({ version: draft?.version ?? current.version, name: event.target.value });
            }} />
        </label>
        {changed && draft && current && <p role="status" className="text-sm text-text-secondary">
          The current name is <strong>{current.name}</strong>.{' '}
          <button type="button" className="text-accent underline" onClick={() => { save.reset(); setDraft({ ...draft, version: current.version }); }}>Keep my edit and use this version</button>
        </p>}
        {!onlineSession && <p className="text-sm text-text-secondary">Sign in to the server to change the name for everyone.</p>}
        {onlineSession && (identity.isError || identity.fetchStatus === 'paused') && <p role="status" className="text-sm text-text-secondary">Reconnect to the server to change the shared name.{' '}
          <button type="button" className="text-accent underline" onClick={() => void identity.refetch()}>Try again</button>
        </p>}
        {save.error && <p role="alert" className="text-sm text-status-danger">{save.error.message}</p>}
        {save.isSuccess && <p role="status" className="text-sm text-status-ok">Lab name saved.</p>}
        <button type="submit" disabled={!sharedEditable || !draft?.name.trim() || draft.name.trim() === current?.name || changed || save.isPending}
          className="ui-button ui-button-sm ui-button-primary disabled:opacity-50">{save.isPending ? 'Saving…' : 'Save shared name'}</button>
      </form>
    </section>
  );
}
