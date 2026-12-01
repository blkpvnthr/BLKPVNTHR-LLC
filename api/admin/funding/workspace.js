/** GET /api/admin/funding/workspace?application_id= — aggregate loader for the
 *  funding-application workspace: application, proposal sections, budget (+ totals),
 *  approvals, snapshot summaries, and available templates. RLS-scoped. */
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
  const appId = url.searchParams.get('application_id');
  if (!appId || !/^[0-9a-f-]{36}$/.test(appId)) return json(res, 400, { error: 'bad_application_id' });

  const F = (t) => supabase.schema('funding').from(t);
  const [app, sections, budget, approvals, snaps, templates] = await Promise.all([
    F('funding_applications')
      .select('id,title,agency,program,solicitation_number,application_status,requested_amount,submission_date,decision_date,pi_name,opportunity_id,row_version')
      .eq('id', appId)
      .is('deleted_at', null)
      .maybeSingle(),
    F('proposal_sections')
      .select('id,section_key,title,content,char_limit,word_limit,instructions,review_status,sort_order,row_version')
      .eq('application_id', appId)
      .is('deleted_at', null)
      .order('sort_order', { ascending: true }),
    F('budget_line_items')
      .select('id,category,description,amount_cents,period_label,justification,sort_order,row_version')
      .eq('application_id', appId)
      .is('deleted_at', null)
      .order('category', { ascending: true }),
    F('application_approvals')
      .select('id,reviewer,decision,notes,created_at,row_version')
      .eq('application_id', appId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false }),
    F('application_snapshots')
      .select('id,version,content_hash,created_at')
      .eq('application_id', appId)
      .order('version', { ascending: false }),
    F('proposal_templates').select('id,program_key,name,sections,version').is('deleted_at', null)
  ]);

  if (app.error || !app.data) return json(res, 404, { error: 'application_not_found' });

  const items = budget.data || [];
  const byCat = {};
  let grand = 0;
  for (const it of items) {
    byCat[it.category] = (byCat[it.category] || 0) + Number(it.amount_cents || 0);
    grand += Number(it.amount_cents || 0);
  }
  return json(res, 200, {
    application: app.data,
    sections: sections.data || [],
    budget: { items, totals_by_category_cents: byCat, grand_total_cents: grand },
    approvals: approvals.data || [],
    snapshots: snaps.data || [],
    templates: templates.data || []
  });
}
