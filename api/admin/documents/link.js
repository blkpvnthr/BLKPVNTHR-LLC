/** Document links — associate a document with any record (corporate/finance/research/
 *  IP/funding) without duplicating the file.
 *   GET  ?document_id=            → links for a document
 *   GET  ?entity_schema&entity_table&record_id → documents linked to a record
 *   POST { action:'create', document_id, entity_schema, entity_table, record_id }
 *   POST { action:'delete', id } */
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
    const url = new URL(req.url, 'http://local');
    const documentId = url.searchParams.get('document_id');
    let q = supabase
      .schema('documents')
      .from('document_links')
      .select('id,document_id,entity_schema,entity_table,record_id,created_at')
      .is('deleted_at', null);
    if (documentId) q = q.eq('document_id', documentId);
    else {
      const es = url.searchParams.get('entity_schema');
      const et = url.searchParams.get('entity_table');
      const rid = url.searchParams.get('record_id');
      if (!es || !et || !rid) return json(res, 400, { error: 'missing_params' });
      q = q.eq('entity_schema', es).eq('entity_table', et).eq('record_id', rid);
    }
    const { data, error } = await q.order('created_at', { ascending: false });
    if (error) {
      console.error('[doc.link.list]', error.message);
      return json(res, 400, { error: 'list_failed' });
    }
    return json(res, 200, { links: data || [] });
  }

  if (req.method === 'POST') {
    if (!checkCsrf(req)) return json(res, 403, { error: 'csrf_failed' });
    const b = await readJson(req);
    if (b.action === 'delete') {
      if (!b.id) return json(res, 400, { error: 'missing_id' });
      const { error } = await supabase
        .schema('documents')
        .from('document_links')
        .update({ deleted_at: new Date().toISOString(), deleted_by: user.id, status: 'archived' })
        .eq('id', b.id);
      if (error) return json(res, 400, { error: 'delete_failed' });
      return json(res, 200, { ok: true });
    }
    // create
    const { document_id, entity_schema, entity_table, record_id } = b;
    if (!document_id || !entity_schema || !entity_table || !record_id)
      return json(res, 400, { error: 'missing_fields' });
    const { data: existing } = await supabase
      .schema('documents')
      .from('document_links')
      .select('id')
      .eq('document_id', document_id)
      .eq('entity_schema', entity_schema)
      .eq('entity_table', entity_table)
      .eq('record_id', record_id)
      .is('deleted_at', null)
      .maybeSingle();
    if (existing) return json(res, 200, { link: existing, deduped: true });
    const { data, error } = await supabase
      .schema('documents')
      .from('document_links')
      .insert({ organization_id: ORG, document_id, entity_schema, entity_table, record_id })
      .select('id,document_id,entity_schema,entity_table,record_id')
      .single();
    if (error) {
      console.error('[doc.link.create]', error.message);
      return json(res, 400, { error: 'create_failed' });
    }
    return json(res, 200, { link: data });
  }

  res.setHeader('Allow', 'GET, POST');
  return json(res, 405, { error: 'method_not_allowed' });
}
