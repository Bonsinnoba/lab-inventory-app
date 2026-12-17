import {spawnSync} from 'node:child_process';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {previewNativeBuildEnvironment} from './build-preview.mjs';

export function remotePilotBuildEnvironment(input, options) {
  const apiBase = 'https://api.myrndlab.com/api';
  const env = previewNativeBuildEnvironment({
    ...input,
    LABOS_NATIVE_API_BASE: input.LABOS_NATIVE_API_BASE || apiBase,
    VITE_API_BASE_URL: input.VITE_API_BASE_URL || apiBase,
  }, options);
  if (env.LABOS_NATIVE_API_BASE !== apiBase) {
    throw new Error(`The LabOS Remote Pilot requires ${apiBase}`);
  }
  return env;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const result = spawnSync(process.execPath, [
    resolve(root, 'node_modules/@tauri-apps/cli/tauri.js'),
    'build', '--config', 'src-tauri/tauri.remote-pilot.conf.json', '--features', 'working-encryption',
    ...process.argv.slice(2),
  ], {cwd: root, env: remotePilotBuildEnvironment(process.env), stdio: 'inherit', windowsHide: true});
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
