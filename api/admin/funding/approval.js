/** POST /api/admin/funding/approval — record an internal review decision for an
 *  application. RLS-enforced (funding.write + MFA) + audited. */
import { serverClient } from '../../_lib/supabase.js';
import { readJson, json } from '../../_lib/http.js';
import { checkCsrf } from '../../_lib/csrf.js';

const ORG = '0b1c0000-0000-0000-0000-000000000001';
const DECISIONS = ['pending', 'approved', 'rejected', 'changes_requested'];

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

  const b = await readJson(req);
  if (!b.application_id) return json(res, 400, { error: 'missing_application_id' });
  const decision = DECISIONS.includes(b.decision) ? b.decision : 'pending';
  const { data, error } = await supabase
    .schema('funding')
    .from('application_approvals')
    .insert({
      organization_id: ORG,
      application_id: b.application_id,
      reviewer: b.reviewer || null,
      decision,
      notes: b.notes || null
    })
    .select('id,reviewer,decision,notes,created_at')
    .single();
  if (error) {
    console.error('[approval.create]', error.message);
    return json(res, 400, { error: 'create_failed' });
  }
  return json(res, 200, { approval: data });
}
