import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('./lab-identity.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function load({ accountId = 'a', desktop = true, storage = new Map() } = {}) {
  const exports = {};
  const session = { accountId, token: 'local:offline' };
  vm.runInNewContext(code, {
    exports,
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    },
    require: name => {
      if (name === '@tanstack/react-query') return { useQuery: options => ({ data: options.initialData() }) };
      if (name === '../lib/config') return { API_BASE: '/fixture' };
      if (name === '../lib/runtime') return { isTauriRuntime: () => desktop };
      if (name === './auth') return { captureAccountSession: () => session };
      if (name === './http') return { apiFetch: () => assert.fail('Unexpected server request') };
      throw new Error(name);
    },
  });
  return exports;
}

test('desktop names persist offline, stay account scoped and can revert to the shared name', () => {
  const storage = new Map([['labos.lab-name:/fixture:a', 'Shared Lab']]);
  let api = load({ storage });
  assert.equal(api.saveLocalLabName('a', '  Electronics Lab  '), 'Electronics Lab');
  api = load({ storage });
  assert.equal(api.useLocalLabName('a'), 'Electronics Lab');
  assert.equal(api.cachedLabName('a'), 'Shared Lab');
  assert.equal(api.useLocalLabName('b'), null);
  assert.throws(() => api.saveLocalLabName('b', 'Other Lab'), /Sign in/);
  assert.throws(() => api.saveLocalLabName('a', '   '), /between 1 and 80/);
  assert.equal(api.saveLocalLabName('a', null), null);
  assert.equal(api.useLocalLabName('a'), null);
  assert.equal(api.cachedLabName('a'), 'Shared Lab');
});

test('local naming is available only in the desktop runtime', () => {
  const api = load({ desktop: false });
  assert.equal(api.useLocalLabName('a'), null);
  assert.throws(() => api.saveLocalLabName('a', 'Personal Lab'), /desktop workspace/);
});
