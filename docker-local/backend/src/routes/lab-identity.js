import { Router } from 'express';
import { pool } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { writeAuditLog } from '../middleware/audit.js';

const router = Router();

router.get('/', async (_req, res, next) => {
  try {
    const { rows: [identity] } = await pool.query('SELECT name, version FROM lab_identity WHERE singleton');
    res.setHeader('Cache-Control', 'no-store');
    res.json(identity);
  } catch (error) {
    next(error);
  }
});

router.put('/', requireRole('admin'), async (req, res, next) => {
  const { name: rawName, version } = req.body ?? {};
  const name = typeof rawName === 'string' ? rawName.trim() : '';
  if (!name || name.length > 80 || /[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(name)) {
    return res.status(400).json({ error: 'Enter a lab name of 1 to 80 characters on one line.' });
  }
  if (!Number.isSafeInteger(version) || version < 1) {
    return res.status(400).json({ error: 'Reload the lab name before saving.' });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const { rows: [actor] } = await client.query(
      'SELECT role, is_active, credential_version FROM users WHERE id = $1 FOR SHARE', [req.user.userId],
    );
    if (!actor?.is_active || actor.role !== 'admin' || String(actor.credential_version) !== String(req.user.credentialVersion)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Current administrator authority is required.' });
    }
    const { rows: [before] } = await client.query('SELECT name, version FROM lab_identity WHERE singleton FOR UPDATE');
    if (before.version !== version) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Another administrator changed the name. Review the current name before saving.' });
    }
    const { rows: [saved] } = await client.query(
      'UPDATE lab_identity SET name = $1, version = version + 1 WHERE singleton RETURNING name, version', [name],
    );
    await writeAuditLog({ req, action: 'UPDATE', entityType: 'lab_identity', oldValue: before, newValue: saved, client, required: true });
    await client.query('COMMIT');
    res.setHeader('Cache-Control', 'no-store');
    return res.json(saved);
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    return next(error);
  } finally {
    client?.release();
  }
});

export default router;
