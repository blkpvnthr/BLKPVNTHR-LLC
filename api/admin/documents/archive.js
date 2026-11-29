/** POST /api/admin/documents/archive — soft-delete (archive) or restore a document.
 *  The Storage object is retained; only the metadata row is flagged. */
import { serverClient } from '../../_lib/supabase.js';
import { readJson, json } from '../../_lib/http.js';
import { checkCsrf } from '../../_lib/csrf.js';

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
  if (!b.id || (b.action !== 'archive' && b.action !== 'restore'))
    return json(res, 400, { error: 'bad_request' });
  const patch =
    b.action === 'archive'
      ? { deleted_at: new Date().toISOString(), deleted_by: user.id, status: 'archived' }
      : { deleted_at: null, deleted_by: null, status: 'active' };
  let upd = supabase.schema('documents').from('documents').update(patch).eq('id', b.id);
  if (b.rowVersion != null) upd = upd.eq('row_version', b.rowVersion);
  const { data, error } = await upd.select('id').maybeSingle();
  if (error) {
    console.error('[doc.archive]', error.message);
    return json(res, 400, { error: b.action + '_failed' });
  }
  if (!data) return json(res, 409, { error: 'conflict' });
  return json(res, 200, { ok: true });
}
