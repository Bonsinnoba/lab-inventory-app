import { pool } from '../db.js';

export const PERMISSIONS = Object.freeze([
  'inventory.view', 'inventory.create', 'inventory.edit', 'inventory.delete', 'inventory.adjust_stock', 'inventory.import',
  'projects.view', 'projects.create', 'projects.edit', 'projects.delete', 'projects.manage_members', 'projects.manage_owner',
  'finance.view', 'finance.view_sensitive', 'finance.create_income', 'finance.create_expense', 'finance.edit', 'finance.delete', 'finance.import',
  'reports.view', 'reports.export', 'audit.view',
  'users.view', 'users.create', 'users.edit', 'users.manage_permissions', 'users.manage_roles', 'users.reset_password',
  'engineering.view', 'engineering.create', 'engineering.edit', 'engineering.delete',
  'automation.view', 'automation.run',
  'notes.view', 'notes.create', 'notes.edit', 'notes.delete',
  'resources.view', 'resources.create', 'resources.edit', 'resources.delete',
]);

// Ordinary laboratory reads are available to every authenticated active account.
// Financial, audit and user-management views remain separately permissioned.
export const LAB_WIDE_READ_PERMISSIONS = new Set(['inventory.view','projects.view','engineering.view','automation.view','notes.view','resources.view']);

const ROLE_BASELINES = Object.freeze({
  admin: new Set(PERMISSIONS),
  researcher: new Set(['inventory.view', 'inventory.create', 'inventory.edit', 'inventory.adjust_stock', 'projects.view', 'projects.create', 'projects.edit', 'finance.view', 'finance.create_expense', 'reports.view', 'reports.export', 'engineering.view', 'engineering.create', 'engineering.edit', 'engineering.delete', 'automation.view', 'automation.run', 'notes.view', 'notes.create', 'notes.edit', 'notes.delete', 'resources.view', 'resources.create', 'resources.edit', 'resources.delete']),
  technician: new Set(['inventory.view', 'inventory.create', 'inventory.edit', 'inventory.adjust_stock', 'projects.view', 'finance.view', 'reports.view', 'engineering.view', 'engineering.create', 'engineering.edit', 'automation.view', 'notes.view', 'notes.create', 'notes.edit', 'resources.view', 'resources.create', 'resources.edit']),
  member: new Set(['inventory.view', 'projects.view', 'finance.view', 'reports.view', 'engineering.view', 'automation.view', 'notes.view', 'notes.create', 'notes.edit', 'resources.view', 'resources.create', 'resources.edit']),
  viewer: new Set(['inventory.view', 'projects.view', 'finance.view', 'reports.view', 'engineering.view', 'automation.view', 'notes.view', 'resources.view']),
});

export function rolePermissions(role) { return new Set(ROLE_BASELINES[role] || []); }

export function canReadOrdinaryLabData(permission, permissions) {
  return LAB_WIDE_READ_PERMISSIONS.has(permission) || permissions.has(permission);
}

// Explicit projection: future database columns are not exposed to ordinary readers
// unless they have been reviewed and added here.
export const ORDINARY_PROJECT_FIELDS = Object.freeze([
  'id','name','status','description','priority','start_date','due_date',
  'owner_id','review_status','visibility','created_at','updated_at','lifecycle_revision','inventory_settlement'
]);

export const STANDARD_PROJECT_FINANCIAL_FIELDS = Object.freeze(['budget','total_spent','actual_expense','project_income','allocated_inventory_value','budget_remaining','net_spend']);

export function projectFinancialProjection(project, permissions) {
  const fields = canReadSensitiveFinance(permissions) ? Object.keys(project) :
    permissions.has('finance.view') ? [...ORDINARY_PROJECT_FIELDS,...STANDARD_PROJECT_FINANCIAL_FIELDS] : ORDINARY_PROJECT_FIELDS;
  return Object.fromEntries(fields.filter(field => Object.hasOwn(project,field)).map(field => [field,project[field]]));
}

export function projectFinancialSummaryProjection(summary, permissions) {
  if (!permissions.has('finance.view')) return null;
  if (canReadSensitiveFinance(permissions)) return {...summary};
  const fields = ['project_id','name','budget','actual_expense','project_income','net_spend','allocated_inventory_value','budget_remaining','budget_used_percent'];
  return Object.fromEntries(fields.filter(field => Object.hasOwn(summary,field)).map(field => [field,summary[field]]));
}

export async function getUserPermissions(userId, role, { client = pool, lock = false } = {}) {
  const permissions = rolePermissions(role);
  // Administrator access is defined by the role baseline and is not reduced by
  // per-user overrides. Overrides remain available for non-administrator roles.
  if (role === 'admin') return permissions;
  const result = await client.query('SELECT permission, effect FROM user_permission_overrides WHERE user_id = $1' + (lock ? ' FOR SHARE' : ''), [userId]);
  for (const row of result.rows) { if (row.effect === 'grant') permissions.add(row.permission); if (row.effect === 'deny') permissions.delete(row.permission); }
  return permissions;
}

export function hasPermission(permission) {
  return async (req, res, next) => {
    if (!req.user?.userId) return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Authentication required' } });
    try {
      const user = await pool.query('SELECT role, is_active FROM users WHERE id = $1', [req.user.userId]);
      if (!user.rowCount || !user.rows[0].is_active) return res.status(403).json({ error: { code: 'ACCOUNT_DISABLED', message: 'Account is disabled' } });
      const permissions = await getUserPermissions(req.user.userId, user.rows[0].role);
      if (permission === 'audit.view' && user.rows[0].role !== 'admin') return res.status(403).json({ error: { code: 'ADMIN_ROLE_REQUIRED', message: 'Audit records are restricted to administrators' } });
      if (!permissions.has(permission) && !LAB_WIDE_READ_PERMISSIONS.has(permission)) return res.status(403).json({ error: { code: 'PERMISSION_DENIED', message: `Permission required: ${permission}`, permission } });

      // Role management is granular, but administrator assignment remains an
      // administrator-only operation. Otherwise a delegated role manager could
      // grant themselves admin indirectly by creating or promoting an account.
      if ((permission === 'users.create' || permission === 'users.edit') &&
          req.body?.role === 'admin' && user.rows[0].role !== 'admin') {
        return res.status(403).json({ error: { code: 'ADMIN_ROLE_REQUIRED', message: 'Only an administrator can assign the admin role', permission: 'users.manage_roles' } });
      }

      req.permissions = permissions; next();
    } catch (err) { next(err); }
  };
}

export { ROLE_BASELINES };

// Explicit safe fields for expense transaction reads and mutation echoes.
export function transactionResponseProjection(transaction, permissions) {
  if (canReadSensitiveFinance(permissions)) return {...transaction};
  const fields = ['id','type','direction','amount','date','vendor','supplier_id','notes','item_id','project_id','logged_by','created_at','updated_at'];
  return Object.fromEntries(fields.filter(field => Object.hasOwn(transaction,field)).map(field => [field,transaction[field]]));
}

// Financial detail access always requires both grants; a sensitive-only override is insufficient.
export function canReadSensitiveFinance(permissions) {
  return permissions.has('finance.view') && permissions.has('finance.view_sensitive');
}
