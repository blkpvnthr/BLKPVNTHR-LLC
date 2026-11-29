/** GET  /api/admin/documents/folders — folder tree + per-folder document counts.
 *  POST /api/admin/documents/folders — create a folder { name, parent_id? }. RLS-enforced. */
import { serverClient } from '../../_lib/supabase.js';
import { readJson, json } from '../../_lib/http.js';
import { checkCsrf } from '../../_lib/csrf.js';

const ORG = '0b1c0000-0000-0000-0000-000000000001';

export default async function handler(req, res) {
  const supabase = serverClient(req, res);
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return json(res, 401, { error: 'unauthorized' });

  if (req.method === 'GET') {
    const { data: folders, error } = await supabase
      .schema('documents')
      .from('folders')
      .select('id,parent_id,name,path')
      .is('deleted_at', null)
      .order('path', { ascending: true });
    if (error) {
      console.error('[folders.list]', error.message);
      return json(res, 400, { error: 'list_failed' });
    }
    // Per-folder active document counts (RLS-scoped).
    const { data: docs } = await supabase
      .schema('documents')
      .from('documents')
      .select('folder_id')
      .is('deleted_at', null);
    const counts = {};
    (docs || []).forEach((d) => {
      const k = d.folder_id || 'root';
      counts[k] = (counts[k] || 0) + 1;
    });
    return json(res, 200, { folders: folders || [], counts });
  }

  if (req.method === 'POST') {
    if (!checkCsrf(req)) return json(res, 403, { error: 'csrf_failed' });
    const b = await readJson(req);
    const name = (b.name || '').trim();
    if (!name) return json(res, 400, { error: 'name_required' });
    const parentId = b.parent_id && /^[0-9a-f-]{36}$/.test(b.parent_id) ? b.parent_id : null;
    let path = '/' + name;
    if (parentId) {
      const { data: parent } = await supabase
        .schema('documents')
        .from('folders')
        .select('path')
        .eq('id', parentId)
        .maybeSingle();
      if (parent) path = parent.path.replace(/\/$/, '') + '/' + name;
    }
    const { data, error } = await supabase
      .schema('documents')
      .from('folders')
      .insert({ organization_id: ORG, parent_id: parentId, name, path })
      .select('id,parent_id,name,path')
      .single();
    if (error) {
      console.error('[folders.create]', error.message);
      return json(res, 400, { error: 'create_failed' });
    }
    return json(res, 200, { folder: data });
  }

  res.setHeader('Allow', 'GET, POST');
  return json(res, 405, { error: 'method_not_allowed' });
}
