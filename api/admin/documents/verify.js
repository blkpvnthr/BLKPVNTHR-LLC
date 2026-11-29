/** POST /api/admin/documents/verify — server-side SHA-256 integrity check: downloads
 *  the object, recomputes the digest, compares to the stored hash, and records
 *  verification_status (verified | failed). */
import { serverClient } from '../../_lib/supabase.js';
import { readJson, json } from '../../_lib/http.js';
import { checkCsrf } from '../../_lib/csrf.js';
import crypto from 'node:crypto';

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
  if (!b.id) return json(res, 400, { error: 'missing_id' });
  const { data: doc } = await supabase
    .schema('documents')
    .from('documents')
    .select('id,storage_object_path,sha256')
    .eq('id', b.id)
    .is('deleted_at', null)
    .maybeSingle();
  if (!doc || !doc.storage_object_path) return json(res, 404, { error: 'not_found' });
  if (!doc.sha256) return json(res, 400, { error: 'no_stored_hash' });

  const dl = await supabase.storage.from('documents').download(doc.storage_object_path);
  if (dl.error) {
    console.error('[doc.verify.download]', dl.error.message);
    return json(res, 400, { error: 'object_unreadable' });
  }
  const buf = Buffer.from(await dl.data.arrayBuffer());
  const actual = crypto.createHash('sha256').update(buf).digest('hex');
  const match = actual === doc.sha256;
  await supabase
    .schema('documents')
    .from('documents')
    .update({ verification_status: match ? 'verified' : 'failed' })
    .eq('id', doc.id);
  return json(res, 200, { ok: true, match, status: match ? 'verified' : 'failed', actual });
}
