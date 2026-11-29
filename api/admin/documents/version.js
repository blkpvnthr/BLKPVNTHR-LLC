/** POST /api/admin/documents/version — mint a signed upload URL for a NEW version of
 *  an existing document (same folder, new object path). Caller then uploads and calls
 *  /finalize with the returned path to increment the version. */
import { serverClient } from '../../_lib/supabase.js';
import { readJson, json } from '../../_lib/http.js';
import { checkCsrf } from '../../_lib/csrf.js';
import crypto from 'node:crypto';

const ORG = '0b1c0000-0000-0000-0000-000000000001';

function safeName(n) {
  return String(n || 'file').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120) || 'file';
}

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
  if (!b.document_id) return json(res, 400, { error: 'missing_document_id' });
  const { data: doc } = await supabase
    .schema('documents')
    .from('documents')
    .select('id,folder_id,original_filename,version')
    .eq('id', b.document_id)
    .maybeSingle();
  if (!doc) return json(res, 404, { error: 'document_not_found' });

  const filename = safeName(b.filename || doc.original_filename);
  const path = `${ORG}/${doc.folder_id || 'root'}/${crypto.randomUUID()}-${filename}`;
  const up = await supabase.storage.from('documents').createSignedUploadUrl(path);
  if (up.error) {
    console.error('[doc.version.signurl]', up.error.message);
    return json(res, 400, { error: 'upload_url_failed' });
  }
  // Record the server-issued path so finalize can bind it without trusting the client.
  const { error: pe } = await supabase
    .schema('documents')
    .from('documents')
    .update({ pending_path: path })
    .eq('id', doc.id);
  if (pe) {
    console.error('[doc.version.pending]', pe.message);
    return json(res, 400, { error: 'version_failed' });
  }
  return json(res, 200, {
    token: up.data.token,
    signedUrl: up.data.signedUrl,
    next_version: doc.version + 1
  });
}
