/** Proposal sections (autosave + immutable-ish revision history).
 *   POST { action:'create', application_id, section_key, title, char_limit?, word_limit?, instructions?, sort_order? }
 *   POST { action:'update', id, rowVersion, content?, title?, review_status?, char_limit?, word_limit?, instructions? }
 *        → on content change, appends a proposal_revisions row
 *   POST { action:'delete', id }
 *   GET  ?section_id= → revision history */
import { serverClient } from '../../_lib/supabase.js';
import { readJson, json } from '../../_lib/http.js';
import { checkCsrf } from '../../_lib/csrf.js';

const ORG = '0b1c0000-0000-0000-0000-000000000001';
const SEC = ['title', 'section_key', 'content', 'review_status', 'char_limit', 'word_limit', 'instructions', 'sort_order'];

export default async function handler(req, res) {
  const supabase = serverClient(req, res);
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return json(res, 401, { error: 'unauthorized' });
  const F = (t) => supabase.schema('funding').from(t);

  if (req.method === 'GET') {
    const url = new URL(req.url, 'http://local');
    const sid = url.searchParams.get('section_id');
    if (!sid) return json(res, 400, { error: 'missing_section_id' });
    const { data, error } = await F('proposal_revisions')
      .select('id,version,content,created_at')
      .eq('section_id', sid)
      .order('version', { ascending: false });
    if (error) return json(res, 400, { error: 'list_failed' });
    return json(res, 200, { revisions: data || [] });
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return json(res, 405, { error: 'method_not_allowed' });
  }
  if (!checkCsrf(req)) return json(res, 403, { error: 'csrf_failed' });
  const b = await readJson(req);

  if (b.action === 'create') {
    if (!b.application_id || !b.title) return json(res, 400, { error: 'missing_fields' });
    const row = { organization_id: ORG, application_id: b.application_id };
    for (const k of SEC) if (b[k] !== undefined) row[k] = b[k] === '' ? null : b[k];
    const { data, error } = await F('proposal_sections').insert(row).select('id,section_key,title,content,char_limit,word_limit,instructions,review_status,sort_order,row_version').single();
    if (error) {
      console.error('[section.create]', error.message);
      return json(res, 400, { error: 'create_failed' });
    }
    return json(res, 200, { section: data });
  }

  if (b.action === 'update') {
    if (!b.id || b.rowVersion == null) return json(res, 400, { error: 'missing_id_or_version' });
    const patch = {};
    for (const k of SEC) if (b[k] !== undefined) patch[k] = b[k] === '' ? null : b[k];
    const { data, error } = await F('proposal_sections')
      .update(patch)
      .eq('id', b.id)
      .eq('row_version', b.rowVersion)
      .select('id,section_key,content,row_version')
      .maybeSingle();
    if (error) {
      console.error('[section.update]', error.message);
      return json(res, 400, { error: 'update_failed' });
    }
    if (!data) return json(res, 409, { error: 'conflict' });
    // Append a revision when content was part of the save.
    if (b.content !== undefined) {
      const { data: last } = await F('proposal_revisions')
        .select('version')
        .eq('section_id', b.id)
        .order('version', { ascending: false })
        .limit(1)
        .maybeSingle();
      const version = (last?.version || 0) + 1;
      await F('proposal_revisions').insert({
        organization_id: ORG,
        application_id: b.application_id,
        section_id: b.id,
        section_key: data.section_key,
        content: data.content,
        version
      });
    }
    return json(res, 200, { section: data });
  }

  if (b.action === 'delete') {
    if (!b.id) return json(res, 400, { error: 'missing_id' });
    const { error } = await F('proposal_sections')
      .update({ deleted_at: new Date().toISOString(), deleted_by: user.id, status: 'archived' })
      .eq('id', b.id);
    if (error) return json(res, 400, { error: 'delete_failed' });
    return json(res, 200, { ok: true });
  }

  return json(res, 400, { error: 'unknown_action' });
}
