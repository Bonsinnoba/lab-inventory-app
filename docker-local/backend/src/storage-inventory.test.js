import assert from 'node:assert/strict';
import test from 'node:test';
import { createStorageInventory } from './storage-inventory.js';

function fixture() {
  const calls = [];
  let fail = false;
  let connections = 0;
  const pool = {
    async connect() {
      connections += 1;
      return {
        async query(sql) {
          calls.push(sql);
          if (sql.trimStart().startsWith('SELECT')) {
            if (fail) throw Error('fixture timeout');
            return { rows: [{ database_bytes: '1024', current_file_bytes: '0', unknown_size_records: null }] };
          }
        },
        release(discard) { calls.push(discard ? 'DISCARD' : 'RELEASE'); },
      };
    },
  };
  return { pool, calls, fail: () => { fail = true; }, connections: () => connections };
}

test('concurrent reads share a bounded read-only sample and subsequent reads use its cache', async () => {
  const f = fixture();
  const read = createStorageInventory(f.pool);
  const [first, second] = await Promise.all([read(), read()]);
  assert.deepEqual(first, second);
  assert.deepEqual(await read(), first);
  assert.equal(f.connections(), 1);
  assert.equal(first.database_bytes, 1024);
  assert.equal(first.current_file_bytes, 0);
  assert.equal(first.unknown_size_records, null);
  assert.equal(first.stale, false);
  assert.equal(f.calls[0], 'BEGIN READ ONLY');
  assert.match(f.calls[1], /statement_timeout/);
  assert.deepEqual(f.calls.slice(-2), ['COMMIT', 'RELEASE']);
});

test('a failed refresh labels the previous sample stale for all waiting callers', async () => {
  const f = fixture();
  const read = createStorageInventory(f.pool, 0);
  const previous = await read();
  f.fail();
  const [first, second] = await Promise.all([read(), read()]);
  assert.deepEqual(first, { ...previous, stale: true });
  assert.deepEqual(second, first);
  assert.deepEqual(f.calls.slice(-2), ['ROLLBACK', 'RELEASE']);
});

test('a failed first sample never reports zero usage and retries are bounded', async () => {
  const f = fixture();
  f.fail();
  const read = createStorageInventory(f.pool);
  await assert.rejects(read(), /fixture timeout/);
  await assert.rejects(read(), /temporarily unavailable/);
  assert.equal(f.connections(), 1);
});
