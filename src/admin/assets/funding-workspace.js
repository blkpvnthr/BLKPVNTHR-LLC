/* Funding application workspace. Tabs: Proposal (sections, templates, autosave +
 * char/word counts, review status), Budget (line items + category totals, integer-
 * cents), Review (approvals), Snapshots & Package (immutable snapshots, package ZIP).
 * Pick an application, or open with ?id=. No inline scripts (CSP script-src 'self'). */
(function () {
  'use strict';
  var API = '/api/admin/funding';
  function el(t, a, k) {
    var e = document.createElement(t);
    if (a) for (var x in a) { if (x === 'class') e.className = a[x]; else if (x === 'text') e.textContent = a[x]; else if (x === 'style') e.style.cssText = a[x]; else if (x === 'html') {} else e.setAttribute(x, a[x]); }
    (k || []).forEach(function (c) { if (c) e.appendChild(c); });
    return e;
  }
  function usd(cents) { return '$' + (Number(cents || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function words(s) { s = (s || '').trim(); return s ? s.split(/\s+/).length : 0; }
  var view, data, appId, notice;
  function msg(type, t) { notice.hidden = false; notice.className = 'notice notice-' + type; notice.textContent = t; setTimeout(function () { notice.hidden = true; }, 5000); }

  async function pickApplication() {
    view.replaceChildren(el('div', { class: 'page-head' }, [el('h1', { text: 'Application Workspace' }), el('p', { class: 'muted', text: 'Choose a funding application to open its workspace.' })]));
    var r = await AdminAPI.get('/api/admin/data?resource=funding.funding_applications&action=list&pageSize=100');
    if (r.status !== 200) { view.appendChild(el('p', { class: 'muted', text: 'Could not load applications (' + r.status + ').' })); return; }
    if (!r.data.rows.length) { view.appendChild(el('p', { class: 'muted', text: 'No funding applications yet. Create one under Funding Applications, then open it here.' })); return; }
    var tbl = el('table', { class: 'dt-table' });
    tbl.appendChild(el('thead', {}, [el('tr', {}, [el('th', { text: 'Title' }), el('th', { text: 'Agency' }), el('th', { text: 'Status' }), el('th', { text: '' })])]));
    var tb = el('tbody');
    r.data.rows.forEach(function (a) {
      var open = el('button', { class: 'dt-act', text: 'Open workspace' });
      open.addEventListener('click', function () { location.search = '?id=' + a.id; });
      tb.appendChild(el('tr', {}, [el('td', { text: a.title }), el('td', { text: a.agency || '—' }), el('td', { text: a.application_status }), el('td', {}, [open])]));
    });
    tbl.appendChild(tb);
    view.appendChild(el('div', { class: 'dt-wrap' }, [tbl]));
  }

  async function loadWorkspace() {
    var r = await AdminAPI.get(API + '/workspace?application_id=' + encodeURIComponent(appId));
    if (r.status !== 200) { view.replaceChildren(el('p', { class: 'muted', text: 'Could not load workspace (' + r.status + ').' })); return; }
    data = r.data;
    render();
  }
  function render() {
    view.replaceChildren();
    var app = data.application;
    view.appendChild(el('div', { class: 'page-head' }, [
      el('h1', { text: app.title || 'Application' }),
      el('p', { class: 'muted', text: [app.agency, app.program, app.solicitation_number].filter(Boolean).join(' · ') || 'Funding application workspace' })
    ]));
    notice = el('p', { class: 'notice', hidden: 'hidden' }); view.appendChild(notice);
    var tabsBar = el('div', { class: 'dt-toolbar' });
    var body = el('div');
    var tabs = [['Proposal', proposalTab], ['Budget', budgetTab], ['Review', reviewTab], ['Snapshots & Package', snapshotTab]];
    tabs.forEach(function (t, i) {
      var b = el('button', { class: 'btn btn-secondary', style: 'width:auto;padding:.5rem 1rem', text: t[0] });
      b.addEventListener('click', function () { body.replaceChildren(); t[1](body); });
      tabsBar.appendChild(b);
      if (i === 0) setTimeout(function () { t[1](body); }, 0);
    });
    var back = el('a', { href: '/admin/application-workspace', class: 'dt-act', text: '‹ All applications' });
    view.appendChild(back); view.appendChild(tabsBar); view.appendChild(body);
  }

  // ---- Proposal ----
  function proposalTab(body) {
    var head = el('div', { class: 'dt-toolbar' });
    var tsel = el('select', { class: 'dt-filter' });
    tsel.appendChild(el('option', { value: '', text: 'Apply template…' }));
    (data.templates || []).forEach(function (t) { tsel.appendChild(el('option', { value: t.id, text: t.name })); });
    var applyBtn = el('button', { class: 'btn btn-secondary', style: 'width:auto;padding:.5rem 1rem', text: 'Apply' });
    applyBtn.addEventListener('click', async function () {
      if (!tsel.value) return;
      var r = await AdminAPI.post(API + '/template', { action: 'apply', application_id: appId, template_id: tsel.value });
      if (r.status === 200) { msg('info', 'Applied template (' + r.data.created + ' sections).'); loadWorkspace(); } else msg('err', 'Apply failed.');
    });
    var addBtn = el('button', { class: 'btn btn-primary', style: 'width:auto;padding:.5rem 1rem', text: '+ Add section' });
    addBtn.addEventListener('click', async function () {
      var title = window.prompt('Section title:'); if (!title) return;
      var r = await AdminAPI.post(API + '/section', { action: 'create', application_id: appId, section_key: title.toLowerCase().replace(/\W+/g, '_'), title: title });
      if (r.status === 200) loadWorkspace(); else msg('err', 'Could not add section.');
    });
    head.appendChild(tsel); head.appendChild(applyBtn); head.appendChild(addBtn);
    body.appendChild(head);
    if (!data.sections.length) { body.appendChild(el('p', { class: 'muted', text: 'No sections yet. Apply a template or add a section.' })); return; }
    data.sections.forEach(function (s) {
      var card = el('div', { class: 'card', style: 'margin:0 0 14px' });
      card.appendChild(el('h2', { style: 'font-size:1rem;margin:0 0 4px', text: s.title }));
      if (s.instructions) card.appendChild(el('p', { class: 'muted', style: 'font-size:.78rem;margin:0 0 8px', text: s.instructions }));
      var ta = el('textarea', { rows: '6', style: 'width:100%' }); ta.value = s.content || '';
      var count = el('p', { class: 'muted mono', style: 'font-size:.68rem;margin:4px 0 0' });
      function upd() {
        var c = ta.value.length, w = words(ta.value);
        var over = (s.char_limit && c > s.char_limit) || (s.word_limit && w > s.word_limit);
        count.textContent = c + (s.char_limit ? '/' + s.char_limit : '') + ' chars · ' + w + (s.word_limit ? '/' + s.word_limit : '') + ' words' + (over ? '  ⚠ over limit' : '');
        count.style.color = over ? 'var(--danger)' : 'var(--ink-faint)';
      }
      ta.addEventListener('input', upd); upd();
      var saveT;
      function save() {
        AdminAPI.post(API + '/section', { action: 'update', id: s.id, rowVersion: s.row_version, content: ta.value, application_id: appId }).then(function (r) {
          if (r.status === 200) { s.row_version = r.data.section.row_version; msg('info', 'Saved “' + s.title + '”.'); } else if (r.status === 409) msg('warn', 'Section changed elsewhere — reload.'); else msg('err', 'Save failed.');
        });
      }
      ta.addEventListener('blur', save);
      ta.addEventListener('input', function () { clearTimeout(saveT); saveT = setTimeout(save, 2500); });
      var rev = el('select', { class: 'dt-filter' });
      ['draft', 'in_review', 'approved', 'needs_revision'].forEach(function (o) { var op = el('option', { value: o, text: o }); if (s.review_status === o) op.setAttribute('selected', 'selected'); rev.appendChild(op); });
      rev.addEventListener('change', function () { AdminAPI.post(API + '/section', { action: 'update', id: s.id, rowVersion: s.row_version, review_status: rev.value, application_id: appId }).then(function (r) { if (r.status === 200) s.row_version = r.data.section.row_version; }); });
      var saveBtn = el('button', { class: 'dt-act', text: 'Save' }); saveBtn.addEventListener('click', save);
      card.appendChild(ta); card.appendChild(count);
      card.appendChild(el('div', { style: 'margin-top:8px;display:flex;gap:10px;align-items:center' }, [saveBtn, el('span', { class: 'muted', text: 'Review:' }), rev]));
      body.appendChild(card);
    });
  }

  // ---- Budget ----
  function budgetTab(body) {
    var cats = ['personnel', 'fringe', 'equipment', 'materials', 'travel', 'consultants', 'subcontractors', 'other_direct', 'indirect', 'cost_sharing'];
    var add = el('button', { class: 'btn btn-primary', style: 'width:auto;padding:.5rem 1rem', text: '+ Add line item' });
    add.addEventListener('click', function () { lineForm(null); });
    body.appendChild(el('div', { class: 'dt-toolbar' }, [add]));
    var tbl = el('table', { class: 'dt-table' });
    tbl.appendChild(el('thead', {}, [el('tr', {}, [el('th', { text: 'Category' }), el('th', { text: 'Description' }), el('th', { text: 'Amount' }), el('th', { text: 'Period' }), el('th', { text: '' })])]));
    var tb = el('tbody');
    (data.budget.items || []).forEach(function (i) {
      var ed = el('button', { class: 'dt-act', text: 'Edit' }); ed.addEventListener('click', function () { lineForm(i); });
      var del = el('button', { class: 'dt-act', text: 'Delete' }); del.addEventListener('click', async function () { if (!confirm('Delete line item?')) return; var r = await AdminAPI.post(API + '/budget', { action: 'delete', id: i.id }); if (r.status === 200) loadWorkspace(); });
      tb.appendChild(el('tr', {}, [el('td', { text: i.category }), el('td', { text: i.description || '—' }), el('td', { text: usd(i.amount_cents) }), el('td', { text: i.period_label || '—' }), el('td', {}, [ed, del])]));
    });
    tbl.appendChild(tb);
    body.appendChild(el('div', { class: 'dt-wrap' }, [tbl]));
    var totals = el('div', { class: 'card', style: 'margin:14px 0 0;max-width:420px' });
    totals.appendChild(el('h2', { style: 'font-size:1rem;margin:0 0 8px', text: 'Totals' }));
    var dl = el('dl', { class: 'dt-detail' });
    cats.forEach(function (c) { if (data.budget.totals_by_category_cents[c] != null) { dl.appendChild(el('dt', { text: c })); dl.appendChild(el('dd', { text: usd(data.budget.totals_by_category_cents[c]) })); } });
    dl.appendChild(el('dt', { text: 'GRAND TOTAL' })); dl.appendChild(el('dd', { text: usd(data.budget.grand_total_cents) }));
    totals.appendChild(dl); body.appendChild(totals);

    function lineForm(item) {
      var box = el('div', { class: 'dt-modal' });
      box.appendChild(el('h2', { text: item ? 'Edit line item' : 'Add line item' }));
      var cat = el('select'); cats.forEach(function (c) { var o = el('option', { value: c, text: c }); if (item && item.category === c) o.setAttribute('selected', 'selected'); cat.appendChild(o); });
      var desc = el('input', { type: 'text' }); desc.value = item ? item.description || '' : '';
      var amt = el('input', { type: 'number', step: '0.01' }); amt.value = item ? (item.amount_cents / 100).toFixed(2) : '';
      var per = el('input', { type: 'text' }); per.value = item ? item.period_label || '' : '';
      var just = el('textarea', { rows: '2' }); just.value = item ? item.justification || '' : '';
      function f(l, i) { return el('div', { class: 'field' }, [el('label', { text: l }), i]); }
      var save = el('button', { class: 'btn btn-primary', type: 'submit', style: 'width:auto;padding:.5rem 1.1rem', text: 'Save' });
      var cancel = el('button', { class: 'btn btn-secondary', type: 'button', style: 'width:auto;padding:.5rem 1.1rem;margin-left:8px', text: 'Cancel' });
      var form = el('form', {}, [f('Category', cat), f('Description', desc), f('Amount (USD)', amt), f('Period', per), f('Justification', just), el('div', { class: 'dt-form-actions' }, [save, cancel])]);
      box.appendChild(form);
      var ov = el('div', { class: 'dt-overlay' }, [box]); ov.addEventListener('click', function (e) { if (e.target === ov) document.body.removeChild(ov); }); document.body.appendChild(ov);
      cancel.addEventListener('click', function () { document.body.removeChild(ov); });
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        var payload = { category: cat.value, description: desc.value, amount: amt.value, period_label: per.value, justification: just.value };
        var r;
        if (item) r = await AdminAPI.post(API + '/budget', Object.assign({ action: 'update', id: item.id, rowVersion: item.row_version }, payload));
        else r = await AdminAPI.post(API + '/budget', Object.assign({ action: 'create', application_id: appId }, payload));
        if (r.status === 200) { document.body.removeChild(ov); loadWorkspace(); } else msg('err', 'Save failed (' + r.status + ').');
      });
    }
  }

  // ---- Review ----
  function reviewTab(body) {
    var add = el('button', { class: 'btn btn-primary', style: 'width:auto;padding:.5rem 1rem', text: '+ Add review decision' });
    add.addEventListener('click', function () {
      var box = el('div', { class: 'dt-modal' }); box.appendChild(el('h2', { text: 'Internal review decision' }));
      var rev = el('input', { type: 'text', placeholder: 'Reviewer' });
      var dec = el('select'); ['pending', 'approved', 'rejected', 'changes_requested'].forEach(function (d) { dec.appendChild(el('option', { value: d, text: d })); });
      var notes = el('textarea', { rows: '3' });
      function f(l, i) { return el('div', { class: 'field' }, [el('label', { text: l }), i]); }
      var save = el('button', { class: 'btn btn-primary', type: 'submit', style: 'width:auto;padding:.5rem 1.1rem', text: 'Record' });
      var form = el('form', {}, [f('Reviewer', rev), f('Decision', dec), f('Notes', notes), el('div', { class: 'dt-form-actions' }, [save])]);
      box.appendChild(form);
      var ov = el('div', { class: 'dt-overlay' }, [box]); ov.addEventListener('click', function (e) { if (e.target === ov) document.body.removeChild(ov); }); document.body.appendChild(ov);
      form.addEventListener('submit', async function (e) { e.preventDefault(); var r = await AdminAPI.post(API + '/approval', { application_id: appId, reviewer: rev.value, decision: dec.value, notes: notes.value }); if (r.status === 200) { document.body.removeChild(ov); loadWorkspace(); } else msg('err', 'Failed.'); });
    });
    body.appendChild(el('div', { class: 'dt-toolbar' }, [add]));
    if (!data.approvals.length) { body.appendChild(el('p', { class: 'muted', text: 'No review decisions recorded.' })); return; }
    var tbl = el('table', { class: 'dt-table' });
    tbl.appendChild(el('thead', {}, [el('tr', {}, [el('th', { text: 'Reviewer' }), el('th', { text: 'Decision' }), el('th', { text: 'Notes' }), el('th', { text: 'When' })])]));
    var tb = el('tbody');
    data.approvals.forEach(function (a) { tb.appendChild(el('tr', {}, [el('td', { text: a.reviewer || '—' }), el('td', { text: a.decision }), el('td', { text: a.notes || '—' }), el('td', { text: String(a.created_at).slice(0, 16).replace('T', ' ') })])); });
    tbl.appendChild(tb); body.appendChild(el('div', { class: 'dt-wrap' }, [tbl]));
  }

  // ---- Snapshots & Package ----
  function snapshotTab(body) {
    var snap = el('button', { class: 'btn btn-primary', style: 'width:auto;padding:.5rem 1rem', text: 'Create immutable snapshot' });
    snap.addEventListener('click', async function () { snap.disabled = true; var r = await AdminAPI.post(API + '/snapshot', { application_id: appId }); snap.disabled = false; if (r.status === 200) { msg('info', 'Snapshot v' + r.data.snapshot.version + ' created (' + r.data.snapshot.content_hash.slice(0, 12) + '…).'); loadWorkspace(); } else msg('err', 'Snapshot failed.'); });
    var pkg = el('button', { class: 'btn btn-secondary', style: 'width:auto;padding:.5rem 1rem', text: 'Download application package' });
    pkg.addEventListener('click', function () { window.location = API + '/package?application_id=' + appId; });
    body.appendChild(el('div', { class: 'dt-toolbar' }, [snap, pkg]));
    body.appendChild(el('p', { class: 'muted', style: 'font-size:.78rem', text: 'Snapshots are immutable: once created they cannot be edited or deleted through ordinary operations.' }));
    if (!data.snapshots.length) { body.appendChild(el('p', { class: 'muted', text: 'No snapshots yet.' })); return; }
    var tbl = el('table', { class: 'dt-table' });
    tbl.appendChild(el('thead', {}, [el('tr', {}, [el('th', { text: 'Version' }), el('th', { text: 'Content hash (SHA-256)' }), el('th', { text: 'Created' })])]));
    var tb = el('tbody');
    data.snapshots.forEach(function (s) { tb.appendChild(el('tr', {}, [el('td', { text: 'v' + s.version }), el('td', { class: 'mono', text: (s.content_hash || '').slice(0, 24) + '…' }), el('td', { text: String(s.created_at).slice(0, 16).replace('T', ' ') })])); });
    tbl.appendChild(tb); body.appendChild(el('div', { class: 'dt-wrap' }, [tbl]));
  }

  document.addEventListener('DOMContentLoaded', async function () {
    if (window.AdminShell) await window.AdminShell.mount('Application Workspace');
    view = document.getElementById('view'); if (!view) return;
    appId = new URLSearchParams(location.search).get('id');
    if (appId) await loadWorkspace(); else await pickApplication();
  });
})();
