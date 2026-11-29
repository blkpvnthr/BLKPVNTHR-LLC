/**
 * Allow-listed data resources for the generic gateway + export endpoints, built
 * from the shared module registry (src/data/admin-modules.mjs). RLS enforces row
 * authorization; this registry bounds which tables/columns are reachable and
 * which columns may be sorted / searched / written.
 */
import { MODULES } from '../../src/data/admin-modules.mjs';

function buildRegistry() {
  const R = {};
  for (const m of MODULES) {
    const fields = m.columns.map((c) => c.key);
    // A module's resource key is `m.resource` when set, else schema.table. This
    // lets several modules (e.g. research initiatives) share one table under
    // distinct keys, each narrowed by a fixed `scope` (col → value). Scope is
    // enforced server-side: filtered on read/export, injected on create, and
    // matched on update/archive so a scoped module can never touch another's rows.
    const key = m.resource || `${m.schema}.${m.table}`;
    // Per-column type metadata so exports format money (fixed 2 decimals + true
    // numeric cells, no float precision loss) and dates (YYYY-MM-DD) correctly.
    // Append-only tables (e.g. audit_logs) have no status/updated_at/row_version/
    // deleted_at; standard record tables do. Only reference columns that exist.
    const stdCols = m.appendOnly
      ? ['id', 'created_at']
      : ['status', 'created_at', 'updated_at', 'row_version', 'id'];
    const stdSortable = m.appendOnly ? ['created_at'] : ['created_at', 'updated_at'];
    const types = { id: { type: 'text' }, created_at: { type: 'datetime' } };
    if (!m.appendOnly) {
      types.status = { type: 'text' };
      types.updated_at = { type: 'datetime' };
      types.row_version = { type: 'number' };
    }
    for (const c of m.columns) types[c.key] = { type: c.type || 'text', money: !!c.money };
    const columns = [...fields];
    for (const c of stdCols) if (!columns.includes(c)) columns.push(c);
    R[key] = {
      schema: m.schema,
      table: m.table,
      read: m.read,
      write: m.write,
      scope: m.scope || null,
      readonly: !!m.readonly, // no create/update/archive (e.g. audit viewer)
      appendOnly: !!m.appendOnly, // no deleted_at column → skip soft-delete filter
      columns,
      labels: Object.fromEntries(m.columns.map((c) => [c.key, c.label || c.key])),
      types,
      writable: m.readonly ? [] : fields,
      searchable: m.columns.filter((c) => c.searchable).map((c) => c.key),
      sortable: [...stdSortable, ...m.columns.filter((c) => c.sortable).map((c) => c.key)],
      defaultSort: { col: 'created_at', dir: 'desc' }
    };
  }
  return R;
}

export const RESOURCES = buildRegistry();

export function getResource(key) {
  return Object.prototype.hasOwnProperty.call(RESOURCES, key) ? RESOURCES[key] : null;
}
