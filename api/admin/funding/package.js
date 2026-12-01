/** GET /api/admin/funding/package?application_id= — generate a complete application
 *  package ZIP: proposal (PDF + DOCX), budget (XLSX + narrative), linked supporting
 *  documents, and a manifest.json with SHA-256 hashes. Flags missing/expired/unapproved
 *  supporting documents. RLS-scoped; records an export audit event. */
import { serverClient } from '../../_lib/supabase.js';
import { json } from '../../_lib/http.js';
import { zipSync } from '../../_lib/zip.js';
import { toProsePdf } from '../../_lib/pdf.js';
import { toProseDocx, toXlsx, toCsv } from '../../_lib/exporters.js';
import crypto from 'node:crypto';

const MAX_TOTAL = 52428800;
const CATS = ['personnel', 'fringe', 'equipment', 'materials', 'travel', 'consultants', 'subcontractors', 'other_direct', 'indirect', 'cost_sharing'];
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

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

  const [app, sections, budget, links] = await Promise.all([
    F('funding_applications').select('title,agency,program,solicitation_number,pi_name,requested_amount').eq('id', appId).is('deleted_at', null).maybeSingle(),
    F('proposal_sections').select('section_key,title,content,review_status,sort_order').eq('application_id', appId).is('deleted_at', null).order('sort_order'),
    F('budget_line_items').select('category,description,amount_cents,period_label,justification').eq('application_id', appId).is('deleted_at', null),
    supabase.schema('documents').from('document_links').select('document_id').eq('entity_schema', 'funding').eq('entity_table', 'funding_applications').eq('record_id', appId).is('deleted_at', null)
  ]);
  if (app.error || !app.data) return json(res, 404, { error: 'application_not_found' });

  const title = `${app.data.title || 'Application'} — ${app.data.agency || ''} ${app.data.program || ''}`.trim();
  const secs = sections.data || [];
  const items = budget.data || [];

  const entries = [];
  const parts = [];
  function addPart(name, buf) {
    entries.push({ name, data: buf });
    parts.push({ name, sha256: sha(buf), bytes: buf.length });
  }

  addPart('proposal.pdf', toProsePdf({ title, sections: secs }));
  addPart('proposal.docx', toProseDocx(title, secs));

  const budHeader = ['Category', 'Description', 'Amount (USD)', 'Period', 'Justification'];
  const budMatrix = items.map((i) => [
    { v: i.category },
    { v: i.description || '' },
    { v: (Number(i.amount_cents || 0) / 100).toFixed(2), n: Number(i.amount_cents || 0) / 100 },
    { v: i.period_label || '' },
    { v: i.justification || '' }
  ]);
  const grand = items.reduce((s, i) => s + Number(i.amount_cents || 0), 0);
  budMatrix.push([{ v: 'TOTAL' }, { v: '' }, { v: (grand / 100).toFixed(2), n: grand / 100 }, { v: '' }, { v: '' }]);
  addPart('budget.xlsx', toXlsx(budHeader, budMatrix));
  addPart('budget.csv', Buffer.from(toCsv(budHeader, budMatrix), 'utf8'));

  const byCat = {};
  items.forEach((i) => (byCat[i.category] = (byCat[i.category] || 0) + Number(i.amount_cents || 0)));
  let narrative = `BUDGET NARRATIVE — ${title}\n\n`;
  for (const c of CATS) {
    if (byCat[c] == null) continue;
    narrative += `${c.toUpperCase().replace(/_/g, ' ')}: $${(byCat[c] / 100).toFixed(2)}\n`;
    items.filter((i) => i.category === c && i.justification).forEach((i) => { narrative += `  - ${i.description || ''}: ${i.justification}\n`; });
  }
  narrative += `\nTOTAL: $${(grand / 100).toFixed(2)}\n`;
  addPart('budget_narrative.txt', Buffer.from(narrative, 'utf8'));

  // Supporting documents + completeness flags.
  let documents = [];
  let missing = [];
  const docIds = (links.data || []).map((l) => l.document_id);
  if (docIds.length) {
    const { data: docs } = await supabase.schema('documents').from('documents')
      .select('id,title,original_filename,storage_object_path,sha256,approval_status,expiration_date')
      .in('id', docIds).is('deleted_at', null);
    let total = 0;
    const used = {};
    for (const d of docs || []) {
      const unapproved = d.approval_status !== 'approved';
      const expired = d.expiration_date && d.expiration_date < new Date().toISOString().slice(0, 10);
      if (unapproved || expired) missing.push({ title: d.title, reason: expired ? 'expired' : 'not_approved' });
      if (!d.storage_object_path) continue;
      total += 0;
      const dl = await supabase.storage.from('documents').download(d.storage_object_path);
      if (dl.error) continue;
      const buf = Buffer.from(await dl.data.arrayBuffer());
      total += buf.length;
      if (total > MAX_TOTAL) { missing.push({ title: d.title, reason: 'package_size_limit' }); continue; }
      let name = 'documents/' + (d.original_filename || d.title || d.id);
      if (used[name]) name = 'documents/' + d.id.slice(0, 8) + '-' + (d.original_filename || d.title);
      used[name] = 1;
      entries.push({ name, data: buf });
      documents.push({ name, title: d.title, sha256: d.sha256, approval_status: d.approval_status });
    }
  }

  const manifest = {
    generated_at: new Date().toISOString(),
    application: app.data,
    sections: secs.map((s) => ({ section_key: s.section_key, title: s.title, review_status: s.review_status })),
    budget_total_usd: (grand / 100).toFixed(2),
    parts,
    documents,
    missing_or_unapproved: missing
  };
  entries.push({ name: 'manifest.json', data: JSON.stringify(manifest, null, 2) });

  const zip = zipSync(entries);
  try {
    await supabase.rpc('log_export', { p_schema: 'funding', p_table: 'funding_applications', p_format: 'package', p_rows: secs.length, p_scope: appId });
  } catch (e) {
    /* non-fatal */
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="application-package-${new Date().toISOString().slice(0, 10)}.zip"`);
  res.setHeader('Cache-Control', 'no-store');
  res.end(zip);
}
