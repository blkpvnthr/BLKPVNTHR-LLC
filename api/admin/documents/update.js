/** POST /api/admin/documents/update — edit document metadata (RLS-enforced,
 *  optimistic concurrency via row_version). Only an allow-listed set of metadata
 *  fields is writable; file bytes/path/hash are not editable here. */
import { serverClient } from '../../_lib/supabase.js';
import { readJson, json } from '../../_lib/http.js';
import { checkCsrf } from '../../_lib/csrf.js';

const WRITABLE = [
  'title',
  'category',
  'confidentiality',
  'tags',
  'approval_status',
  'effective_date',
  'expiration_date',
  'folder_id'
];

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return json(res, 405, { error: 'method_not_allowed' });
  }
  const supabase = serverClient(req, res);
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return json(res, 401, { error: 'unauthorized' });
  if (!checkCsrf(req)) return json(res, 403, { error: 'csrf_failed' });

  const b = await readJson(req);
  if (!b.id || b.rowVersion == null) return json(res, 400, { error: 'missing_id_or_version' });
  const values = b.values || {};
  const patch = {};
  for (const k of WRITABLE) if (values[k] !== undefined) patch[k] = values[k] === '' ? null : values[k];
  if (!Object.keys(patch).length) return json(res, 400, { error: 'no_fields' });

  const { data, error } = await supabase
    .schema('documents')
    .from('documents')
    .update(patch)
    .eq('id', b.id)
    .eq('row_version', b.rowVersion)
    .select('id,row_version')
    .maybeSingle();
  if (error) {
    console.error('[doc.update]', error.message);
    return json(res, 400, { error: 'update_failed' });
  }
  if (!data) return json(res, 409, { error: 'conflict' });
  return json(res, 200, { row: data });
}
