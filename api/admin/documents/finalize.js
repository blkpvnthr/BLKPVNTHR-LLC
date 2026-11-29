/** POST /api/admin/documents/finalize — after the browser uploads to the signed URL,
 *  record the client SHA-256 + actual size, write an immutable version row, and
 *  surface duplicate-content warnings. Handles both first upload and revisions
 *  (when `path` differs from the stored path, the version is incremented). */
import { serverClient } from '../../_lib/supabase.js';
import { readJson, json } from '../../_lib/http.js';
import { checkCsrf } from '../../_lib/csrf.js';

const ORG = '0b1c0000-0000-0000-0000-000000000001';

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
  const sha256 = typeof b.sha256 === 'string' && /^[a-f0-9]{64}$/.test(b.sha256) ? b.sha256 : null;
  const size = Number(b.file_size) || null;

  const { data: doc, error: le } = await supabase
    .schema('documents')
    .from('documents')
    .select('id,version,storage_object_path,pending_path,row_version')
    .eq('id', b.document_id)
    .maybeSingle();
  if (le || !doc) return json(res, 404, { error: 'document_not_found' });

  // A revision is driven ONLY by the server-recorded pending_path (set by version.js);
  // any client-supplied path is ignored to prevent arbitrary storage-path rebinding.
  const isRevision = !!doc.pending_path;
  const effectivePath = isRevision ? doc.pending_path : doc.storage_object_path;
  const newVersion = isRevision ? doc.version + 1 : doc.version;
  const patch = { sha256, file_size: size, verification_status: 'unverified', version: newVersion };
  if (isRevision) {
    patch.storage_object_path = doc.pending_path;
    patch.pending_path = null;
  }

  const { error: ue } = await supabase
    .schema('documents')
    .from('documents')
    .update(patch)
    .eq('id', doc.id);
  if (ue) {
    console.error('[doc.finalize.update]', ue.message);
    return json(res, 400, { error: 'finalize_failed' });
  }

  // Immutable version row.
  const { error: ve } = await supabase
    .schema('documents')
    .from('document_versions')
    .insert({
      organization_id: ORG,
      document_id: doc.id,
      version: newVersion,
      storage_object_path: effectivePath,
      sha256,
      file_size: size,
      notes: isRevision ? 'Revision' : 'Initial upload'
    });
  if (ve) console.error('[doc.finalize.version]', ve.message); // non-fatal

  // Duplicate-content detection (warn only).
  let duplicate = null;
  if (sha256) {
    const { data: dup } = await supabase
      .schema('documents')
      .from('documents')
      .select('id,title')
      .eq('sha256', sha256)
      .is('deleted_at', null)
      .neq('id', doc.id)
      .limit(1)
      .maybeSingle();
    if (dup) duplicate = dup;
  }
  return json(res, 200, { ok: true, version: newVersion, duplicate });
}
