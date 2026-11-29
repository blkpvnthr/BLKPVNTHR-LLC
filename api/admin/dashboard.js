/** GET /api/admin/dashboard — database-driven metrics via the admin_dashboard()
 *  RPC (SECURITY INVOKER; RLS-scoped to the caller). */
import { serverClient } from '../_lib/supabase.js';
import { json } from '../_lib/http.js';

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

  const { data, error } = await supabase.rpc('admin_dashboard');
  if (error) {
    console.error('[dashboard]', error.message);
    return json(res, 400, { error: 'dashboard_failed' });
  }
  return json(res, 200, { dashboard: data });
}
