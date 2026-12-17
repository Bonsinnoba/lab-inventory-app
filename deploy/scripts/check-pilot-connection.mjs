import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const remoteApi = 'https://api.myrndlab.com/api';
const localApi = 'http://127.0.0.1:4010/api';
const desktopOrigin = 'https://tauri.localhost';

export async function checkPilotConnection(apiBase) {
  const request = (path, options) => fetch(`${apiBase}${path}`, {
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
    ...options,
  });
  const health = await request('/health');
  if (health.status !== 200 || !/\bno-store\b/i.test(health.headers.get('cache-control') ?? '')) {
    throw new Error(`Expected uncached LabOS health status 200, received ${health.status}`);
  }
  const snapshot = await health.json();
  if (snapshot.status !== 'ok' || ['api', 'database', 'storage'].some(name => snapshot.services?.[name] !== 'ok')) {
    throw new Error('LabOS did not report a healthy API, database, and storage');
  }

  const meta = await request('/meta');
  if (meta.status !== 401 || (await meta.json()).error?.code !== 'AUTH_REQUIRED') {
    throw new Error(`Expected LabOS to reject anonymous metadata access, received ${meta.status}`);
  }

  const preflight = await request('/meta', {
    method: 'OPTIONS',
    headers: {
      Origin: desktopOrigin,
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'authorization',
    },
  });
  if (preflight.status !== 204 || preflight.headers.get('access-control-allow-origin') !== desktopOrigin ||
      !preflight.headers.get('access-control-allow-headers')?.toLowerCase().split(/\s*,\s*/).includes('authorization')) {
    throw new Error(`Expected the Windows desktop CORS preflight to allow authorization, received ${preflight.status}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--local')) {
    console.error('Usage: node deploy/scripts/check-pilot-connection.mjs [--local]');
    process.exitCode = 2;
  } else {
    const apiBase = args.length === 1 ? localApi : remoteApi;
    try {
      await checkPilotConnection(apiBase);
      console.log(`${apiBase} passed health, anonymous access, and Windows desktop preflight checks.`);
    } catch (error) {
      const detail = error.cause?.code ? ` (${error.cause.code})` : '';
      console.error(`${apiBase} failed the connection check. ${error.message}${detail}`);
      process.exitCode = 1;
    }
  }
}
