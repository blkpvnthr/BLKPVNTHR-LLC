/** GET /api/admin/documents/zip?ids=a,b,c — bundle selected documents into a ZIP with
 *  a manifest.json (title, filename, SHA-256, size). RLS-scoped; bounded to 25 files /
 *  50 MiB total to stay within function limits. Records an export audit event. */
import { serverClient } from '../../_lib/supabase.js';
import { json } from '../../_lib/http.js';
import { zipSync } from '../../_lib/zip.js';

const MAX_FILES = 25;
const MAX_TOTAL = 52428800; // 50 MiB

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
  const ids = (url.searchParams.get('ids') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, MAX_FILES);
  if (!ids.length) return json(res, 400, { error: 'no_ids' });

  const { data: docs, error } = await supabase
    .schema('documents')
    .from('documents')
    .select('id,title,original_filename,storage_object_path,sha256,file_size')
    .in('id', ids)
    .is('deleted_at', null);
  if (error) {
    console.error('[doc.zip.list]', error.message);
    return json(res, 400, { error: 'list_failed' });
  }
  if (!docs || !docs.length) return json(res, 404, { error: 'not_found' });

  const entries = [];
  const manifest = { generated_at: new Date().toISOString(), documents: [] };
  let total = 0;
  const used = {};
  for (const d of docs || []) {
    if (!d.storage_object_path) continue;
    total += Number(d.file_size) || 0;
    if (total > MAX_TOTAL) return json(res, 413, { error: 'archive_too_large' });
    const dl = await supabase.storage.from('documents').download(d.storage_object_path);
    if (dl.error) continue;
    const buf = Buffer.from(await dl.data.arrayBuffer());
    let name = d.original_filename || d.title || d.id;
    if (used[name]) name = `${d.id.slice(0, 8)}-${name}`;
    used[name] = 1;
    entries.push({ name, data: buf });
    manifest.documents.push({
      title: d.title,
      filename: name,
      sha256: d.sha256,
      size: d.file_size
    });
  }
  if (!entries.length) return json(res, 400, { error: 'no_readable_objects' });
  entries.push({ name: 'manifest.json', data: JSON.stringify(manifest, null, 2) });

  const zip = zipSync(entries);
  try {
    await supabase.rpc('log_export', {
      p_schema: 'documents',
      p_table: 'documents',
      p_format: 'zip',
      p_rows: manifest.documents.length,
      p_scope: 'bundle'
    });
  } catch (e) {
    /* non-fatal */
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="documents-${new Date().toISOString().slice(0, 10)}.zip"`);
  res.setHeader('Cache-Control', 'no-store');
  res.end(zip);
}
