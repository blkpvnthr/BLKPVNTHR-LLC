/** Proposal templates (editable + versioned) and template application.
 *   GET  → list templates
 *   POST { action:'apply', application_id, template_id } → create missing sections from the template
 *   POST { action:'save', id?, program_key, name, sections } → create/update a template (version bumps) */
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
  const T = () => supabase.schema('funding').from('proposal_templates');

  if (req.method === 'GET') {
    const { data, error } = await T().select('id,program_key,name,sections,version').is('deleted_at', null).order('program_key');
    if (error) return json(res, 400, { error: 'list_failed' });
    return json(res, 200, { templates: data || [] });
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return json(res, 405, { error: 'method_not_allowed' });
  }
  if (!checkCsrf(req)) return json(res, 403, { error: 'csrf_failed' });
  const b = await readJson(req);

  if (b.action === 'apply') {
    if (!b.application_id || !b.template_id) return json(res, 400, { error: 'missing_fields' });
    const { data: tmpl } = await T().select('sections').eq('id', b.template_id).maybeSingle();
    if (!tmpl) return json(res, 404, { error: 'template_not_found' });
    const S = supabase.schema('funding').from('proposal_sections');
    const { data: existing } = await S().select('section_key').eq('application_id', b.application_id).is('deleted_at', null);
    const have = new Set((existing || []).map((s) => s.section_key));
    const toCreate = (tmpl.sections || []).filter((s) => s.section_key && !have.has(s.section_key));
    if (!toCreate.length) return json(res, 200, { created: 0 });
    const rows = toCreate.map((s) => ({
      organization_id: ORG,
      application_id: b.application_id,
      section_key: s.section_key,
      title: s.title || s.section_key,
      char_limit: s.char_limit || null,
      word_limit: s.word_limit || null,
      instructions: s.instructions || null,
      sort_order: s.sort || 0
    }));
    const { error } = await S().insert(rows);
    if (error) {
      console.error('[template.apply]', error.message);
      return json(res, 400, { error: 'apply_failed' });
    }
    return json(res, 200, { created: rows.length });
  }

  if (b.action === 'save') {
    if (!b.name || !b.program_key) return json(res, 400, { error: 'missing_fields' });
    const sections = Array.isArray(b.sections) ? b.sections : [];
    if (b.id) {
      const { data: cur } = await T().select('version').eq('id', b.id).maybeSingle();
      const { data, error } = await T()
        .update({ name: b.name, program_key: b.program_key, sections, version: (cur?.version || 1) + 1 })
        .eq('id', b.id)
        .select('id,version')
        .maybeSingle();
      if (error) return json(res, 400, { error: 'save_failed' });
      return json(res, 200, { template: data });
    }
    const { data, error } = await T()
      .insert({ organization_id: ORG, name: b.name, program_key: b.program_key, sections, version: 1 })
      .select('id,version')
      .single();
    if (error) return json(res, 400, { error: 'save_failed' });
    return json(res, 200, { template: data });
  }

  return json(res, 400, { error: 'unknown_action' });
}
