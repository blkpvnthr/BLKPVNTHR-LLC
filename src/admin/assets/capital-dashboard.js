/* Capital & Funding dashboard. Separate requested/approved/awarded/disbursed metrics
 * (competing offers are shown but never summed as commitments). DB-driven via
 * /api/admin/capital-dashboard. No inline scripts. */
(function () {
  'use strict';
  function el(t, a, k) { var e = document.createElement(t); if (a) for (var x in a) { if (x === 'class') e.className = a[x]; else if (x === 'text') e.textContent = a[x]; else if (x === 'style') e.style.cssText = a[x]; else e.setAttribute(x, a[x]); } (k || []).forEach(function (c) { if (c) e.appendChild(c); }); return e; }
  function usd(c) { return '$' + (Number(c || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function stat(label, value, sub, tone) {
    return el('div', { class: 'card', style: 'margin:0' }, [
      el('p', { class: 'muted mono', style: 'font-size:.6rem;letter-spacing:.1em;text-transform:uppercase;margin:0 0 6px', text: label }),
      el('p', { style: 'margin:0;font-size:1.4rem;font-weight:600' + (tone === 'warn' ? ';color:var(--danger)' : ''), text: value }),
      sub ? el('p', { class: 'muted', style: 'margin:4px 0 0;font-size:.74rem', text: sub }) : null
    ]);
  }
  document.addEventListener('DOMContentLoaded', async function () {
    if (window.AdminShell) await window.AdminShell.mount('Capital Dashboard');
    var view = document.getElementById('view'); if (!view) return;
    view.replaceChildren(el('div', { class: 'page-head' }, [el('h1', { text: 'Capital & Funding Dashboard' }), el('p', { class: 'muted', text: 'Requested, approved, awarded and disbursed are distinct — competing offers are never summed as commitments.' })]));
    var loading = el('p', { class: 'muted', text: 'Loading…' }); view.appendChild(loading);
    var r = await AdminAPI.get('/api/admin/capital-dashboard'); loading.remove();
    if (r.status !== 200 || !r.data.dashboard) { view.appendChild(el('p', { class: 'muted', text: 'Could not load (' + r.status + ').' })); return; }
    var d = r.data.dashboard;
    var grid = el('div', { style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px;margin:0 0 20px' });
    [
      stat('Requested', usd(d.requested_total_cents), d.open_requests + ' open request(s)'),
      stat('Approved financing', usd(d.approved_financing_cents), d.pending_applications + ' pending application(s)'),
      stat('Grant awarded', usd(d.grant_awarded_cents), null),
      stat('Disbursed', usd(d.disbursed_total_cents), null),
      stat('Outstanding principal', usd(d.outstanding_principal_cents), null, Number(d.outstanding_principal_cents) > 0 ? 'warn' : null),
      stat('Monthly debt service', usd(d.monthly_debt_service_cents), 'engine-computed'),
      stat('Competing offers', d.competing_offers + ' · ' + usd(d.competing_offers_total_cents), 'not commitments'),
      stat('Expenditures (actual)', usd(d.expenditures_actual_cents), null)
    ].forEach(function (c) { grid.appendChild(c); });
    view.appendChild(grid);

    var two = el('div', { style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px' });
    // allocations
    var alloc = el('div', { class: 'card', style: 'margin:0' }, [el('h2', { style: 'font-size:1rem;margin:0 0 10px', text: 'Capital allocations' }),
      el('dl', { class: 'dt-detail' }, [
        el('dt', { text: 'Unrestricted (actual)' }), el('dd', { text: usd(d.allocations.unrestricted_cents) }),
        el('dt', { text: 'Restricted (actual)' }), el('dd', { text: usd(d.allocations.restricted_cents) }),
        el('dt', { text: 'Projected' }), el('dd', { text: usd(d.allocations.projected_cents) })
      ])]);
    two.appendChild(alloc);
    // deadlines
    var dl = el('div', { class: 'card', style: 'margin:0' }, [el('h2', { style: 'font-size:1rem;margin:0 0 10px', text: 'Upcoming (≤60d)' })]);
    var rows = d.upcoming_deadlines || [];
    if (!rows.length) dl.appendChild(el('p', { class: 'muted', style: 'margin:0;font-size:.82rem', text: 'No upcoming items.' }));
    else { var ul = el('ul', { style: 'list-style:none;margin:0;padding:0' }); rows.forEach(function (x) { ul.appendChild(el('li', { style: 'display:flex;justify-content:space-between;gap:12px;padding:6px 0;border-top:1px solid var(--line-faint);font-size:.82rem' }, [el('span', { text: x.kind + ' · ' + (x.label || '—') }), el('span', { class: 'muted mono', text: x.date })])); }); dl.appendChild(ul); }
    two.appendChild(dl);
    view.appendChild(two);
    view.appendChild(el('p', { class: 'muted', style: 'margin-top:16px;font-size:.72rem', text: 'Generated ' + String(d.generated_at).slice(0, 19).replace('T', ' ') + ' · RLS-scoped. Pending funding is never counted as available cash.' }));
  });
})();
