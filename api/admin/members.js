/** GET /api/admin/members — org members + roles (users & roles settings view).
 *  Backed by list_members() (definer, gated on members.read + MFA). */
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

  const { data, error } = await supabase.rpc('list_members');
  if (error) {
    console.error('[members]', error.message);
    return json(res, 400, { error: 'members_failed' });
  }
  return json(res, 200, { members: data || [] });
}
