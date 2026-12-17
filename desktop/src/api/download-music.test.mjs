import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const code = ts.transpileModule(readFileSync(new URL('./download-music.ts', import.meta.url), 'utf8'), {
  compilerOptions: {module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022},
}).outputText;

function fixture({secondRevision = 'a'.repeat(64), mime = 'audio/mpeg', duplicate = false} = {}) {
  const exports = {}, calls = [], imports = [];
  const first = new Blob([new Uint8Array(4 * 1024 * 1024)]), last = new Blob(['end']);
  const size = first.size + last.size;
  vm.runInNewContext(code, {exports, URL, Blob, crypto, fetch: async (url, options) => {
    const range = options.headers.Range;
    calls.push([range,url.searchParams.get('revision')]);
    const head = range.startsWith('bytes=0-');
    const part = head ? first : last;
    return new Response(part, {status:206, headers:{
      'Content-Type':mime, 'Content-Length':String(part.size),
      'Content-Range':head ? `bytes 0-${first.size - 1}/${size}` : `bytes ${first.size}-${size - 1}/${size}`,
      'X-LabOS-File-Revision':head ? 'a'.repeat(64) : secondRevision,
    }});
  }, require: path => {
    if (path === './auth') return {captureAccountSession:()=>({accountId:'account'}),isAccountSessionCurrent:()=>true};
    if (path === './resource-uploads') return {refreshLocalFileAccess:async()=>{},localFileUrl:()=> 'http://labos-file.localhost/verified.fixture'};
    if (path === './resource-replication') return {changeDeviceResourceCopy:async (...args)=>calls.push(args)};
    if (path === '../lib/musicLibrary') return {
      musicContentId:async blob=>String(blob.size), insertMusic:async (track,check)=>{check();imports.push(track);return !duplicate;},
    };
    throw Error(path);
  }});
  return {move:exports.moveDownloadToMusic, imports, calls, size};
}

test('Move to Music restores pending audio and imports the exact, pinned MP3', async () => {
  const f = fixture();
  assert.equal(await f.move('resource', 'Demo song', false), true);
  assert.deepEqual(f.calls, [['resource','restore'],['bytes=0-4194303',null],['bytes=4194304-8388607','a'.repeat(64)]]);
  assert.equal(f.imports[0].name,'Demo song.mp3');
  assert.equal(f.imports[0].blob.size,f.size);
  assert.equal(f.imports[0].blob.type,'audio/mpeg');
});

test('Move to Music never inserts video or a copy assembled from different revisions', async () => {
  for (const f of [fixture({mime:'video/mp4'}), fixture({secondRevision:'b'.repeat(64)})]) {
    await assert.rejects(f.move('resource', 'Demo song', true));
    assert.equal(f.imports.length,0);
  }
});

test('already available audio can be imported offline and reports a duplicate', async () => {
  const f = fixture({duplicate:true});
  assert.equal(await f.move('resource', 'Demo song.mp3', true), false);
  assert.equal(f.calls.length,2);
  assert.equal(f.imports[0].name,'Demo song.mp3');
});
