import { pool } from '../db.js';
import { getProjectAccess } from './project-access.js';
import { canEditRestrictedEntity, canReadEntity, normalizeVisibility } from './visibility.js';
import { resourceBindings } from '../resource-authority.js';

/**
 * Resolve the authorization context of a resource.
 *
 * Resources may be directly attached to a project/item/note, or may be
 * children of a folder. Folder children inherit the effective context of
 * their ancestor. Items are intentionally global in the current schema;
 * notes become project-scoped when note.project_id is set. Resources with no
 * project/note context remain intentionally shared/unattached resources.
 */
export async function getResourceContext(resourceId, client = pool) {
  const result = await client.query(`
    WITH RECURSIVE resource_chain AS (
      SELECT r.*, 0 AS depth, ARRAY[r.id] AS visited
      FROM resources r
      WHERE r.id = $1
      UNION ALL
      SELECT parent.*, child.depth + 1, child.visited || parent.id
      FROM resources parent
      JOIN resource_chain child ON child.parent_resource_id = parent.id
      WHERE child.depth < 31 AND NOT parent.id = ANY(child.visited)
    )
    SELECT rc.id, rc.parent_resource_id, rc.project_id, rc.item_id, rc.note_id,
           rc.uploaded_by, rc.kind, rc.name, rc.visibility, rc.depth,
           n.id AS resolved_note_id, n.project_id AS note_project_id, n.visibility AS note_visibility
    FROM resource_chain rc
    LEFT JOIN notes n ON n.id = rc.note_id
    ORDER BY rc.depth ASC`,
    [resourceId]
  );

  return resourceContext(result.rows);
}

function resourceContext(rows) {
  if (!rows?.length) return null;
  if (!resourceBindings(rows)) return {
    resource: rows[0], projectId: null, invalid: true,
    reason: 'RESOURCE_ANCESTOR_CONTEXT_INVALID',
  };
  const projectIds = new Set();
  for (const row of rows) {
    if (row.project_id) projectIds.add(row.project_id);
    if (row.note_project_id) projectIds.add(row.note_project_id);
  }

  // A resource tree spanning multiple projects is invalid/ambiguous. Do not
  // silently grant access based on whichever ancestor happens to be visited.
  if (projectIds.size > 1) {
    return {
      resource: rows[0],
      projectId: null,
      invalid: true,
      reason: 'RESOURCE_PROJECT_CONTEXT_CONFLICT',
    };
  }

  return {
    resource: rows[0],
    resources: rows,
    projectId: projectIds.values().next().value || null,
    invalid: false,
  };
}

async function canReadResourceContext(context, user, client = pool) {
  if (!user?.userId) return false;
  for (const row of context.resources) {
    if (!(await canReadEntity({ entityType: 'resource', entityId: row.id, visibility: row.visibility, projectId: context.projectId, user, client }))) return false;
    if (row.note_id && !(await canReadEntity({ entityType: 'note', entityId: row.note_id, visibility: row.note_visibility, projectId: row.note_project_id, user, client }))) return false;
  }
  return true;
}

async function hasRestrictedEditAccess(context, user, client = pool) {
  if (user?.role === 'admin') return true;
  for (const row of context.resources) {
    if (normalizeVisibility(row.visibility) === 'restricted' && !(await canEditRestrictedEntity({ entityType: 'resource', entityId: row.id, user, client }))) return false;
    if (row.note_id && normalizeVisibility(row.note_visibility) === 'restricted' && !(await canEditRestrictedEntity({ entityType: 'note', entityId: row.note_id, user, client }))) return false;
  }
  return true;
}

export async function getResourceAccess(resourceId, user, client = pool) {
  const context = await getResourceContext(resourceId, client);
  return accessForContext(context, user, client);
}

async function accessForContext(context, user, client) {
  if (!context) return { access: 'none', context: null };
  if (context.invalid) return { access: 'none', context };

  // Every ancestor is authoritative. A lab-visible child never weakens a
  // restricted folder or Note that contains it.
  if (!(await canReadResourceContext(context, user, client))) return { access: 'none', memberRole: null, context };

  if (context.projectId) {
    const projectAccess = await getProjectAccess(context.projectId, user, client);
    return { access: projectAccess.access, memberRole: projectAccess.memberRole, context };
  }

  // Unattached/item-only/note-without-project resources are part of the
  // intentionally shared library. Any authenticated user may read them.
  if (user?.userId) return { access: 'shared', memberRole: null, context };
  return { access: 'none', memberRole: null, context };
}

export async function readableResourceRows(rows, user, {client=pool, onInvalid}={}) {
  const visible=[];
  const readWidth=client===pool?8:1;
  // Bound the number of ancestry chains in each result, including deep folders.
  for (let offset=0;offset<rows.length;offset+=256) {
    const batch=rows.slice(offset,offset+256);
    const {rows:chains}=await client.query(`
      WITH RECURSIVE resource_chain AS (
        SELECT r.id AS root_id, r.*, 0 AS depth, ARRAY[r.id] AS visited
        FROM resources r WHERE r.id=ANY($1::uuid[])
        UNION ALL
        SELECT child.root_id, parent.*, child.depth+1, child.visited||parent.id
        FROM resources parent JOIN resource_chain child ON child.parent_resource_id=parent.id
        WHERE child.depth<31 AND NOT parent.id=ANY(child.visited)
      )
      SELECT rc.root_id, rc.id, rc.parent_resource_id, rc.project_id, rc.item_id, rc.note_id,
             rc.uploaded_by, rc.kind, rc.name, rc.visibility, rc.depth,
             n.id AS resolved_note_id, n.project_id AS note_project_id, n.visibility AS note_visibility
      FROM resource_chain rc LEFT JOIN notes n ON n.id=rc.note_id
      ORDER BY rc.root_id, rc.depth`,[batch.map(row=>row.id)]);
    const grouped=new Map();
    for (const row of chains) {
      if (!grouped.has(row.root_id)) grouped.set(row.root_id,[]);
      grouped.get(row.root_id).push(row);
    }
    for (let start=0;start<batch.length;start+=readWidth) {
      const group=batch.slice(start,start+readWidth);
      const checked=await Promise.all(group.map(row=>accessForContext(resourceContext(grouped.get(row.id)),user,client)));
      for (const [index, result] of checked.entries()) {
        if (result.context?.invalid) onInvalid?.();
        else if (result.access!=='none') visible.push(group[index]);
      }
    }
  }
  return visible;
}

export async function requireResourceRead(resourceId, user, client = pool) {
  const result = await getResourceAccess(resourceId, user, client);
  if (result.context?.invalid) {
    return { ok: false, status: 409, error: { code: 'RESOURCE_CONTEXT_INVALID', message: 'Resource has conflicting project ownership' }, ...result };
  }
  if (result.access === 'none') {
    return { ok: false, status: 403, error: { code: 'RESOURCE_ACCESS_REQUIRED', message: 'You do not have access to this resource' }, ...result };
  }
  return { ok: true, ...result };
}

export async function requireResourceEditor(resourceId, user, client = pool) {
  const result = await getResourceAccess(resourceId, user, client);
  if (result.context?.invalid) {
    return { ok: false, status: 409, error: { code: 'RESOURCE_CONTEXT_INVALID', message: 'Resource has conflicting project ownership' }, ...result };
  }
  if ((result.access === 'edit' || result.access === 'admin') && await hasRestrictedEditAccess(result.context, user, client)) {
    return { ok: true, ...result };
  }
  if (result.access === 'shared') {
    // Keep the existing shared library available without making it writable
    // by every authenticated account. Admins and the original uploader may
    // manage an unattached/shared resource.
    const ownerId = result.context?.resource?.uploaded_by;
    if ((user?.role === 'admin' || (ownerId && ownerId === user?.userId)) && await hasRestrictedEditAccess(result.context, user, client)) {
      return { ok: true, ...result };
    }
    return { ok: false, status: 403, error: { code: 'RESOURCE_EDIT_REQUIRED', message: 'You do not have permission to modify this shared resource' }, ...result };
  }
  if (result.access === 'view') {
    return { ok: false, status: 403, error: { code: 'RESOURCE_READ_ONLY', message: 'You have read-only access to this resource' }, ...result };
  }
  return { ok: false, status: 403, error: { code: 'RESOURCE_ACCESS_REQUIRED', message: 'You do not have access to this resource' }, ...result };
}

/** Validate a resource before attaching it to a canvas block. */
export async function validateCanvasResource(resourceId, projectId, user) {
  if (!resourceId) return { ok: true, context: null };
  const access = await requireResourceRead(resourceId, user);
  if (!access.ok) return access;
  if (access.context.projectId && access.context.projectId !== projectId) {
    return {
      ok: false,
      status: 409,
      error: { code: 'RESOURCE_PROJECT_MISMATCH', message: 'The resource belongs to a different project and cannot be attached to this canvas' },
      ...access,
    };
  }
  return access;
}

/** Validate a resource parent supplied by a create operation. */
export async function validateResourceParent({ itemId, projectId, noteId, parentResourceId, user, requireEdit = true, client = pool }) {
  const supplied = [itemId, projectId, noteId, parentResourceId].filter(Boolean);
  if (supplied.length > 1) {
    return { ok: false, status: 400, error: { code: 'RESOURCE_PARENT_CONFLICT', message: 'A resource can have at most one parent/context' } };
  }

  if (projectId) {
    const access = await getProjectAccess(projectId, user, client);
    if (access.access === 'none') return { ok: false, status: 403, error: { code: 'PROJECT_ACCESS_REQUIRED', message: 'You do not have access to this project' } };
    if (requireEdit && access.access === 'view') return { ok: false, status: 403, error: { code: 'PROJECT_READ_ONLY', message: 'You have read-only access to this project' } };
    return { ok: true, context: { projectId } };
  }

  if (noteId) {
    const note = await client.query('SELECT id, project_id, visibility FROM notes WHERE id = $1', [noteId]);
    if (!note.rowCount) return { ok: false, status: 404, error: { code: 'NOTE_NOT_FOUND', message: 'Note not found' } };
    const noteRow = note.rows[0];
    if (!(await canReadEntity({ entityType: 'note', entityId: noteRow.id, visibility: noteRow.visibility, projectId: noteRow.project_id, user, client }))) return { ok: false, status: 404, error: { code: 'NOTE_NOT_FOUND', message: 'Note not found' } };
    if (requireEdit && normalizeVisibility(noteRow.visibility) === 'restricted' && !(await canEditRestrictedEntity({ entityType: 'note', entityId: noteRow.id, user, client }))) return { ok: false, status: 403, error: { code: 'RESTRICTED_RECORD_EDIT_REQUIRED', message: 'You do not have edit access to this restricted note' } };
    if (noteRow.project_id) {
      const access = await getProjectAccess(noteRow.project_id, user, client);
      if (access.access === 'none') return { ok: false, status: 403, error: { code: 'PROJECT_ACCESS_REQUIRED', message: 'You do not have access to the note project' } };
      if (requireEdit && access.access === 'view') return { ok: false, status: 403, error: { code: 'PROJECT_READ_ONLY', message: 'You have read-only access to the note project' } };
      return { ok: true, context: { projectId: noteRow.project_id } };
    }
    if (user?.userId) return { ok: true, context: { projectId: null } };
    return { ok: false, status: 403, error: { code: 'RESOURCE_ACCESS_REQUIRED', message: 'Authentication required' } };
  }

  if (itemId) {
    const item = await client.query('SELECT id FROM items WHERE id = $1', [itemId]);
    if (!item.rowCount) return { ok: false, status: 404, error: { code: 'ITEM_NOT_FOUND', message: 'Item not found' } };
    if (user?.userId) return { ok: true, context: { projectId: null } };
    return { ok: false, status: 403, error: { code: 'RESOURCE_ACCESS_REQUIRED', message: 'Authentication required' } };
  }

  if (parentResourceId) {
    const parent = await getResourceAccess(parentResourceId, user, client);
    if (!parent.context) return { ok: false, status: 404, error: { code: 'RESOURCE_PARENT_NOT_FOUND', message: 'Parent resource not found' } };
    if (parent.context.invalid) return { ok: false, status: 409, error: { code: 'RESOURCE_CONTEXT_INVALID', message: 'Parent resource has conflicting project ownership' } };
    if(requireEdit&&parent.context.resources.length>=32)return {ok:false,status:409,error:{code:'RESOURCE_DEPTH_EXCEEDED',message:'This folder has reached the supported nesting depth'}};
    if (parent.context.resource.kind !== 'folder') return { ok: false, status: 400, error: { code: 'RESOURCE_PARENT_NOT_FOLDER', message: 'Parent resource must be a folder' } };
    const edit = requireEdit ? await requireResourceEditor(parentResourceId, user, client) : await requireResourceRead(parentResourceId, user, client);
    if (!edit.ok) return edit;
    return { ok: true, context: { projectId: parent.context.projectId } };
  }

  if (user?.userId) return { ok: true, context: { projectId: null } };
  return { ok: false, status: 403, error: { code: 'RESOURCE_ACCESS_REQUIRED', message: 'Authentication required' } };
}
