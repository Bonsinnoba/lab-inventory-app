import { createHash } from 'node:crypto';
import { writeAuditLog } from './middleware/audit.js';

const GROUPS = new Set(['all', 'pdf', 'image', 'video']);
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const fail = (status, code, message) => Object.assign(Error(message), { status, code });
const SELECT_MEMBERS = `
  WITH RECURSIVE tree AS (
    SELECT r.id, 1 AS depth FROM resources r LEFT JOIN notes n ON n.id=r.note_id
     WHERE ($3='project' AND r.parent_resource_id IS NULL AND (r.project_id=$1 OR n.project_id=$1)
       AND (r.project_id IS NULL OR r.project_id=$1) AND (n.project_id IS NULL OR n.project_id=$1))
       OR ($3<>'project' AND r.id=$1
           AND (($3='folder' AND r.kind='folder') OR ($3='file' AND r.kind<>'folder')))
    UNION ALL
    SELECT r.id, tree.depth+1 FROM resources r JOIN tree ON r.parent_resource_id=tree.id
      LEFT JOIN notes n ON n.id=r.note_id
     WHERE tree.depth<32 AND $3<>'file' AND ($3<>'project' OR
       ((r.project_id IS NULL OR r.project_id=$1) AND (n.project_id IS NULL OR n.project_id=$1)))
  )
  SELECT r.id,r.updated_at,r.storage_path,r.local_media_path,r.size_bytes,r.local_media_size_bytes
    FROM tree JOIN resources r ON r.id=tree.id
   WHERE ($3='folder' AND r.id=$1) OR (
     (r.storage_path IS NOT NULL OR r.local_media_path IS NOT NULL)
     AND ($2='all' OR $2=CASE WHEN r.kind='link' AND r.local_media_path IS NOT NULL THEN 'video' ELSE r.file_type::text END))
   ORDER BY r.id LIMIT 5001
`;

export async function listServerRetention(client) {
  const { rows } = await client.query(`
    SELECT r.project_id,r.file_group,r.scope_kind,r.include_future,extract(epoch FROM r.expires_at)::bigint AS expires_at,
      COUNT(m.resource_id)::int AS copies
    FROM server_resource_retention_rules r LEFT JOIN server_resource_retention_members m USING(project_id,file_group)
    GROUP BY r.project_id,r.file_group ORDER BY r.project_id,r.file_group
  `);
  return rows.map(row => ({ ...row, expires_at: row.expires_at === null ? null : Number(row.expires_at) }));
}

export async function changeServerRetention(client, req) {
  const { action, project_id: project, file_group: group, expires_at: expiresAt, reviewed_snapshot: review, scope_kind: scope = 'project', include_future: future = false } = req.body ?? {};
  if (typeof project !== 'string' || !UUID.test(project) || !GROUPS.has(group) || !['project','folder','file'].includes(scope) ||
      typeof future !== 'boolean' || (scope === 'file' && (future || group !== 'all')) || !['preview','save','release'].includes(action)) {
    throw fail(400, 'INVALID_RETENTION_RULE', 'Choose a project, file group and retention action.');
  }
  if (action !== 'preview') {
    const { rows: [actor] } = await client.query('SELECT role,is_active,credential_version FROM users WHERE id=$1 FOR SHARE', [req.user.userId]);
    if (!actor?.is_active || actor.role !== 'admin' || actor.credential_version !== req.user.credentialVersion) {
      throw fail(403, 'FORBIDDEN', 'Current administrator authority is required.');
    }
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('resource-retention:' || $1::uuid::text, 0))", [project]);
  }
  if (action === 'release') {
    const result = await client.query('DELETE FROM server_resource_retention_rules WHERE project_id=$1 AND file_group=$2 AND scope_kind=$3 RETURNING expires_at', [project, group, scope]);
    if (result.rowCount) await writeAuditLog({ req, client, required:true, action:'RELEASE', entityType:'resource_retention', entityId:project, oldValue:{ file_group:group, expires_at:result.rows[0].expires_at } });
    return listServerRetention(client);
  }
  if (scope === 'project' && !(await client.query('SELECT 1 FROM projects WHERE id=$1', [project])).rowCount) {
    throw fail(404, 'PROJECT_NOT_FOUND', 'Project is unavailable.');
  }
  const { rows } = await client.query(SELECT_MEMBERS + (action === 'save' ? ' FOR UPDATE OF r' : ''), [project, group, scope]);
  if (rows.length > 5000) throw fail(422, 'RETENTION_SCOPE_TOO_LARGE', 'Choose a smaller file group. At most 5,000 records can be reviewed at once.');
  const snapshot = createHash('sha256').update(JSON.stringify([project.toLowerCase(),group,scope,future,rows])).digest('hex');
  if (action === 'preview') {
    const unknown = rows.some(row => (row.storage_path && row.size_bytes === null) ||
      (row.local_media_path && row.local_media_size_bytes === null));
    const bytes = rows.reduce((total, row) => total + BigInt(row.size_bytes ?? 0) + BigInt(row.local_media_size_bytes ?? 0), 0n);
    return { copies:rows.length, bytes:!unknown && bytes <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(bytes) : null, snapshot };
  }
  if (expiresAt !== null && (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()/1000 || expiresAt > 253402300799)) {
    throw fail(400, 'INVALID_RETENTION_EXPIRY', 'Choose a future end date or keep indefinitely.');
  }
  if ((!rows.length && (!future || scope !== 'project')) || snapshot !== review) throw fail(409, 'RETENTION_REVIEW_CHANGED', 'Review the current project files before saving.');
  await client.query(`INSERT INTO server_resource_retention_rules(project_id,file_group,expires_at,scope_kind,include_future)
    VALUES($1,$2,to_timestamp($3::double precision),$4,$5)
    ON CONFLICT(project_id,file_group) DO UPDATE SET expires_at=excluded.expires_at,scope_kind=excluded.scope_kind,include_future=excluded.include_future`, [project, group, expiresAt, scope, future]);
  await client.query('DELETE FROM server_resource_retention_members WHERE project_id=$1 AND file_group=$2', [project, group]);
  await client.query(`INSERT INTO server_resource_retention_members(project_id,file_group,resource_id)
    SELECT $1,$2,id FROM unnest($3::uuid[]) AS ids(id)`, [project,group,rows.map(row=>row.id)]);
  await writeAuditLog({ req, client, required:true, action:'UPDATE', entityType:'resource_retention', entityId:project, newValue:{ file_group:group, expires_at:expiresAt, resources:rows.length, scope_kind:scope, include_future:future } });
  return listServerRetention(client);
}
