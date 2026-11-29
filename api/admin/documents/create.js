/** POST /api/admin/documents/create — register a document's metadata and mint a
 *  short-lived signed upload URL. The browser uploads the bytes directly to Storage
 *  (Vercel function bodies are size-capped), then calls /finalize. RLS (documents.write
 *  + MFA) gates both the row insert and the signed upload. */
import { serverClient } from '../../_lib/supabase.js';
import { readJson, json } from '../../_lib/http.js';
import { checkCsrf } from '../../_lib/csrf.js';
import crypto from 'node:crypto';

const ORG = '0b1c0000-0000-0000-0000-000000000001';
const MAX = 52428800; // 50 MiB (bucket limit)
const MIME_OK =
  /^(application\/pdf|image\/(png|jpeg|gif|webp|svg\+xml)|application\/(msword|vnd\.openxmlformats-officedocument\.[a-z.]+|vnd\.ms-excel|vnd\.ms-powerpoint|zip|json)|text\/(plain|csv|markdown))$/;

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
  const title = (b.title || '').trim();
  const filename = safeName(b.filename);
  const size = Number(b.file_size) || 0;
  const mime = String(b.mime_type || '');
  if (!title) return json(res, 400, { error: 'title_required' });
  if (size <= 0 || size > MAX) return json(res, 400, { error: 'invalid_size' });
  if (mime && !MIME_OK.test(mime)) return json(res, 400, { error: 'unsupported_type' });
  const folderId = b.folder_id && /^[0-9a-f-]{36}$/.test(b.folder_id) ? b.folder_id : null;

  const objId = crypto.randomUUID();
  const path = `${ORG}/${folderId || 'root'}/${objId}-${filename}`;

  const up = await supabase.storage.from('documents').createSignedUploadUrl(path);
  if (up.error) {
    console.error('[doc.create.signurl]', up.error.message);
    return json(res, 400, { error: 'upload_url_failed' });
  }

  const row = {
    organization_id: ORG,
    folder_id: folderId,
    title,
    original_filename: filename,
    mime_type: mime || null,
    file_size: size,
    storage_object_path: path,
    category: b.category || null,
    confidentiality: ['public', 'internal', 'confidential', 'restricted'].includes(b.confidentiality)
      ? b.confidentiality
      : 'internal',
    tags: Array.isArray(b.tags) ? b.tags.slice(0, 32).map((t) => String(t).slice(0, 48)) : [],
    approval_status: 'draft',
    verification_status: 'unverified',
    version: 1
  };
  const { data, error } = await supabase
    .schema('documents')
    .from('documents')
    .insert(row)
    .select('id,row_version,storage_object_path')
    .single();
  if (error) {
    console.error('[doc.create]', error.message);
    return json(res, 400, { error: 'create_failed' });
  }
  return json(res, 200, {
    document_id: data.id,
    row_version: data.row_version,
    path,
    token: up.data.token,
    signedUrl: up.data.signedUrl
  });
}
