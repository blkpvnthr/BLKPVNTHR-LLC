/* Financing comparison + amortization workspace. Operationalizes api/_lib/finance.js:
 * compare verified offers + saved/illustrative scenarios for a funding request, view an
 * amortization schedule, and save scenarios. Hypothetical scenarios are clearly labeled
 * vs verified lender offers. No inline scripts. */
(function () {
  'use strict';
  var API = '/api/admin/funding/finance';
  function el(t, a, k) { var e = document.createElement(t); if (a) for (var x in a) { if (x === 'class') e.className = a[x]; else if (x === 'text') e.textContent = a[x]; else if (x === 'style') e.style.cssText = a[x]; else e.setAttribute(x, a[x]); } (k || []).forEach(function (c) { if (c) e.appendChild(c); }); return e; }
  function usd(c) { return '$' + (Number(c || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  var view, requestId, notice;
  function msg(t, m) { notice.hidden = false; notice.className = 'notice notice-' + t; notice.textContent = m; setTimeout(function () { notice.hidden = true; }, 5000); }

  async function pickRequest() {
    view.replaceChildren(el('div', { class: 'page-head' }, [el('h1', { text: 'Financing Comparison' }), el('p', { class: 'muted', text: 'Choose a funding request to compare offers and scenarios.' })]));
    var r = await AdminAPI.get('/api/admin/data?resource=funding.funding_requests&action=list&pageSize=100');
    if (r.status !== 200 || !r.data.rows.length) { view.appendChild(el('p', { class: 'muted', text: 'No funding requests. Create one under Capital & Funding → Funding Requests.' })); return; }
    var tbl = el('table', { class: 'dt-table' }); tbl.appendChild(el('thead', {}, [el('tr', {}, [el('th', { text: 'Request' }), el('th', { text: 'Requested' }), el('th', { text: '' })])]));
    var tb = el('tbody');
    r.data.rows.forEach(function (a) { var open = el('button', { class: 'dt-act', text: 'Compare' }); open.addEventListener('click', function () { location.search = '?request_id=' + a.id; }); tb.appendChild(el('tr', {}, [el('td', { text: a.title }), el('td', { text: usd(a.amount_requested_cents) }), el('td', {}, [open])])); });
    tbl.appendChild(tb); view.appendChild(el('div', { class: 'dt-wrap' }, [tbl]));
  }

  function comparisonTable(title, rows) {
    var wrap = el('div', { style: 'margin:0 0 18px' });
    wrap.appendChild(el('h2', { style: 'font-size:1rem;margin:0 0 8px', text: title }));
    if (!rows.length) { wrap.appendChild(el('p', { class: 'muted', style: 'margin:0;font-size:.82rem', text: 'None.' })); return wrap; }
    var tbl = el('table', { class: 'dt-table' });
    tbl.appendChild(el('thead', {}, [el('tr', {}, ['Name/Source', 'Kind', 'Principal', 'Rate', 'Term', 'Monthly', 'Total interest', 'Total cost', 'Net proceeds', ''].map(function (h) { return el('th', { text: h }); }))]));
    var tb = el('tbody');
    rows.forEach(function (row) {
      var s = row.summary;
      var viewSched = el('button', { class: 'dt-act', text: 'Schedule' });
      viewSched.addEventListener('click', function () { showSchedule(row); });
      tb.appendChild(el('tr', {}, [
        el('td', { text: row.name || row.offer_id || '—' }),
        el('td', {}, [el('span', { class: 'mono', style: 'font-size:.68rem;padding:2px 6px;border:1px solid ' + (row.verified ? 'var(--accent)' : 'var(--ink-faint)') + ';border-radius:3px', text: row.verified ? 'verified offer' : 'hypothetical' })]),
        el('td', { text: usd(s.principalCents) }),
        el('td', { text: (row.input ? row.input.annual_rate_pct : (row.rate_apr != null ? row.rate_apr : '—')) + '%' }),
        el('td', { text: (s.months || '—') + ' mo' }),
        el('td', { text: usd(row.monthlyPaymentCents) }),
        el('td', { text: usd(s.totalInterestCents) }),
        el('td', { text: usd(s.totalBorrowingCostCents) }),
        el('td', { text: usd(s.netProceedsCents) }),
        el('td', {}, [viewSched])
      ]));
    });
    tbl.appendChild(tb); wrap.appendChild(el('div', { class: 'dt-wrap' }, [tbl]));
    return wrap;
  }

  async function showSchedule(row) {
    var input = row.input || { principal_cents: row.summary.principalCents, annual_rate_pct: row.rate_apr || 0, term_months: row.summary.months };
    var r = await AdminAPI.post(API, { action: 'amortize', input: input });
    if (r.status !== 200) { msg('err', 'Could not compute schedule.'); return; }
    var box = el('div', { class: 'dt-modal', style: 'max-width:760px;width:92vw' });
    box.appendChild(el('h2', { text: 'Amortization — ' + (row.name || 'offer') + ' (illustrative)' }));
    var tbl = el('table', { class: 'dt-table' });
    tbl.appendChild(el('thead', {}, [el('tr', {}, ['#', 'Payment', 'Interest', 'Principal', 'Balance'].map(function (h) { return el('th', { text: h }); }))]));
    var tb = el('tbody');
    r.data.schedule.forEach(function (p) { tb.appendChild(el('tr', {}, [el('td', { text: p.month }), el('td', { text: usd(p.paymentCents) }), el('td', { text: usd(p.interestCents) }), el('td', { text: usd(p.principalCents) }), el('td', { text: usd(p.endBalanceCents) })])); });
    tbl.appendChild(tb); box.appendChild(el('div', { class: 'dt-wrap', style: 'max-height:50vh;overflow:auto' }, [tbl]));
    box.appendChild(el('p', { class: 'muted', style: 'font-size:.74rem;margin-top:8px', text: 'Total interest ' + usd(r.data.summary.totalInterestCents) + ' · total cost ' + usd(r.data.summary.totalBorrowingCostCents) + ' · ' + r.data.summary.months + ' payments. Illustrative — not a contractual schedule.' }));
    var close = el('button', { class: 'btn btn-secondary', style: 'width:auto;padding:.5rem 1rem;margin-top:10px', text: 'Close' });
    var ov = el('div', { class: 'dt-overlay' }, [box]); ov.addEventListener('click', function (e) { if (e.target === ov) document.body.removeChild(ov); }); document.body.appendChild(ov); box.appendChild(close); close.addEventListener('click', function () { document.body.removeChild(ov); });
  }

  async function load() {
    view.replaceChildren(el('div', { class: 'page-head' }, [el('h1', { text: 'Financing Comparison' }), el('p', { class: 'muted', text: 'Verified offers vs illustrative scenarios for this funding request.' })]));
    notice = el('p', { class: 'notice', hidden: 'hidden' }); view.appendChild(notice);
    view.appendChild(el('a', { href: '/admin/financing-compare', class: 'dt-act', text: '‹ All requests' }));
    var add = el('button', { class: 'btn btn-primary', style: 'width:auto;padding:.5rem 1rem;margin-left:10px', text: '+ Add scenario' });
    add.addEventListener('click', scenarioForm);
    view.appendChild(el('div', { class: 'dt-toolbar' }, [add]));

    var offers = await AdminAPI.post(API, { action: 'compare_offers', funding_request_id: requestId });
    view.appendChild(comparisonTable('Verified lender offers', (offers.data && offers.data.comparison) || []));
    var scen = await AdminAPI.get(API + '?funding_request_id=' + requestId);
    var rows = ((scen.data && scen.data.scenarios) || []).map(function (s) {
      return { name: s.name, id: s.id, input: { principal_cents: s.principal_cents, annual_rate_pct: s.annual_rate_pct, term_months: s.term_months, fees_cents: s.fees_cents, extra_payment_cents: s.extra_payment_cents, interest_only_months: s.interest_only_months, defer_months: s.defer_months }, summary: s.computed.summary, monthlyPaymentCents: s.computed.monthlyPaymentCents, verified: false };
    });
    view.appendChild(comparisonTable('Saved illustrative scenarios', rows));
  }

  function scenarioForm() {
    var box = el('div', { class: 'dt-modal' }); box.appendChild(el('h2', { text: 'Add illustrative scenario' }));
    function f(l, i) { return el('div', { class: 'field' }, [el('label', { text: l }), i]); }
    var name = el('input', { type: 'text' });
    var principal = el('input', { type: 'number', step: '0.01', placeholder: 'dollars' });
    var rate = el('input', { type: 'number', step: '0.001', placeholder: 'APR %' });
    var term = el('input', { type: 'number', value: '36' });
    var fees = el('input', { type: 'number', step: '0.01', value: '0' });
    var save = el('button', { class: 'btn btn-primary', type: 'submit', style: 'width:auto;padding:.5rem 1.1rem', text: 'Save scenario' });
    var form = el('form', {}, [f('Name', name), f('Principal ($)', principal), f('Rate APR (%)', rate), f('Term (months)', term), f('Fees ($)', fees), el('div', { class: 'dt-form-actions' }, [save])]);
    box.appendChild(form);
    var ov = el('div', { class: 'dt-overlay' }, [box]); ov.addEventListener('click', function (e) { if (e.target === ov) document.body.removeChild(ov); }); document.body.appendChild(ov);
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var r = await AdminAPI.post(API, { action: 'save_scenario', funding_request_id: requestId, name: name.value || 'Scenario', is_hypothetical: true, input: { principal_cents: Math.round(Number(principal.value) * 100), annual_rate_pct: Number(rate.value) || 0, term_months: Number(term.value) || 0, fees_cents: Math.round(Number(fees.value) * 100) } });
      if (r.status === 200) { document.body.removeChild(ov); load(); } else msg('err', 'Save failed.');
    });
  }

  document.addEventListener('DOMContentLoaded', async function () {
    if (window.AdminShell) await window.AdminShell.mount('Financing Comparison');
    view = document.getElementById('view'); if (!view) return;
    requestId = new URLSearchParams(location.search).get('request_id');
    if (requestId) await load(); else await pickRequest();
  });
})();
