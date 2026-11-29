/* Grant Readiness Center. Mounts the shell, assesses documentation readiness via
 * /api/admin/readiness (company baseline or a named solicitation), and lists each
 * requirement's status. Distinguishes documentation readiness from formal
 * eligibility. Requirements are configured under Readiness Requirements. */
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
  var STATUS = {
    met: ['Met', 'var(--accent)'],
    missing: ['Missing', 'var(--danger)'],
    present_unapproved: ['Present, not approved', 'var(--danger)'],
    overdue_items: ['Overdue items', 'var(--danger)'],
    needs_review: ['Needs review', 'var(--ink-muted)']
  };
  function badge(status) {
    var s = STATUS[status] || [status, 'var(--ink-muted)'];
    return el('span', {
      class: 'mono',
      style: 'font-size:.7rem;padding:2px 8px;border:1px solid ' + s[1] + ';color:' + s[1] + ';border-radius:3px',
      text: s[0]
    });
  }

  async function assess(view, solicitation) {
    var body = document.getElementById('readiness-body');
    body.replaceChildren(el('p', { class: 'muted', text: 'Assessing…' }));
    var url = '/api/admin/readiness' + (solicitation ? '?solicitation=' + encodeURIComponent(solicitation) : '');
    var r = await AdminAPI.get(url);
    if (r.status !== 200 || !r.data || !r.data.readiness) {
      body.replaceChildren(el('p', { class: 'muted', text: 'Could not run assessment (' + r.status + ').' }));
      return;
    }
    var a = r.data.readiness;
    body.replaceChildren();
    if (!a.total) {
      body.appendChild(
        el('p', { class: 'muted' }, [
          document.createTextNode('No requirements defined yet. Configure them under '),
          el('a', { href: '/admin/readiness-requirements', style: 'color:var(--accent)', text: 'Readiness Requirements' }),
          document.createTextNode('.')
        ])
      );
      return;
    }
    body.appendChild(
      el('div', { style: 'display:flex;gap:24px;align-items:baseline;flex-wrap:wrap;margin:0 0 14px' }, [
        el('div', {}, [
          el('p', { style: 'font-size:2.2rem;font-weight:700;margin:0', text: (a.documentation_score != null ? a.documentation_score : 0) + '%' }),
          el('p', { class: 'muted mono', style: 'font-size:.65rem;text-transform:uppercase;letter-spacing:.1em;margin:0', text: 'Documentation readiness' })
        ]),
        el('p', { class: 'muted', style: 'margin:0', text: a.met + ' of ' + a.total + ' met · ' + a.mandatory_unmet + ' mandatory unmet' })
      ])
    );
    var tbl = el('table', { class: 'dt-table' });
    var thead = el('thead', {}, [
      el('tr', {}, [
        el('th', { text: 'Requirement' }),
        el('th', { text: 'Type' }),
        el('th', { text: 'Checks' }),
        el('th', { text: 'Mandatory' }),
        el('th', { text: 'Status' })
      ])
    ]);
    tbl.appendChild(thead);
    var tb = el('tbody');
    (a.items || []).forEach(function (it) {
      tb.appendChild(
        el('tr', {}, [
          el('td', { text: it.name }),
          el('td', { text: it.type }),
          el('td', { text: it.reference || '—' }),
          el('td', { text: it.mandatory ? 'Yes' : 'No' }),
          el('td', {}, [badge(it.status)])
        ])
      );
    });
    tbl.appendChild(tb);
    body.appendChild(el('div', { class: 'dt-wrap' }, [tbl]));
    body.appendChild(
      el('p', { class: 'muted', style: 'margin-top:12px;font-size:.72rem', text: a.eligibility_note })
    );
  }

  document.addEventListener('DOMContentLoaded', async function () {
    if (window.AdminShell) await window.AdminShell.mount('Grant Readiness');
    var view = document.getElementById('view');
    if (!view) return;
    view.replaceChildren();
    view.appendChild(
      el('div', { class: 'page-head' }, [
        el('h1', { text: 'Grant Readiness Center' }),
        el('p', { class: 'muted', text: 'Documentation readiness against configurable baseline and solicitation-specific requirements.' })
      ])
    );
    var input = el('input', { type: 'search', class: 'dt-search', placeholder: 'Solicitation (blank = company baseline)…' });
    var run = el('button', { class: 'btn btn-secondary', style: 'width:auto;padding:.5rem 1rem', text: 'Assess' });
    var manage = el('a', { href: '/admin/readiness-requirements', class: 'btn btn-secondary', style: 'width:auto;padding:.5rem 1rem;text-decoration:none;display:inline-block', text: 'Manage requirements' });
    run.addEventListener('click', function () {
      assess(view, input.value.trim());
    });
    view.appendChild(el('div', { class: 'dt-toolbar' }, [input, run, manage]));
    view.appendChild(el('div', { id: 'readiness-body' }));
    assess(view, '');
  });
})();
