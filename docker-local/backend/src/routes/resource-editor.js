import { Router } from 'express';
import multer from 'multer';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { convertDocx, renderDocx } from '../docx-converter.js';
import { readDocxFile } from '../docx-file.js';
import { pool } from '../db.js';
import { writeAuditLog } from '../middleware/audit.js';
import { requireResourceEditor, requireResourceRead } from '../middleware/resource-access.js';
import { config } from '../config.js';
import { resolveStoragePath } from '../storage.js';
import resourceUploadsRouter from './resource-uploads.js';
import {assertEditRevision,commitDocumentVersion,validateContentEdit,validateDocumentHeader} from '../resource-content-edit.js';
import {requireLockedResourceEditor} from '../resource-scope-lock.js';
import {authorizeResourceMutation} from '../resource-sync-actor.js';

const router = Router();
// Staging is private to the authenticated user. Publication rechecks edit access.
router.use(resourceUploadsRouter);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 1 } });

function extension(resource) { return path.extname(resource.original_filename || resource.name || '').toLowerCase(); }
function isMarkdownResource(resource) { const name = (resource.original_filename || resource.name || '').toLowerCase(); return resource.file_type === 'text' && (name.endsWith('.md') || name.endsWith('.markdown') || name.endsWith('.wiring.json')); }
function isDocxResource(resource) { return resource.file_type === 'document' && extension(resource) === '.docx'; }
function isPdfResource(resource) { return resource.file_type === 'pdf' && extension(resource) === '.pdf'; }

async function getEditableResource(id, user) {
  const result = await pool.query('SELECT * FROM resources WHERE id = $1', [id]);
  if (!result.rowCount) return { status: 404, error: 'Resource not found' };
  const access = await requireResourceEditor(id, user);
  if (!access.ok) return { status: access.status, error: access.error };
  return { resource: result.rows[0] };
}

async function insertDerivedResource(resource, user, id, filename, mimeType, size, fileType) {
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const result=await client.query(`INSERT INTO resources
      (id,name,kind,file_type,original_filename,mime_type,size_bytes,storage_path,item_id,project_id,note_id,
       parent_resource_id,relative_path,category,description,tags,uploaded_by,derived_from_resource_id,visibility)
      VALUES($1,$2,'file',$3,$2,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
      [id,filename,fileType,mimeType,size,`${id}/${filename}`,resource.item_id||null,resource.project_id||null,
       resource.note_id||null,resource.parent_resource_id||null,resource.parent_resource_id?filename:null,
       resource.category||'general',resource.description||'',resource.tags||[],user.userId,resource.id,resource.visibility||'lab']);
    if(resource.visibility==='restricted')await client.query("INSERT INTO record_access_grants(entity_type,entity_id,user_id,access_level,created_by) VALUES('resource',$1,$2,'edit',$2)",[id,user.userId]);
    await client.query('COMMIT');
    return result.rows[0];
  } catch(error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

async function duplicateFileResource(resource, user, suffix = 'Edited') {
  const sourcePath = resolveStoragePath(resource.storage_path);
  const id = randomUUID();
  const originalName = resource.original_filename || resource.name;
  const parsed = path.parse(originalName);
  const newFilename = `${parsed.name} — ${suffix}${parsed.ext}`;
  const destinationDir = resolveStoragePath(id);
  const destinationPath = resolveStoragePath(`${id}/${newFilename}`);
  await fs.mkdir(destinationDir, { recursive: true });
  await fs.copyFile(sourcePath, destinationPath);
  try {
    const created = await insertDerivedResource(resource,user,id,newFilename,resource.mime_type,resource.size_bytes,resource.file_type);
    await writeAuditLog({ req: { user }, action: 'CREATE', entityType: 'resource', entityId: created.id,
      newValue: { derived_from_resource_id: resource.id, original_filename: resource.original_filename, derived_filename: newFilename } });
    return created;
  } catch (err) {
    await fs.rm(destinationDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

router.get('/:id/content', async (req, res) => {
  try {
    const found = await getEditableResource(req.params.id, req.user);
    if (!found.resource) return res.status(found.status).json({ error: found.error });
    if (!isMarkdownResource(found.resource)) return res.status(400).json({ error: 'Only Markdown resources can be edited as text' });
    if (req.query.revision) assertEditRevision(found.resource.updated_at, req.query.revision);
    const content = await fs.readFile(resolveStoragePath(found.resource.storage_path), 'utf8');
    res.type('text/plain').send(content);
  } catch (err) { console.error(err); res.status(err.status || 500).json({ error: err.message || 'Failed to read resource content' }); }
});

router.put('/:id/content', async (req, res) => {
  const client = await pool.connect();
  let stagedPath = null;
  let commitStarted = false;
  try {
    await client.query('BEGIN');
    const locked = await client.query('SELECT * FROM resources WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!locked.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Resource not found' }); }
    const resource = locked.rows[0];
    const access = await requireLockedResourceEditor(client, resource.id, req.user);
    if (!access.ok) { await client.query('ROLLBACK'); return res.status(access.status).json({ error: access.error }); }
    if (!isMarkdownResource(resource)) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Only Markdown resources can be edited as text' }); }
    if (typeof req.body?.content !== 'string') { await client.query('ROLLBACK'); return res.status(400).json({ error: 'content must be a string' }); }
    if (typeof req.body?.expected_revision !== 'string') { await client.query('ROLLBACK'); return res.status(400).json({ error: 'expected_revision is required' }); }
    assertEditRevision(resource.updated_at, req.body.expected_revision);
    if (Buffer.byteLength(req.body.content, 'utf8') > config.maxJsonMb * 1024 * 1024) { await client.query('ROLLBACK'); return res.status(413).json({ error: 'Markdown content is too large' }); }
    const sizeBytes = Buffer.byteLength(req.body.content, 'utf8');
    const version = randomUUID();
    stagedPath = path.join(resource.id, 'edits', version, path.basename(resource.storage_path));
    const absolute = resolveStoragePath(stagedPath);
    await fs.mkdir(path.dirname(absolute), { recursive: true });
    await fs.writeFile(absolute, req.body.content, 'utf8', { flag: 'wx' });
    const updated = await commitDocumentVersion(client, resource.id, stagedPath, sizeBytes);
    await writeAuditLog({ req, action: 'UPDATE', entityType: 'resource', entityId: resource.id, oldValue: { content_size: Number(resource.size_bytes || 0) }, newValue: { content_size: sizeBytes, content_edited: true }, client, required: true });
    commitStarted = true;
    await client.query('COMMIT');
    res.json(updated);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (stagedPath && !commitStarted) await fs.rm(resolveStoragePath(stagedPath), { force: true }).catch(() => {});
    console.error(err); res.status(err.status || 500).json({ error: err.message || 'Failed to save Markdown content' });
  } finally { client.release(); }
});

router.get('/:id/docx', async (req, res) => {
  try {
    const read = await requireResourceRead(req.params.id, req.user);
    if (!read.ok) return res.status(read.status).json({ error: read.error });
    const resource = (await pool.query('SELECT kind,name,original_filename,updated_at,storage_path FROM resources WHERE id=$1',[req.params.id])).rows[0];
    if (!resource) return res.status(404).json({ error:'Resource not found' });
    if (resource.kind!=='file'||extension(resource)!=='.docx') return res.status(400).json({ error: 'Only DOCX resources are supported' });
    if (req.query.revision) assertEditRevision(resource.updated_at,req.query.revision);
    const buffer = await readDocxFile(resolveStoragePath(resource.storage_path));
    const result = await renderDocx(buffer);
    // Conversion can take time; do not disclose a result after known revocation.
    const access = await requireResourceRead(req.params.id, req.user);
    if (!access.ok) return res.status(access.status).json({ error: access.error });
    const current=await pool.query('SELECT updated_at FROM resources WHERE id=$1',[req.params.id]);
    assertEditRevision(current.rows[0]?.updated_at,resource.updated_at);
    res.json(result);
  } catch (err) { console.error(err); res.status(err.status || 500).json({ error: err.message || 'Failed to render DOCX resource' }); }
});

router.put('/:id/docx-copy', async (req, res) => {
  try {
    const found = await getEditableResource(req.params.id, req.user);
    if (!found.resource) return res.status(found.status).json({ error: found.error });
    const resource = found.resource;
    if (!isDocxResource(resource)) return res.status(400).json({ error: 'Only DOCX resources can be edited' });
    if (typeof req.body?.html !== 'string') return res.status(400).json({ error: 'html must be a string' });
    if (Buffer.byteLength(req.body.html, 'utf8') > config.maxJsonMb * 1024 * 1024) return res.status(413).json({ error: 'DOCX content is too large' });
    const buffer = await convertDocx(req.body.html);
    const id = randomUUID();
    const originalName = resource.original_filename || resource.name;
    const parsed = path.parse(originalName);
    const newFilename = `${parsed.name} — Edited.docx`;
    const destinationDir = resolveStoragePath(id);
    await fs.mkdir(destinationDir, { recursive: true });
    await fs.writeFile(resolveStoragePath(`${id}/${newFilename}`), buffer);
    try {
      const created = await insertDerivedResource(resource,req.user,id,newFilename,'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer.length,'document');
      await writeAuditLog({ req, action: 'CREATE', entityType: 'resource', entityId: created.id, newValue: { derived_from_resource_id: resource.id, docx_edited: true } });
      res.status(201).json(created);
    } catch (err) { await fs.rm(destinationDir, { recursive: true, force: true }).catch(() => {}); throw err; }
  } catch (err) { console.error(err); res.status(err.status || 500).json({ error: err.message || 'Failed to save edited DOCX' }); }
});

router.post('/:id/pdf-copy', async (req, res) => {
  try {
    const found = await getEditableResource(req.params.id, req.user);
    if (!found.resource) return res.status(found.status).json({ error: found.error });
    if (!isPdfResource(found.resource)) return res.status(400).json({ error: 'Only PDF resources can be copied for editing' });
    const created = await duplicateFileResource(found.resource, req.user, 'Edited');
    res.status(201).json(created);
  } catch (err) { console.error(err); res.status(500).json({ error: err.message || 'Failed to create editable PDF copy' }); }
});

async function saveBinaryEdit(req,res,format,buildBytes){
  let client,target,commitAttempted=false;
  try {
    const found = await getEditableResource(req.params.id, req.user);
    if (!found.resource) return res.status(found.status).json({ error: found.error });
    const resource = found.resource;
    const edit={protocol:1,format,expected_updated_at:req.body?.expected_revision};
    if(typeof edit.expected_updated_at!=='string'||!Number.isFinite(Date.parse(edit.expected_updated_at))) {
      return res.status(400).json({error:'Reopen the document to verify its revision'});
    }
    if(!(format==='pdf'?isPdfResource(resource):isDocxResource(resource))) {
      return res.status(400).json({error:'The file format does not match this editor'});
    }
    assertEditRevision(resource.updated_at,edit.expected_updated_at);
    const bytes=await buildBytes();
    if(!Buffer.isBuffer(bytes))return res.status(400).json({error:'A PDF file is required'});
    const record={id:resource.id,kind:'file',size_bytes:bytes.length};
    validateContentEdit(resource,record,edit);
    validateDocumentHeader(format,bytes);
    client=await pool.connect();
    await client.query('BEGIN');
    const user=await authorizeResourceMutation(client,{operation:'edit_content'},req.user);
    await requireLockedResourceEditor(client,resource.id,user);
    const current=(await client.query('SELECT * FROM resources WHERE id=$1',[resource.id])).rows[0];
    assertEditRevision(current?.updated_at,edit.expected_updated_at);
    validateContentEdit(current,record,edit);
    const storagePath=`${resource.id}/edit-${randomUUID()}`;
    const filename=resolveStoragePath(storagePath);
    await fs.mkdir(path.dirname(filename),{recursive:true});
    const file=await fs.open(filename,'wx');
    target=filename;
    try{await file.writeFile(bytes);await file.sync();}finally{await file.close();}
    const updated=await commitDocumentVersion(client,resource.id,storagePath,bytes.length);
    await writeAuditLog({req,actorUserId:user.userId,client,required:true,action:'UPDATE',entityType:'resource',entityId:resource.id,
      oldValue:{size_bytes:current.size_bytes},newValue:{size_bytes:bytes.length},metadata:{content_edited:true,format}});
    commitAttempted=true;
    await client.query('COMMIT');
    res.json(updated);
  }catch(error){
    await client?.query('ROLLBACK').catch(()=>{});
    if(target&&!commitAttempted)await fs.unlink(target).catch(()=>{});
    res.status(commitAttempted?503:error.status||500).json({error:commitAttempted?'Save confirmation was lost. Refresh and check the file before saving again.':error.message||'Failed to save document'});
  }finally{client?.release();}
}
router.put('/:id/file', upload.single('file'), (req,res)=>saveBinaryEdit(req,res,'pdf',()=>req.file?.buffer));
router.put('/:id/docx', (req,res)=>saveBinaryEdit(req,res,'docx',()=>convertDocx(req.body?.html)));

export default router;
