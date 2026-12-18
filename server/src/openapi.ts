// OpenAPI description of the REST API, served at /api/docs.
type Op = [method: string, path: string, summary: string, tag: string, access?: 'Viewer' | 'Editor' | 'Admin' | 'Public'];

const ops: Op[] = [
  ['post', '/auth/login', 'Sign in with username or email and password', 'Auth', 'Public'],
  ['post', '/auth/logout', 'Sign out', 'Auth', 'Public'],
  ['get', '/auth/me', 'Current user', 'Auth'],
  ['post', '/auth/change-password', 'Change own password (required on first login)', 'Auth'],

  ['get', '/customers', 'List customers (filters: q, stage, rag, owner, state, city, module, segment, dateField, dateFrom, dateTo, sort, dir, deleted)', 'Customers'],
  ['get', '/customers/columns', 'Available list columns', 'Customers'],
  ['get', '/customers/export', 'Export current list view (format=xlsx|csv, columns=, same filters as list)', 'Customers'],
  ['post', '/customers', 'Create customer', 'Customers', 'Editor'],
  ['get', '/customers/{id}', 'Customer detail', 'Customers'],
  ['patch', '/customers/{id}', 'Update customer fields', 'Customers', 'Editor'],
  ['delete', '/customers/{id}', 'Soft-delete customer', 'Customers', 'Admin'],
  ['post', '/customers/{id}/restore', 'Restore deleted customer', 'Customers', 'Admin'],
  ['post', '/customers/{id}/stage', 'Change stage (dryRun=true to validate only)', 'Customers', 'Editor'],
  ['get', '/customers/{id}/history', 'Stage history (append-only)', 'Customers'],
  ['get', '/customers/{id}/modules', 'Modules in scope', 'Customers'],
  ['put', '/customers/{id}/modules', 'Replace modules in scope and their status', 'Customers', 'Editor'],
  ['post', '/customers/{id}/contacts', 'Add customer contact', 'Customers', 'Editor'],
  ['patch', '/customers/{id}/contacts/{contactId}', 'Update contact', 'Customers', 'Editor'],
  ['delete', '/customers/{id}/contacts/{contactId}', 'Delete contact', 'Customers', 'Editor'],
  ['put', '/customers/{id}/members', 'Replace internal team members', 'Customers', 'Editor'],
  ['post', '/customers/{id}/follow', 'Follow customer (notifications)', 'Customers'],
  ['delete', '/customers/{id}/follow', 'Unfollow customer', 'Customers'],
  ['post', '/customers/{id}/logo', 'Upload logo (multipart "file")', 'Customers', 'Editor'],
  ['get', '/customers/{id}/logo', 'Logo image', 'Customers'],
  ['get', '/customers/{id}/activity', 'Audit trail for customer', 'Customers'],

  ['get', '/customers/{id}/tasks', 'Tasks and milestones', 'Tasks'],
  ['post', '/customers/{id}/tasks', 'Create task', 'Tasks', 'Editor'],
  ['patch', '/tasks/{taskId}', 'Update task', 'Tasks', 'Editor'],
  ['delete', '/tasks/{taskId}', 'Delete task (soft)', 'Tasks', 'Editor'],
  ['get', '/customers/{id}/issues', 'Issues, blockers, risks', 'Issues'],
  ['post', '/customers/{id}/issues', 'Raise issue', 'Issues', 'Editor'],
  ['patch', '/issues/{issueId}', 'Update issue', 'Issues', 'Editor'],
  ['delete', '/issues/{issueId}', 'Delete issue (soft)', 'Issues', 'Editor'],
  ['get', '/customers/{id}/updates', 'Weekly status updates', 'Status updates'],
  ['post', '/customers/{id}/updates', 'Log weekly status update', 'Status updates', 'Editor'],
  ['delete', '/updates/{updateId}', 'Delete status update (soft)', 'Status updates', 'Editor'],
  ['get', '/customers/{id}/documents', 'Documents and links', 'Documents'],
  ['post', '/customers/{id}/documents', 'Upload file (multipart "file") or add link (url)', 'Documents', 'Editor'],
  ['get', '/documents/{docId}/download', 'Download file', 'Documents'],
  ['delete', '/documents/{docId}', 'Delete document (soft)', 'Documents', 'Editor'],
  ['get', '/customers/{id}/comments', 'Comments', 'Comments'],
  ['post', '/customers/{id}/comments', 'Post comment (@username mentions notify)', 'Comments', 'Editor'],
  ['delete', '/comments/{commentId}', 'Delete own comment', 'Comments', 'Editor'],

  ['get', '/dashboard', 'Dashboard KPIs, funnel, charts, needs attention (same filters as list)', 'Dashboard'],
  ['get', '/reports/weekly', 'Weekly status report (weekEnding, customerId, format=json|xlsx|pdf)', 'Reports'],
  ['get', '/reports/ageing', 'Stage ageing report (threshold, format)', 'Reports'],
  ['get', '/reports/variance', 'Planned vs actual variance (format)', 'Reports'],

  ['get', '/me/notifications', 'My notifications', 'Notifications'],
  ['get', '/me/notifications/unread-count', 'Unread count', 'Notifications'],
  ['post', '/me/notifications/{id}/read', 'Mark one read', 'Notifications'],
  ['post', '/me/notifications/read-all', 'Mark all read', 'Notifications'],
  ['get', '/me/saved-filters', 'My saved filters', 'Saved filters'],
  ['post', '/me/saved-filters', 'Save filter (same name overwrites)', 'Saved filters'],
  ['delete', '/me/saved-filters/{id}', 'Delete saved filter', 'Saved filters'],

  ['get', '/lookups/users', 'Active users (for pickers and @mentions)', 'Lookups'],
  ['get', '/lookups/stages', 'Stage definitions', 'Lookups'],
  ['get', '/lookups/modules', 'Module master', 'Lookups'],
  ['get', '/lookups/settings', 'Settings', 'Lookups'],

  ['get', '/admin/users', 'Users', 'Admin', 'Admin'],
  ['post', '/admin/users', 'Create user (returns temporary password)', 'Admin', 'Admin'],
  ['patch', '/admin/users/{id}', 'Update user role / status', 'Admin', 'Admin'],
  ['post', '/admin/users/{id}/reset-password', 'Reset password (returns temporary password)', 'Admin', 'Admin'],
  ['post', '/admin/users/{id}/unlock', 'Unlock locked account', 'Admin', 'Admin'],
  ['get', '/admin/users/template', 'User bulk-upload template', 'Admin', 'Admin'],
  ['post', '/admin/users/bulk', 'Bulk-create users from Excel', 'Admin', 'Admin'],
  ['post', '/admin/stages', 'Add stage', 'Admin', 'Admin'],
  ['patch', '/admin/stages/{id}', 'Edit stage', 'Admin', 'Admin'],
  ['post', '/admin/modules', 'Add module', 'Admin', 'Admin'],
  ['patch', '/admin/modules/{id}', 'Edit module and aliases', 'Admin', 'Admin'],
  ['put', '/admin/settings', 'Update settings (RAG warning days, notifications)', 'Admin', 'Admin'],
  ['get', '/admin/audit', 'Audit log', 'Admin', 'Admin'],
  ['get', '/admin/deleted', 'Deleted records', 'Admin', 'Admin'],
  ['post', '/admin/restore/{type}/{id}', 'Restore deleted record', 'Admin', 'Admin'],

  ['get', '/import/template', 'Blank import template', 'Import', 'Admin'],
  ['post', '/import/preview', 'Upload .xlsx and get validated preview', 'Import', 'Admin'],
  ['get', '/import/jobs', 'Import log', 'Import', 'Admin'],
  ['get', '/import/jobs/{id}', 'Import job detail', 'Import', 'Admin'],
  ['post', '/import/jobs/{id}/confirm', 'Run import with mappings', 'Import', 'Admin'],
  ['post', '/import/jobs/{id}/cancel', 'Cancel preview', 'Import', 'Admin'],
];

export function buildOpenApi() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const [method, p, summary, tag, access = 'Viewer'] of ops) {
    const params = [...p.matchAll(/\{(\w+)\}/g)].map((m) => ({ name: m[1], in: 'path', required: true, schema: { type: m[1] === 'type' ? 'string' : 'integer' } }));
    paths[p] ??= {};
    paths[p][method] = {
      tags: [tag],
      summary,
      description: access === 'Public' ? 'No sign-in required.' : `Minimum role: ${access}.`,
      parameters: params.length ? params : undefined,
      security: access === 'Public' ? [] : undefined,
      responses: {
        '200': { description: 'OK' },
        '400': { description: 'Validation error', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        '401': { description: 'Not signed in' },
        '403': { description: 'Not allowed for this role or customer' },
        '404': { description: 'Not found' },
      },
    };
  }
  return {
    openapi: '3.0.3',
    info: {
      title: 'Customer Implementation Status Tracker API',
      version: '1.0.0',
      description: 'Internal API. Sign in with POST /auth/login; the session is an httpOnly cookie. Dates are YYYY-MM-DD (IST calendar days).',
    },
    servers: [{ url: '/api' }],
    security: [{ cookieAuth: [] }],
    components: {
      securitySchemes: { cookieAuth: { type: 'apiKey', in: 'cookie', name: 'cit_session' } },
      schemas: { Error: { type: 'object', properties: { error: { type: 'string' }, code: { type: 'string' } } } },
    },
    paths,
  };
}
