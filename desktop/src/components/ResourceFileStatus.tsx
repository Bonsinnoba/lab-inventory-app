import type {Resource} from '../api/resources';
import {isTauriRuntime} from '../lib/runtime';

export default function ResourceFileStatus({resource:r}:{resource:Resource}){
  if(!isTauriRuntime()||!(r.kind==='file'||r.local_media_filename))return null;
  const copy=r.local_copy;
  const message=copy?.state==='released'?'Online only':r.local_file_available?'LOCAL':copy?.error?'ERROR':
    copy?.state==='copying'&&copy.size_bytes?`${Math.floor(copy.verified_bytes/copy.size_bytes*100)}%`:
    copy?.state==='copying'?'COPYING':'NOT VERIFIED';
  return <span className={`ui-badge ${r.local_file_available?'ui-badge-ok':copy?.error?'ui-badge-warn':''}`} title={r.local_file_available?'Verified file available on this PC':copy?.error||message}>{message}</span>;
}
