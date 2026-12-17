import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';

export const systemExportTables = Object.freeze([
  'users','projects','project_members','project_tasks','project_experiments','items','item_movements','maintenance_records',
  'notes','resources','project_bom_items','lab_findings','lab_results','knowledge_relationships','engineering_calculations',
  'engineering_tests','project_resource_requirements','suppliers','locations','transactions','notifications','user_daily_use_preferences'
]);

let exportActive = false;
export function compressedExportRunning() { return exportActive; }

export async function streamCompressedExport(pool, req, res) {
  if (exportActive) {
    throw Object.assign(Error('Another compressed export is running. Try again when it finishes.'), { status:429, code:'EXPORT_BUSY' });
  }
  exportActive = true;
  const controller = new AbortController();
  const abort = () => controller.abort();
  const deadline = setTimeout(abort, 120_000);
  deadline.unref();
  res.once('close', abort);
  let client;
  let discard = false;
  let committed = false;
  try {
    client = await pool.connect();
    controller.signal.throwIfAborted();
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SET LOCAL statement_timeout = '8s'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout = '20s'");
    const exportedAt = new Date().toISOString();
    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', `attachment; filename="labos-export-${exportedAt.slice(0,10)}.json.gz"`);
    res.setHeader('Cache-Control', 'no-store');
    async function* chunks() {
      yield `{"exported_at":${JSON.stringify(exportedAt)},"format":"labos-json-v1","tables":{`;
      for (const [index, table] of systemExportTables.entries()) {
        const columns = table === 'users' ? 'id,username,role,is_active,created_at' : '*';
        await client.query(`DECLARE labos_export_rows NO SCROLL CURSOR FOR SELECT ${columns} FROM ${table}`);
        yield `${index ? ',' : ''}${JSON.stringify(table)}:[`;
        let firstRow = true;
        while (true) {
          controller.signal.throwIfAborted();
          const { rows } = await client.query('FETCH FORWARD 32 FROM labos_export_rows');
          if (!rows.length) break;
          for (const row of rows) {
            yield (firstRow ? '' : ',') + JSON.stringify(row);
            firstRow = false;
          }
        }
        await client.query('CLOSE labos_export_rows');
        yield ']';
      }
      await client.query('COMMIT');
      committed = true;
      yield '}}';
    }
    await pipeline(Readable.from(chunks(), { highWaterMark:1 }), createGzip({ level:3 }), res, { signal:controller.signal });
  } catch (error) {
    if (!res.destroyed) throw error;
  } finally {
    clearTimeout(deadline);
    res.off('close', abort);
    if (client && !committed) await client.query('ROLLBACK').catch(() => { discard = true; });
    client?.release(discard);
    exportActive = false;
  }
}
