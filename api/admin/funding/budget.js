/** Budget line items (deterministic integer-cents math).
 *   GET  ?application_id= → items + totals_by_category_cents + grand_total_cents
 *   POST { action:'create'|'update'|'delete', ... } (amount in dollars → cents) */
import { serverClient } from '../../_lib/supabase.js';
import { readJson, json } from '../../_lib/http.js';
import { checkCsrf } from '../../_lib/csrf.js';

const ORG = '0b1c0000-0000-0000-0000-000000000001';
const CATS = ['personnel', 'fringe', 'equipment', 'materials', 'travel', 'consultants', 'subcontractors', 'other_direct', 'indirect', 'cost_sharing'];

function toCents(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

export default async function handler(req, res) {
  const supabase = serverClient(req, res);
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return json(res, 401, { error: 'unauthorized' });
  const B = () => supabase.schema('funding').from('budget_line_items');

  if (req.method === 'GET') {
    const url = new URL(req.url, 'http://local');
    const appId = url.searchParams.get('application_id');
    if (!appId) return json(res, 400, { error: 'missing_application_id' });
    const { data, error } = await B()
      .select('id,category,description,amount_cents,period_label,justification,sort_order,row_version')
      .eq('application_id', appId)
      .is('deleted_at', null)
      .order('category', { ascending: true });
    if (error) return json(res, 400, { error: 'list_failed' });
    const byCat = {};
    let grand = 0;
    (data || []).forEach((i) => {
      byCat[i.category] = (byCat[i.category] || 0) + Number(i.amount_cents || 0);
      grand += Number(i.amount_cents || 0);
    });
    return json(res, 200, { items: data || [], totals_by_category_cents: byCat, grand_total_cents: grand });
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return json(res, 405, { error: 'method_not_allowed' });
  }
  if (!checkCsrf(req)) return json(res, 403, { error: 'csrf_failed' });
  const b = await readJson(req);

  if (b.action === 'create') {
    if (!b.application_id) return json(res, 400, { error: 'missing_application_id' });
    const cat = CATS.includes(b.category) ? b.category : 'other_direct';
    const { data, error } = await B()
      .insert({
        organization_id: ORG,
        application_id: b.application_id,
        category: cat,
        description: b.description || null,
        amount_cents: toCents(b.amount),
        period_label: b.period_label || null,
        justification: b.justification || null,
        sort_order: Number(b.sort_order) || 0
      })
      .select('id,category,description,amount_cents,period_label,justification,row_version')
      .single();
    if (error) {
      console.error('[budget.create]', error.message);
      return json(res, 400, { error: 'create_failed' });
    }
    return json(res, 200, { item: data });
  }

  if (b.action === 'update') {
    if (!b.id || b.rowVersion == null) return json(res, 400, { error: 'missing_id_or_version' });
    const patch = {};
    if (b.category !== undefined) patch.category = CATS.includes(b.category) ? b.category : 'other_direct';
    if (b.description !== undefined) patch.description = b.description || null;
    if (b.amount !== undefined) patch.amount_cents = toCents(b.amount);
    if (b.period_label !== undefined) patch.period_label = b.period_label || null;
    if (b.justification !== undefined) patch.justification = b.justification || null;
    const { data, error } = await B()
      .update(patch)
      .eq('id', b.id)
      .eq('row_version', b.rowVersion)
      .select('id,row_version')
      .maybeSingle();
    if (error) return json(res, 400, { error: 'update_failed' });
    if (!data) return json(res, 409, { error: 'conflict' });
    return json(res, 200, { item: data });
  }

  if (b.action === 'delete') {
    if (!b.id) return json(res, 400, { error: 'missing_id' });
    const { error } = await B()
      .update({ deleted_at: new Date().toISOString(), deleted_by: user.id, status: 'archived' })
      .eq('id', b.id);
    if (error) return json(res, 400, { error: 'delete_failed' });
    return json(res, 200, { ok: true });
  }

  return json(res, 400, { error: 'unknown_action' });
}
