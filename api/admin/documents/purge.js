/** Controlled permanent deletion of a document (owner-authorized retention workflow).
 *   GET  ?id= → validation preview (retention eligibility, legal hold, dependencies)
 *   POST { id } → execute: re-validates atomically + deletes metadata (execute_document_purge
 *        RPC, requires purge.execute + MFA), THEN removes the Storage object via the Storage
 *        API (requires documents.delete + MFA). Direct Storage requests cannot bypass this. */
import { serverClient } from '../../_lib/supabase.js';
import { readJson, json } from '../../_lib/http.js';
import { checkCsrf } from '../../_lib/csrf.js';

export default async function handler(req, res) {
  const supabase = serverClient(req, res);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return json(res, 401, { error: 'unauthorized' });

  if (req.method === 'GET') {
    const url = new URL(req.url, 'http://local');
    const id = url.searchParams.get('id');
    if (!id) return json(res, 400, { error: 'missing_id' });
    const { data, error } = await supabase.rpc('validate_purge', { p_schema: 'documents', p_table: 'documents', p_record_id: id });
    if (error) return json(res, 400, { error: 'validate_failed' });
    return json(res, 200, { validation: data });
  }

  if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return json(res, 405, { error: 'method_not_allowed' }); }
  if (!checkCsrf(req)) return json(res, 403, { error: 'csrf_failed' });
  const b = await readJson(req);
  if (!b.id) return json(res, 400, { error: 'missing_id' });

  // Atomic DB-side re-validation + metadata deletion (raises if blocked/unauthorized).
  const { data, error } = await supabase.rpc('execute_document_purge', { p_record_id: b.id });
  if (error) {
    const msg = error.message || '';
    if (/unauthorized/.test(msg)) return json(res, 403, { error: 'forbidden' });
    if (/purge_blocked/.test(msg)) return json(res, 409, { error: 'purge_blocked', detail: msg });
    console.error('[doc.purge]', msg);
    return json(res, 400, { error: 'purge_failed' });
  }
  // Physical object removal via the Storage API (RLS: documents.delete + MFA).
  let storage_removed = false;
  if (data && data.storage_object_path) {
    const rm = await supabase.storage.from('documents').remove([data.storage_object_path]);
    storage_removed = !rm.error;
    if (rm.error) console.error('[doc.purge.storage]', rm.error.message); // metadata already gone; object orphaned (recoverable)
  }
  return json(res, 200, { purged: true, storage_removed });
}
