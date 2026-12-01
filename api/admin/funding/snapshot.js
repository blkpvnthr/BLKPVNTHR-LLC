/** Immutable submission snapshots.
 *   POST { application_id } → captures proposal sections, budget, approvals, and linked
 *        document versions into an append-only snapshot with a SHA-256 content hash.
 *        The snapshots table has no UPDATE/DELETE policy, so finalized snapshots cannot
 *        be altered through ordinary CRUD.
 *   GET  ?application_id= → list;  GET ?id= → full payload. */
import { serverClient } from '../../_lib/supabase.js';
import { readJson, json } from '../../_lib/http.js';
import { checkCsrf } from '../../_lib/csrf.js';
import crypto from 'node:crypto';

const ORG = '0b1c0000-0000-0000-0000-000000000001';

export default async function handler(req, res) {
  const supabase = serverClient(req, res);
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return json(res, 401, { error: 'unauthorized' });
  const F = (t) => supabase.schema('funding').from(t);

  if (req.method === 'GET') {
    const url = new URL(req.url, 'http://local');
    const id = url.searchParams.get('id');
    if (id) {
      const { data, error } = await F('application_snapshots').select('id,version,payload,manifest,content_hash,created_at').eq('id', id).maybeSingle();
      if (error || !data) return json(res, 404, { error: 'not_found' });
      return json(res, 200, { snapshot: data });
    }
    const appId = url.searchParams.get('application_id');
    if (!appId) return json(res, 400, { error: 'missing_application_id' });
    const { data, error } = await F('application_snapshots').select('id,version,content_hash,created_at').eq('application_id', appId).order('version', { ascending: false });
    if (error) return json(res, 400, { error: 'list_failed' });
    return json(res, 200, { snapshots: data || [] });
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return json(res, 405, { error: 'method_not_allowed' });
  }
  if (!checkCsrf(req)) return json(res, 403, { error: 'csrf_failed' });
  const b = await readJson(req);
  const appId = b.application_id;
  if (!appId || !/^[0-9a-f-]{36}$/.test(appId)) return json(res, 400, { error: 'bad_application_id' });

  const [app, sections, budget, approvals, links] = await Promise.all([
    F('funding_applications').select('id,title,agency,program,solicitation_number,application_status,requested_amount,pi_name').eq('id', appId).is('deleted_at', null).maybeSingle(),
    F('proposal_sections').select('section_key,title,content,review_status,sort_order').eq('application_id', appId).is('deleted_at', null).order('sort_order'),
    F('budget_line_items').select('category,description,amount_cents,period_label,justification').eq('application_id', appId).is('deleted_at', null),
    F('application_approvals').select('reviewer,decision,notes,created_at').eq('application_id', appId).is('deleted_at', null),
    supabase.schema('documents').from('document_links').select('document_id').eq('entity_schema', 'funding').eq('entity_table', 'funding_applications').eq('record_id', appId).is('deleted_at', null)
  ]);
  if (app.error || !app.data) return json(res, 404, { error: 'application_not_found' });

  // Resolve linked document integrity metadata.
  let documents = [];
  const docIds = (links.data || []).map((l) => l.document_id);
  if (docIds.length) {
    const { data: docs } = await supabase
      .schema('documents')
      .from('documents')
      .select('id,title,version,sha256,original_filename')
      .in('id', docIds)
      .is('deleted_at', null);
    documents = (docs || []).map((d) => ({ title: d.title, version: d.version, sha256: d.sha256, filename: d.original_filename }));
  }

  const items = budget.data || [];
  const grand = items.reduce((s, i) => s + Number(i.amount_cents || 0), 0);
  const payload = {
    captured_at: new Date().toISOString(),
    application: app.data,
    sections: (sections.data || []).map((s) => ({ section_key: s.section_key, title: s.title, content: s.content, review_status: s.review_status })),
    budget: { items, grand_total_cents: grand },
    approvals: approvals.data || [],
    documents
  };
  const canonical = JSON.stringify(payload);
  const content_hash = crypto.createHash('sha256').update(canonical).digest('hex');

  const { data: last } = await F('application_snapshots').select('version').eq('application_id', appId).order('version', { ascending: false }).limit(1).maybeSingle();
  const version = (last?.version || 0) + 1;
  const manifest = {
    sections: payload.sections.length,
    budget_items: items.length,
    documents: documents.length,
    grand_total_cents: grand,
    document_hashes: documents.map((d) => ({ title: d.title, sha256: d.sha256 }))
  };

  const { data, error } = await F('application_snapshots')
    .insert({ organization_id: ORG, application_id: appId, version, payload, manifest, content_hash })
    .select('id,version,content_hash,created_at')
    .single();
  if (error) {
    console.error('[snapshot.create]', error.message);
    return json(res, 400, { error: 'snapshot_failed' });
  }
  return json(res, 200, { snapshot: data });
}
