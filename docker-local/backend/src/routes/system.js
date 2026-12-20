import { Router } from 'express';
import { pool } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { readDailyPreferences, patchDailyPreferences } from '../daily-preferences.js';
import { STORAGE_DIR } from '../storage.js';
import { createStorageMonitor } from '../storage-status.js';
import { createStorageInventory } from '../storage-inventory.js';
import { measureStorageFootprint } from '../storage-footprint.js';
import { changeServerRetention, listServerRetention } from '../resource-retention.js';
import { compressedExportRunning, streamCompressedExport, systemExportTables } from '../system-export.js';
import { activePosterCount } from '../resource-posters.js';
import { readServerStoragePressure, SERVER_STORAGE_RESERVE_BYTES } from '../storage-pressure.js';

const router = Router();
const readStorageStatus = createStorageMonitor(STORAGE_DIR);
const readStorageInventory = createStorageInventory(pool, 60_000,
  () => measureStorageFootprint(STORAGE_DIR, process.env.LABOS_BACKUP_DIR));

router.get('/resource-retention', requireRole('admin'), async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await listServerRetention(pool));
  } catch (error) { next(error); }
});

router.post('/resource-retention', requireRole('admin'), async (req, res, next) => {
  let client;
  let discard = false;
  try {
    client = await pool.connect();
    await client.query(req.body?.action === 'preview' ? 'BEGIN READ ONLY' : 'BEGIN');
    await client.query("SET LOCAL statement_timeout = '5s'");
    await client.query("SET LOCAL lock_timeout = '2s'");
    const result = await changeServerRetention(client, req);
    await client.query('COMMIT');
    res.setHeader('Cache-Control', 'no-store');
    res.json(result);
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => { discard = true; });
    next(error);
  } finally { client?.release(discard); }
});

router.get('/storage-inventory', requireRole('admin'), async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    res.json(await readStorageInventory());
  } catch {
    res.status(503).json({ error: 'Server storage inventory is temporarily unavailable' });
  }
});

router.get('/storage-status', requireRole('admin'), async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const [status, storage_pressure] = await Promise.all([readStorageStatus(), readServerStoragePressure()]);
    res.json({ ...status, storage_pressure, reserve_bytes: SERVER_STORAGE_RESERVE_BYTES,
      compressed_export_running: compressedExportRunning(), previews_running: activePosterCount() });
  } catch (error) {
    next(error);
  }
});

router.get('/daily-preferences',async(req,res,next)=>{
  try {res.setHeader('Cache-Control','no-store');res.json(await readDailyPreferences(pool,req.user.userId));}catch(error){next(error);}
});
router.patch('/daily-preferences',async(req,res,next)=>{
  try {res.json(await patchDailyPreferences(pool,req));}
  catch(error){if(error.status)return res.status(error.status).json({error:{code:error.code,message:error.message}});next(error);}
});

router.get('/export', requireRole('admin'), async (req, res, next) => {
  if (req.query.format === 'gzip') {
    try { await streamCompressedExport(pool, req, res); } catch (error) { next(error); }
    return;
  }
  try {
    const snapshot = { exported_at: new Date().toISOString(), format: 'labos-json-v1', tables: {} };
    for (const table of systemExportTables) {
      const columns = table === 'users' ? 'id,username,role,is_active,created_at' : '*';
      const result = await pool.query(`SELECT ${columns} FROM ${table}`);
      snapshot.tables[table] = result.rows;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', `attachment; filename="labos-export-${new Date().toISOString().slice(0,10)}.json"`);
    res.json(snapshot);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Failed to export LabOS data' }); }
});

router.get('/health-details', async (_req, res) => {
  const checks = { database: false, migrations: false, storage: false };
  try { await pool.query('SELECT 1'); checks.database = true; } catch {}
  try { await pool.query("SELECT to_regclass('public.schema_migrations') AS table_name"); checks.migrations = true; } catch {}
  try { const r = await pool.query("SELECT to_regclass('public.notifications') AS table_name"); checks.storage = Boolean(r.rows[0]?.table_name); } catch {}
  const healthy = Object.values(checks).every(Boolean);
  res.status(healthy ? 200 : 503).json({ status: healthy ? 'ok' : 'degraded', checks, timestamp: new Date().toISOString() });
});

export default router;
