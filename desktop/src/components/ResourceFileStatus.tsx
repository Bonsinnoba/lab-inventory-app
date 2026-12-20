import type {Resource} from '../api/resources';
import {isTauriRuntime} from '../lib/runtime';

export default function ResourceFileStatus({resource:r}:{resource:Resource}){
  if(!isTauriRuntime()||!(r.kind==='file'||r.local_media_filename))return null;
  const copy=r.local_copy;
  const message=copy?.state==='released'?'Online only':r.local_file_available?'On this PC':copy?.error?'Problem':
    copy?.state==='copying'&&copy.size_bytes?`Copying ${Math.floor(copy.verified_bytes/copy.size_bytes*100)}%`:
    copy?.state==='copying'?'Copying':'Not checked yet';
  const title=copy?.state==='released'?'Available when connected':r.local_file_available?'Verified copy saved on this PC':
    copy?.error||(copy?.state==='copying'?'Copy in progress':'Not yet verified on this PC');
  return <span className={`ui-badge ${r.local_file_available?'ui-badge-ok':copy?.error?'ui-badge-warn':''}`} title={title}>{message}</span>;
}
