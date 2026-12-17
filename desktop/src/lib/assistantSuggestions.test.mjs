import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import test from 'node:test';
import assert from 'node:assert/strict';

const exports = {};
const source = readFileSync(new URL('./assistantSuggestions.ts', import.meta.url), 'utf8');
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports });
const titles = (scope, tools, round, projectId = null, customTools = []) => Array.from(
  exports.assistantSuggestions({ scope, projectId, customTools }, tools, round), item => item.title,
);

test('six distinct general prompts rotate with context off', () => {
  const first = titles('none', ['get_project', 'search_items'], 0);
  const second = titles('none', ['get_project', 'search_items'], 1);
  assert.equal(new Set(first).size, 6);
  assert.equal(new Set(second).size, 6);
  assert(new Set([...first, ...second]).size > 6);
  assert(![...first, ...second].includes('Summarize the project'));
});

test('project suggestions require a project and the permitted tools for that scope', () => {
  const tools = ['get_project', 'get_project_workspace', 'get_project_financials'];
  assert(!titles('project', tools, 0).includes('Summarize the project'));
  assert(!titles('project', [], 0, 'p').includes('Summarize the project'));
  const project = titles('project', tools, 0, 'p');
  assert(project.includes('Summarize the project'));
  assert(!project.includes('Check outstanding tasks'));
  assert(!project.includes('Review the project budget'));
  const budget = Array.from({length: 8}, (_, index) => titles('full_project', tools, index, 'p')).flat();
  assert(budget.includes('Review the project budget'));
});

test('custom ideas use the intersection of chosen and authorized tools', () => {
  const custom = titles('custom', ['list_notes', 'search_items'], 0, null, ['list_notes', 'get_transaction_summary']);
  assert(custom.includes('Summarize recent notes'));
  assert(!custom.includes('Find parts in inventory'));
  assert(!custom.includes('Review spending this month'));
});
