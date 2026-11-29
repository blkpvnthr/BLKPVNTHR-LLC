/** GET /api/admin/documents/list?folder_id&q&archived&page&pageSize — documents in a
 *  folder (RLS-scoped), with search, archived toggle and pagination. */
import { serverClient } from '../../_lib/supabase.js';
import { json } from '../../_lib/http.js';

const COLS =
  'id,title,original_filename,mime_type,file_size,category,confidentiality,version,approval_status,verification_status,expiration_date,tags,sha256,folder_id,status,created_at,updated_at,row_version';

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
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(url.searchParams.get('pageSize') || '25', 10) || 25));
  const archived = url.searchParams.get('archived') === '1';
  const folderId = url.searchParams.get('folder_id');
  const q = (url.searchParams.get('q') || '').trim();

  let query = supabase.schema('documents').from('documents').select(COLS, { count: 'exact' });
  query = archived ? query.not('deleted_at', 'is', null) : query.is('deleted_at', null);
  if (folderId === 'root') query = query.is('folder_id', null);
  else if (folderId && /^[0-9a-f-]{36}$/.test(folderId)) query = query.eq('folder_id', folderId);
  if (q) {
    const safe = q.replace(/[^A-Za-z0-9 _-]/g, ' ').trim(); // allowlist: no PostgREST filter metachars
    if (safe) query = query.or(`title.ilike.%${safe}%,original_filename.ilike.%${safe}%,category.ilike.%${safe}%`);
  }
  const from = (page - 1) * pageSize;
  query = query.order('created_at', { ascending: false }).range(from, from + pageSize - 1);

  const { data, count, error } = await query;
  if (error) {
    console.error('[documents.list]', error.message);
    return json(res, 400, { error: 'list_failed' });
  }
  return json(res, 200, { rows: data || [], total: count || 0, page, pageSize });
}
