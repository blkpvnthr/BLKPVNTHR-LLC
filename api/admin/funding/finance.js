/** Financing computation + comparison + saved scenarios (operationalizes api/_lib/finance.js).
 *   POST { action:'amortize', input } → full schedule + summary (illustrative)
 *   POST { action:'compare', scenarios:[{name, input, noi_cents?}] } → per-scenario metrics
 *   POST { action:'compare_offers', funding_request_id } → metrics for each verified offer
 *   POST { action:'save_scenario', funding_request_id, name, input } → persist inputs
 *   GET  ?funding_request_id= → list saved scenarios (with recomputed metrics)
 *   POST { action:'delete_scenario', id } */
import { serverClient } from '../../_lib/supabase.js';
import { readJson, json } from '../../_lib/http.js';
import { checkCsrf } from '../../_lib/csrf.js';
import { amortize, dscr } from '../../_lib/finance.js';

const ORG = '0b1c0000-0000-0000-0000-000000000001';

function normalize(input) {
  return {
    principalCents: Math.max(0, Math.round(Number(input.principal_cents) || 0)),
    annualRatePct: Math.max(0, Number(input.annual_rate_pct) || 0),
    termMonths: Math.max(0, Math.round(Number(input.term_months) || 0)),
    feesCents: Math.max(0, Math.round(Number(input.fees_cents) || 0)),
    extraPaymentCents: Math.max(0, Math.round(Number(input.extra_payment_cents) || 0)),
    interestOnlyMonths: Math.max(0, Math.round(Number(input.interest_only_months) || 0)),
    deferMonths: Math.max(0, Math.round(Number(input.defer_months) || 0))
  };
}
function metrics(input, noiCents) {
  const a = amortize(normalize(input));
  return {
    summary: a.summary,
    monthlyPaymentCents: a.summary.levelPaymentCents,
    annualDebtServiceCents: a.summary.levelPaymentCents * 12,
    dscr: noiCents != null ? dscr(noiCents, a.summary.levelPaymentCents * 12) : null
  };
}

export default async function handler(req, res) {
  const supabase = serverClient(req, res);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return json(res, 401, { error: 'unauthorized' });
  const S = () => supabase.schema('funding').from('financing_scenarios');

  if (req.method === 'GET') {
    const url = new URL(req.url, 'http://local');
    const reqId = url.searchParams.get('funding_request_id');
    let q = S().select('id,name,principal_cents,annual_rate_pct,term_months,fees_cents,extra_payment_cents,interest_only_months,defer_months,is_hypothetical,notes,row_version').is('deleted_at', null);
    if (reqId) q = q.eq('funding_request_id', reqId);
    const { data, error } = await q.order('created_at', { ascending: false });
    if (error) return json(res, 400, { error: 'list_failed' });
    const scenarios = (data || []).map((s) => ({
      ...s,
      computed: metrics({
        principal_cents: s.principal_cents, annual_rate_pct: s.annual_rate_pct, term_months: s.term_months,
        fees_cents: s.fees_cents, extra_payment_cents: s.extra_payment_cents,
        interest_only_months: s.interest_only_months, defer_months: s.defer_months
      })
    }));
    return json(res, 200, { scenarios });
  }

  if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return json(res, 405, { error: 'method_not_allowed' }); }
  if (!checkCsrf(req)) return json(res, 403, { error: 'csrf_failed' });
  const b = await readJson(req);

  if (b.action === 'amortize') return json(res, 200, amortize(normalize(b.input || {})));

  if (b.action === 'compare') {
    const rows = (b.scenarios || []).slice(0, 20).map((s) => ({ name: s.name || 'Scenario', ...metrics(s.input || {}, s.noi_cents) }));
    return json(res, 200, { comparison: rows });
  }

  if (b.action === 'compare_offers') {
    if (!b.funding_request_id) return json(res, 400, { error: 'missing_request' });
    // Offers linked via loan_applications of this request.
    const { data: apps } = await supabase.schema('funding').from('loan_applications').select('id').eq('funding_request_id', b.funding_request_id).is('deleted_at', null);
    const appIds = (apps || []).map((a) => a.id);
    let offers = [];
    if (appIds.length) {
      const { data } = await supabase.schema('funding').from('financing_offers')
        .select('id,amount_cents,rate_apr,term_months,fees_cents,offer_status').in('loan_application_id', appIds).is('deleted_at', null);
      offers = data || [];
    }
    const comparison = offers.map((o) => ({
      offer_id: o.id, offer_status: o.offer_status, verified: true,
      ...metrics({ principal_cents: o.amount_cents, annual_rate_pct: o.rate_apr, term_months: o.term_months, fees_cents: o.fees_cents })
    }));
    return json(res, 200, { comparison });
  }

  if (b.action === 'save_scenario') {
    if (!b.name) return json(res, 400, { error: 'name_required' });
    const n = normalize(b.input || {});
    const { data, error } = await S().insert({
      organization_id: ORG, funding_request_id: b.funding_request_id || null, name: b.name,
      principal_cents: n.principalCents, annual_rate_pct: n.annualRatePct, term_months: n.termMonths,
      fees_cents: n.feesCents, extra_payment_cents: n.extraPaymentCents,
      interest_only_months: n.interestOnlyMonths, defer_months: n.deferMonths,
      is_hypothetical: b.is_hypothetical !== false, notes: b.notes || null
    }).select('id,name,row_version').single();
    if (error) { console.error('[finance.save]', error.message); return json(res, 400, { error: 'save_failed' }); }
    return json(res, 200, { scenario: data });
  }

  if (b.action === 'delete_scenario') {
    if (!b.id) return json(res, 400, { error: 'missing_id' });
    const { error } = await S().update({ deleted_at: new Date().toISOString(), deleted_by: user.id, status: 'archived' }).eq('id', b.id);
    if (error) return json(res, 400, { error: 'delete_failed' });
    return json(res, 200, { ok: true });
  }

  return json(res, 400, { error: 'unknown_action' });
}
