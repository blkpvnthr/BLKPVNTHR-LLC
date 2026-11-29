/** POST /api/admin/profile — update the signed-in admin's own profile
 *  (display name, timezone) via update_my_profile() under self-update RLS. */
import { serverClient } from '../_lib/supabase.js';
import { readJson, json } from '../_lib/http.js';
import { checkCsrf } from '../_lib/csrf.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return json(res, 405, { error: 'method_not_allowed' });
  }
  const supabase = serverClient(req, res);
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return json(res, 401, { error: 'unauthorized' });
  if (!checkCsrf(req)) return json(res, 403, { error: 'csrf_failed' });

  const body = await readJson(req);
  const { data, error } = await supabase.rpc('update_my_profile', {
    p_display_name: typeof body.display_name === 'string' ? body.display_name : null,
    p_timezone: typeof body.timezone === 'string' ? body.timezone : null
  });
  if (error) {
    console.error('[profile]', error.message);
    return json(res, 400, { error: 'profile_update_failed' });
  }
  return json(res, 200, { profile: data });
}
