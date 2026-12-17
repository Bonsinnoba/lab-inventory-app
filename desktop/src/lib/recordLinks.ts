type RecordReference = { type: string; id: string; project_id?: string | null };

const aliases: Record<string, string> = {
  items: 'item', notes: 'note', resources: 'resource', projects: 'project', tasks: 'task',
  experiments: 'experiment', blocks: 'block', transactions: 'transaction', users: 'user',
  findings: 'finding', locations: 'location',
};

const validId = (id: unknown): id is string => typeof id === 'string' && /^[\w-]{1,128}$/.test(id);

export function linkedRecordId(search: string) {
  const value = new URLSearchParams(search).get('focus');
  return validId(value) ? value : null;
}

export function recordDestination({ type, id, project_id }: RecordReference): string | null {
  if (!validId(id)) return null;
  const query = `?${new URLSearchParams({ focus: id })}`;
  switch (Object.hasOwn(aliases, type) ? aliases[type] : type) {
    case 'item': return `/inventory/${id}`;
    case 'project': return `/projects/${id}`;
    case 'resource': return `/resources${query}`;
    case 'note': return `/notebook${query}`;
    case 'transaction': return `/financials/ledger${query}`;
    case 'user': return `/users${query}`;
    case 'finding': return `/knowledge${query}`;
    case 'location': return `/inventory${query}`;
    case 'task': return validId(project_id) ? `/projects/${project_id}/tasks${query}` : null;
    case 'experiment': return validId(project_id) ? `/projects/${project_id}/experiments${query}` : null;
    case 'block': return validId(project_id) ? `/projects/${project_id}/canvas${query}` : null;
    default: return null;
  }
}
