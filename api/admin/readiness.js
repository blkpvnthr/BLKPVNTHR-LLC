/** GET /api/admin/readiness?solicitation= — grant readiness assessment via the
 *  grant_readiness() RPC (RLS-scoped). Omit solicitation for the company baseline. */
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

  const url = new URL(req.url, 'http://local');
  const sol = url.searchParams.get('solicitation') || null;
  const { data, error } = await supabase.rpc('grant_readiness', { p_solicitation: sol });
  if (error) {
    console.error('[readiness]', error.message);
    return json(res, 400, { error: 'readiness_failed' });
  }
  return json(res, 200, { readiness: data });
}
