import { captureAccountSession, isAccountSessionCurrent } from './auth';
import { changeDeviceResourceCopy } from './resource-replication';
import { localFileUrl, refreshLocalFileAccess } from './resource-uploads';
import { insertMusic, musicContentId } from '../lib/musicLibrary';

const CHUNK = 4 * 1024 * 1024;
const MAX_AUDIO = 500 * 1024 * 1024;

export async function moveDownloadToMusic(id: string, title: string, ready: boolean): Promise<boolean> {
  const session = captureAccountSession();
  const check = () => {
    if (!session || !isAccountSessionCurrent(session)) throw new Error('Account changed while importing audio');
  };
  check();
  if (!ready) await changeDeviceResourceCopy(id, 'restore');
  await refreshLocalFileAccess({reuseInFlight:true});
  check();
  const url = localFileUrl(id);
  if (!url) throw new Error('A verified audio copy is required on this PC');

  const target = new URL(url);
  const parts: Blob[] = [];
  let size: number | undefined;
  let revision: string | undefined;
  for (let start = 0; size === undefined || start < size; start += CHUNK) {
    check();
    const response = await fetch(target, {
      headers: {Range: `bytes=${start}-${start + CHUNK - 1}`}, cache: 'no-store', redirect: 'error',
    });
    check();
    const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('Content-Range') || '');
    const token = response.headers.get('X-LabOS-File-Revision');
    if (response.status !== 206 || response.headers.get('Content-Type') !== 'audio/mpeg' || !range || !token || !/^[a-f0-9]{64}$/.test(token)) {
      throw new Error('LabOS could not read a verified MP3 copy on this PC');
    }
    const total = Number(range[3]);
    const length = Math.min(CHUNK, total - start);
    if (!Number.isSafeInteger(total) || total <= start || total > MAX_AUDIO || Number(range[1]) !== start ||
        Number(range[2]) !== start + length - 1 || Number(response.headers.get('Content-Length')) !== length ||
        (size !== undefined && total !== size) || (revision && token !== revision)) {
      throw new Error('The audio copy is too large or changed during import');
    }
    size = total;
    revision = token;
    target.searchParams.set('revision', revision);
    const part = await response.blob();
    if (part.size !== length) throw new Error('The audio copy is incomplete');
    parts.push(part);
  }

  const blob = new Blob(parts, {type: 'audio/mpeg'});
  const contentId = await musicContentId(blob);
  check();
  const name = title.replace(/\.mp3$/i, '').trim() || 'Downloaded audio';
  await insertMusic({id:crypto.randomUUID(), name:`${name}.mp3`, title:name, blob, contentId, addedAt:Date.now()}, check);
  return true;
}
