/** GET /api/admin/documents/download?id= — short-lived signed download URL for a
 *  document's object (RLS: documents.read + MFA via the Storage policy). Records an
 *  export audit event via the definer RPC. */
import { serverClient } from '../../_lib/supabase.js';
import { json } from '../../_lib/http.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return json(res, 405, { error: 'method_not_allowed' });
  }
  const supabase = serverClient(req, res);
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return json(res, 401, { error: 'unauthorized' });

  const url = new URL(req.url, 'http://local');
  const id = url.searchParams.get('id');
  if (!id) return json(res, 400, { error: 'missing_id' });

  const { data: doc } = await supabase
    .schema('documents')
    .from('documents')
    .select('storage_object_path,original_filename,mime_type')
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle();
  if (!doc || !doc.storage_object_path) return json(res, 404, { error: 'not_found' });

  const signed = await supabase.storage
    .from('documents')
    .createSignedUrl(doc.storage_object_path, 120, { download: doc.original_filename || true });
  if (signed.error) {
    console.error('[doc.download]', signed.error.message);
    return json(res, 400, { error: 'download_failed' });
  }
  try {
    await supabase.rpc('log_export', {
      p_schema: 'documents',
      p_table: 'documents',
      p_format: 'download',
      p_rows: 1,
      p_scope: id
    });
  } catch (e) {
    /* non-fatal */
  }
  return json(res, 200, { url: signed.data.signedUrl, filename: doc.original_filename, mime: doc.mime_type });
}
