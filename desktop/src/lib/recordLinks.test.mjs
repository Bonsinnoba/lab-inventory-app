import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const exports = {};
const source = readFileSync(new URL('./recordLinks.ts', import.meta.url), 'utf8');
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports, URLSearchParams });
const { linkedRecordId, recordDestination } = exports;

test('a record link preserves the exact target and project scope', () => {
  assert.equal(recordDestination({ type: 'resources', id: 'child-1', project_id: 'project-1' }), '/resources?focus=child-1');
  assert.equal(recordDestination({ type: 'tasks', id: 'task-1', project_id: 'project-1' }), '/projects/project-1/tasks?focus=task-1');
  assert.equal(recordDestination({ type: 'transaction', id: 'expense-1' }), '/financials/ledger?focus=expense-1');
  assert.equal(linkedRecordId('?focus=task-1'), 'task-1');
});

test('incomplete and invalid references do not become page-only or external links', () => {
  assert.equal(recordDestination({ type: 'block', id: 'block-1' }), null);
  assert.equal(recordDestination({ type: 'resource', id: '../private' }), null);
  assert.equal(recordDestination({ type: 'task', id: 'task-1', project_id: 'x/y' }), null);
  assert.equal(recordDestination({ type: 'constructor', id: 'record-1' }), null);
  assert.equal(linkedRecordId('?focus=resources%2Fchild'), null);
});
