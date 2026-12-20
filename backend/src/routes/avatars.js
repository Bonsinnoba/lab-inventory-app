import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { pool } from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { writeAuditLog } from '../middleware/audit.js';
import { STORAGE_DIR, resolveStoragePath, sanitizeRelativePath } from '../storage.js';

const router = Router();

const AVATAR_DIR = path.join(STORAGE_DIR, 'avatars');
const MAX_AVATAR_SIZE = 2 * 1024 * 1024; // 2MB
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

if (!fs.existsSync(AVATAR_DIR)) {
  fs.mkdirSync(AVATAR_DIR, { recursive: true });
}

const upload = multer({
  storage: multer.diskStorage({
    destination: AVATAR_DIR,
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${req.user.userId}-${randomUUID()}${ext}`);
    }
  }),
  limits: { fileSize: MAX_AVATAR_SIZE }
});

function getAvatarExtension(mimeType, filename) {
  if (mimeType === 'image/jpeg') return '.jpg';
  if (mimeType === 'image/png') return '.png';
  if (mimeType === 'image/webp') return '.webp';
  const ext = path.extname(filename || '').toLowerCase();
  if (ALLOWED_EXTENSIONS.has(ext)) return ext === '.jpeg' ? '.jpg' : ext;
  return null;
}

async function sendAvatar(res, userId) {
  const result = await pool.query('SELECT avatar_path FROM users WHERE id = $1', [userId]);
  if (!result.rowCount) return res.status(404).json({ error: 'User not found' });
  const avatarPath = result.rows[0].avatar_path;
  if (!avatarPath) return res.status(404).json({ error: 'No avatar set' });
  const filePath = resolveStoragePath(avatarPath);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Avatar file not found' });
  const stat = await fsp.stat(filePath);
  res.setHeader('Content-Type', getMimeType(avatarPath));
  res.setHeader('Content-Length', stat.size);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  fs.createReadStream(filePath).pipe(res);
}

router.get('/me/avatar', authenticateToken, async (req, res) => {
  try {
    await sendAvatar(res, req.user.userId);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch avatar' });
  }
});

router.get('/users/:id/avatar', authenticateToken, async (req, res) => {
  try {
    await sendAvatar(res, req.params.id);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch avatar' });
  }
});

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  return 'application/octet-stream';
}

router.post('/me/avatar', authenticateToken, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    
    const mimeType = req.file.mimetype;
    const ext = getAvatarExtension(mimeType, req.file.originalname);
    if (!ext) {
      fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: 'Invalid file type. Only JPEG, PNG, and WebP are allowed.' });
    }

    // Move file to final name if extension differs
    const finalName = `${req.user.userId}-${randomUUID()}${ext}`;
    const finalPath = path.join(AVATAR_DIR, finalName);
    if (req.file.path !== finalPath) {
      await fsp.rename(req.file.path, finalPath);
    }

    const avatarPath = sanitizeRelativePath(`avatars/${finalName}`);

    // Delete old avatar if exists
    const oldResult = await pool.query('SELECT avatar_path FROM users WHERE id = $1', [req.user.userId]);
    const oldAvatarPath = oldResult.rows[0]?.avatar_path;
    if (oldAvatarPath) {
      const oldFilePath = resolveStoragePath(oldAvatarPath);
      fs.unlink(oldFilePath, () => {});
    }

    await pool.query('UPDATE users SET avatar_path = $1 WHERE id = $2', [avatarPath, req.user.userId]);

    await writeAuditLog({
      req,
      action: 'UPDATE',
      entityType: 'user_avatar',
      entityId: req.user.userId,
      newValue: { avatar_path: avatarPath },
      required: true
    });

    res.json({ avatar_path: avatarPath, url: `/api/auth/me/avatar` });
  } catch (err) {
    if (req.file) fs.unlink(req.file.path, () => {});
    console.error(err);
    res.status(500).json({ error: 'Failed to upload avatar' });
  }
});

router.delete('/me/avatar', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query('SELECT avatar_path FROM users WHERE id = $1', [req.user.userId]);
    if (!result.rowCount) return res.status(404).json({ error: 'User not found' });
    const avatarPath = result.rows[0].avatar_path;
    if (avatarPath) {
      const filePath = resolveStoragePath(avatarPath);
      fs.unlink(filePath, () => {});
      await pool.query('UPDATE users SET avatar_path = NULL WHERE id = $1', [req.user.userId]);
    }
    await writeAuditLog({
      req,
      action: 'DELETE',
      entityType: 'user_avatar',
      entityId: req.user.userId,
      required: true
    });
    res.json({ message: 'Avatar removed' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to delete avatar' });
  }
});

export default router;
