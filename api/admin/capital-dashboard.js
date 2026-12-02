/** GET /api/admin/capital-dashboard — capital_dashboard() RPC (RLS-scoped, separate
 *  requested/approved/awarded/disbursed metrics) enriched with engine-computed monthly
 *  debt service across active obligations (api/_lib/finance.js). */
import { serverClient } from '../_lib/supabase.js';
import { json } from '../_lib/http.js';
import { debtService } from '../_lib/finance.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return json(res, 405, { error: 'method_not_allowed' }); }
  const supabase = serverClient(req, res);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return json(res, 401, { error: 'unauthorized' });

  const { data, error } = await supabase.rpc('capital_dashboard');
  if (error) { console.error('[capital-dashboard]', error.message); return json(res, 400, { error: 'dashboard_failed' }); }

  // Monthly debt service = sum of amortized monthly payments over active obligations.
  let monthly = 0;
  for (const o of data.active_obligations || []) {
    const principal = Number(o.outstanding_cents || o.principal_cents || 0);
    const rate = Number(o.rate_apr || 0);
    const term = Number(o.term_months || 0);
    if (principal > 0 && term > 0) monthly += debtService(principal, rate, term).monthlyCents;
  }
  data.monthly_debt_service_cents = String(monthly);
  return json(res, 200, { dashboard: data });
}
