/* Database-driven admin dashboard. Mounts the shared shell, then renders metrics
 * from /api/admin/dashboard (RLS-scoped) and a readiness summary from
 * /api/admin/readiness. All values originate from authorized DB queries — empty
 * states show zeros, never fabricated data. No inline scripts (CSP script-src 'self'). */
(function () {
  'use strict';
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs)
      for (var k in attrs) {
        if (k === 'class') e.className = attrs[k];
        else if (k === 'text') e.textContent = attrs[k];
        else if (k === 'style') e.style.cssText = attrs[k];
        else e.setAttribute(k, attrs[k]);
      }
    (kids || []).forEach(function (c) {
      if (c) e.appendChild(c);
    });
    return e;
  }
  function money(v) {
    var n = Number(v || 0);
    return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function stat(label, value, sub, tone) {
    return el('div', { class: 'card', style: 'margin:0' }, [
      el('p', {
        class: 'muted mono',
        style: 'font-size:.6rem;letter-spacing:.1em;text-transform:uppercase;margin:0 0 6px',
        text: label
      }),
      el('p', {
        style: 'margin:0;font-size:1.5rem;font-weight:600' + (tone === 'warn' ? ';color:var(--danger)' : ''),
        text: value
      }),
      sub ? el('p', { class: 'muted', style: 'margin:4px 0 0;font-size:.75rem', text: sub }) : null
    ]);
  }
  function grid(cards) {
    var g = el('div', {
      style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px;margin:0 0 20px'
    });
    cards.forEach(function (c) {
      if (c) g.appendChild(c);
    });
    return g;
  }
  function listCard(title, rows, emptyText) {
    var body = [el('h2', { style: 'font-size:1rem;margin:0 0 10px', text: title })];
    if (!rows.length) {
      body.push(el('p', { class: 'muted', style: 'margin:0;font-size:.82rem', text: emptyText }));
    } else {
      var ul = el('ul', { style: 'list-style:none;margin:0;padding:0' });
      rows.forEach(function (r) {
        ul.appendChild(
          el('li', { style: 'display:flex;justify-content:space-between;gap:12px;padding:6px 0;border-top:1px solid var(--line-faint);font-size:.82rem' }, [
            el('span', { text: r.left }),
            el('span', { class: 'muted mono', text: r.right })
          ])
        );
      });
      body.push(ul);
    }
    return el('div', { class: 'card', style: 'margin:0' }, body);
  }

  document.addEventListener('DOMContentLoaded', async function () {
    if (window.AdminShell) await window.AdminShell.mount('Dashboard');
    var view = document.getElementById('view');
    if (!view) return;
    view.replaceChildren();
    view.appendChild(
      el('div', { class: 'page-head' }, [
        el('h1', { text: 'Dashboard' }),
        el('p', { class: 'muted', text: 'Live corporate administration & grant-readiness metrics.' })
      ])
    );
    var loading = el('p', { class: 'muted', text: 'Loading metrics…' });
    view.appendChild(loading);

    var r = await AdminAPI.get('/api/admin/dashboard');
    loading.remove();
    if (r.status !== 200 || !r.data || !r.data.dashboard) {
      view.appendChild(el('p', { class: 'muted', text: 'Could not load dashboard (' + r.status + ').' }));
      return;
    }
    var d = r.data.dashboard;

    // Readiness summary (separate RPC; baseline).
    var rd = await AdminAPI.get('/api/admin/readiness');
    var readiness = rd.status === 200 && rd.data ? rd.data.readiness : null;

    view.appendChild(
      grid([
        stat('Grant readiness', readiness && readiness.documentation_score != null ? readiness.documentation_score + '%' : '—',
          readiness ? readiness.met + '/' + readiness.total + ' requirements met' : 'No requirements defined'),
        stat('Documents', String(d.documents.total),
          d.documents.missing + ' missing · ' + d.documents.expired + ' expired',
          d.documents.missing + d.documents.expired > 0 ? 'warn' : null),
        stat('Federal registrations', d.federal_registrations.active + ' active',
          d.federal_registrations.expiring_60d + ' expiring ≤60d',
          d.federal_registrations.expiring_60d > 0 ? 'warn' : null),
        stat('Compliance', d.compliance.open + ' open',
          d.compliance.overdue + ' overdue · ' + d.compliance.due_30d + ' due ≤30d',
          d.compliance.overdue > 0 ? 'warn' : null),
        stat('Funding applications', String(d.funding.active_applications),
          d.funding.opportunities_open + ' opportunities open'),
        stat('Funding requested', money(d.funding.requested_total),
          money(d.funding.awarded_total) + ' awarded'),
        stat('Expenditures', money(d.finance.expenditures),
          money(d.finance.revenue) + ' revenue'),
        stat('Research programs', String(d.research_programs.total),
          Object.keys(d.research_programs.by_status || {}).length + ' statuses'),
        stat('Tasks', d.tasks.open + ' open',
          d.tasks.overdue + ' overdue', d.tasks.overdue > 0 ? 'warn' : null),
        stat('Award reports', String(d.funding.reports_due_30d),
          'due ≤30d', d.funding.reports_due_30d > 0 ? 'warn' : null)
      ])
    );

    var two = el('div', {
      style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px'
    });
    two.appendChild(
      listCard(
        'Upcoming deadlines (≤60d)',
        (d.upcoming_deadlines || []).map(function (x) {
          return { left: x.kind + ' · ' + (x.label || '—'), right: x.date };
        }),
        'No deadlines in the next 60 days.'
      )
    );
    two.appendChild(
      listCard(
        'Recent activity',
        (d.recent_activity || []).map(function (x) {
          return { left: x.event + ' · ' + x.schema + '.' + x.table, right: String(x.at).slice(0, 16).replace('T', ' ') };
        }),
        'No recorded activity yet.'
      )
    );
    view.appendChild(two);

    view.appendChild(
      el('p', { class: 'muted', style: 'margin-top:18px;font-size:.72rem', text:
        'Generated ' + String(d.generated_at).slice(0, 19).replace('T', ' ') + ' · metrics reflect only records you are authorized to view.' })
    );
  });
})();
