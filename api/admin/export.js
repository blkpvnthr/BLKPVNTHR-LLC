/**
 * GET /api/admin/export?resource=…&format=csv|xlsx|docx&q&archived&sort&dir
 *     &f_<col>=…&cols=a,b,c&ids=…&range_col=…&from=…&to=…
 * Streams the authorized result set (RLS-scoped) as CSV / XLSX / DOCX.
 * Enforces the dedicated exports.run permission, applies an app-layer rate limit,
 * formats money (fixed 2dp + true numeric cells) and dates, signals truncation,
 * and records a tamper-resistant audit event via the SECURITY DEFINER log_export RPC.
 */
import { serverClient } from '../_lib/supabase.js';
import { getResource } from '../_lib/resources.js';
import { toCsv, toXlsx, toDocx, MIME } from '../_lib/exporters.js';
import { toPdf } from '../_lib/pdf.js';

const MAX_ROWS = 5000;
const FORMATS = new Set(['csv', 'xlsx', 'docx', 'pdf']);

function cell(type, raw) {
  if (raw === null || raw === undefined) return { v: '' };
  if (type.money) {
    const num = Number(raw);
    return Number.isFinite(num) ? { v: num.toFixed(2), n: num } : { v: String(raw) };
  }
  if (type.type === 'number') {
    const num = Number(raw);
    return { v: String(raw), n: Number.isFinite(num) ? num : undefined };
  }
  if (type.type === 'date') return { v: String(raw).slice(0, 10) };
  if (type.type === 'datetime') return { v: String(raw).replace('T', ' ').slice(0, 19) };
  if (Array.isArray(raw)) return { v: raw.join('; ') };
  if (type.type === 'json' || typeof raw === 'object') {
    try {
      return { v: JSON.stringify(raw) };
    } catch (e) {
      return { v: String(raw) };
    }
  }
  return { v: String(raw) };
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.statusCode = 405;
    return res.end('method_not_allowed');
  }

  const supabase = serverClient(req, res);
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) {
    res.statusCode = 401;
    return res.end('unauthorized');
  }

  const url = new URL(req.url, 'http://local');
  const r = getResource(url.searchParams.get('resource'));
  if (!r) {
    res.statusCode = 404;
    return res.end('unknown_resource');
  }
  const format = (url.searchParams.get('format') || 'csv').toLowerCase();
  if (!FORMATS.has(format)) {
    res.statusCode = 400;
    return res.end('unsupported_format');
  }

  // Dedicated export authorization (stronger gate than per-resource read).
  const { data: me } = await supabase.rpc('me');
  const perms = (me?.memberships || []).flatMap((m) => m.permissions || []);
  if (!perms.includes('exports.run')) {
    res.statusCode = 403;
    return res.end('forbidden');
  }

  // App-layer rate limit (defence-in-depth alongside the edge WAF).
  const { data: allowed } = await supabase.rpc('rl_hit', {
    p_bucket: 'export:' + user.id,
    p_limit: 30,
    p_window_secs: 60
  });
  if (allowed === false) {
    res.statusCode = 429;
    return res.end('rate_limited');
  }

  // Column selection (server-intersected allow-list) — default to all.
  let cols = r.columns;
  const colsParam = (url.searchParams.get('cols') || '').trim();
  if (colsParam) {
    const requested = colsParam.split(',').map((c) => c.trim());
    const chosen = requested.filter((c) => r.columns.includes(c));
    if (chosen.length) cols = chosen;
  }

  let query = supabase.schema(r.schema).from(r.table).select(cols.join(','));
  if (!r.appendOnly)
    query =
      url.searchParams.get('archived') === '1'
        ? query.not('deleted_at', 'is', null)
        : query.is('deleted_at', null);
  if (r.scope) for (const [c, v] of Object.entries(r.scope)) query = query.eq(c, v);

  // Equality filters.
  for (const [k, v] of url.searchParams.entries()) {
    if (k.startsWith('f_')) {
      const col = k.slice(2);
      if (r.columns.includes(col) && v) query = query.eq(col, v);
    }
  }
  // Bounded id selection (selected-records scope).
  const idsParam = (url.searchParams.get('ids') || '').trim();
  if (idsParam) {
    const ids = idsParam.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 200);
    if (ids.length) query = query.in('id', ids);
  }
  // Date-range scope on a declared date/datetime column.
  const rangeCol = url.searchParams.get('range_col');
  if (rangeCol && r.columns.includes(rangeCol) && ['date', 'datetime'].includes(r.types[rangeCol]?.type)) {
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    if (from) query = query.gte(rangeCol, from);
    if (to) query = query.lte(rangeCol, to);
  }
  // Search.
  const q = (url.searchParams.get('q') || '').trim();
  if (q && r.searchable.length) {
    const safe = q.replace(/[^A-Za-z0-9 _-]/g, ' ').trim(); // allowlist: no PostgREST filter metachars
    if (safe) query = query.or(r.searchable.map((c) => `${c}.ilike.%${safe}%`).join(','));
  }
  let sort = url.searchParams.get('sort');
  if (!sort || !r.sortable.includes(sort)) sort = r.defaultSort.col;
  query = query.order(sort, { ascending: url.searchParams.get('dir') === 'asc' }).limit(MAX_ROWS);

  const { data, error } = await query;
  if (error) {
    console.error('[export]', error.message);
    res.statusCode = 400;
    return res.end('export_failed');
  }

  const rows = data || [];
  const truncated = rows.length === MAX_ROWS;
  const header = cols.map((c) => r.labels[c] || c);
  const matrix = rows.map((row) => cols.map((c) => cell(r.types[c] || { type: 'text' }, row[c])));

  const scope = idsParam ? 'ids' : colsParam ? 'columns' : rangeCol ? 'date-range' : q ? 'search' : 'all';
  let body;
  if (format === 'csv') body = Buffer.from(toCsv(header, matrix), 'utf8');
  else if (format === 'xlsx') body = toXlsx(header, matrix);
  else if (format === 'docx') body = toDocx(`${r.table} export`, header, matrix);
  else
    body = toPdf({
      title: `${r.table.replace(/_/g, ' ')} — export`,
      meta: [
        { label: 'Generated', value: new Date().toISOString().slice(0, 19).replace('T', ' ') + ' UTC' },
        { label: 'Records', value: String(rows.length) + (truncated ? ' (truncated at ' + MAX_ROWS + ')' : '') },
        { label: 'Scope', value: scope },
        { label: 'Schema', value: `${r.schema}.${r.table}` }
      ],
      header,
      rows: matrix,
      confidentiality: 'Internal — BLKPVNTHR LLC'
    });

  // Tamper-resistant audit via definer RPC (client INSERT on audit_logs is revoked).
  try {
    await supabase.rpc('log_export', {
      p_schema: r.schema,
      p_table: r.table,
      p_format: format,
      p_rows: rows.length,
      p_scope: idsParam ? 'ids' : colsParam ? 'columns' : rangeCol ? 'date-range' : q ? 'search' : 'all'
    });
  } catch (e) {
    /* non-fatal */
  }

  const fname = `${r.table}-${new Date().toISOString().slice(0, 10)}.${format}`;
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME[format]);
  res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
  res.setHeader('Cache-Control', 'no-store');
  if (truncated) res.setHeader('X-Export-Truncated', String(MAX_ROWS));
  res.end(body);
}
