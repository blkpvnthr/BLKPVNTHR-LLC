/* Document Vault UI. Mounts the shared shell, renders the folder tree + a document
 * DataTable for the selected folder, and drives the full lifecycle against
 * /api/admin/documents/* : upload (signed URL, client SHA-256), download, preview,
 * integrity verify, metadata edit, versioning, linking, archive/restore, ZIP.
 * No inline scripts (CSP script-src 'self'); inline style attributes only. */
(function () {
  'use strict';
  var API = '/api/admin/documents';
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs)
      for (var k in attrs) {
        if (k === 'class') e.className = attrs[k];
        else if (k === 'text') e.textContent = attrs[k];
        else if (k === 'style') e.style.cssText = attrs[k];
        else if (k === 'checked') { if (attrs[k]) e.checked = true; }
        else e.setAttribute(k, attrs[k]);
      }
    (kids || []).forEach(function (c) { if (c) e.appendChild(c); });
    return e;
  }
  function kb(n) {
    n = Number(n || 0);
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }
  function dt(v) { return v ? String(v).replace('T', ' ').slice(0, 16) : '—'; }
  async function sha256hex(file) {
    var buf = await file.arrayBuffer();
    var h = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(h)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }
  function overlay(node) {
    var ov = el('div', { class: 'dt-overlay' });
    ov.addEventListener('click', function (e) { if (e.target === ov) document.body.removeChild(ov); });
    ov.appendChild(node);
    document.body.appendChild(ov);
    return function () { if (ov.parentNode) document.body.removeChild(ov); };
  }

  var state = { folderId: 'root', folders: [], counts: {}, q: '', archived: false, page: 1, pageSize: 25, selected: {} };
  var view, listWrap, pager, treeWrap, crumb, noticeEl;

  function msg(type, text) {
    noticeEl.hidden = false; noticeEl.className = 'notice notice-' + type; noticeEl.textContent = text;
    setTimeout(function () { noticeEl.hidden = true; }, 5000);
  }

  async function loadTree() {
    var r = await AdminAPI.get(API + '/folders');
    if (r.status === 200) { state.folders = r.data.folders || []; state.counts = r.data.counts || {}; }
    renderTree();
  }
  function renderTree() {
    treeWrap.replaceChildren();
    var allLink = el('button', {
      class: 'side-link' + (state.folderId === 'root' ? ' active' : ''),
      style: 'display:block;width:100%;text-align:left;border:none;background:none',
      text: 'All documents (' + (state.counts.root || 0) + ')'
    });
    allLink.addEventListener('click', function () { select('root'); });
    treeWrap.appendChild(allLink);
    // render by parent (one level of nesting shown via path depth)
    var byParent = {};
    state.folders.forEach(function (f) { (byParent[f.parent_id || 'top'] = byParent[f.parent_id || 'top'] || []).push(f); });
    function renderLevel(parent, depth) {
      (byParent[parent] || []).forEach(function (f) {
        var b = el('button', {
          class: 'side-link' + (state.folderId === f.id ? ' active' : ''),
          style: 'display:block;width:100%;text-align:left;border:none;background:none;padding-left:' + (8 + depth * 14) + 'px',
          text: f.name + ' (' + (state.counts[f.id] || 0) + ')'
        });
        b.addEventListener('click', function () { select(f.id); });
        treeWrap.appendChild(b);
        renderLevel(f.id, depth + 1);
      });
    }
    renderLevel('top', 0);
    var addF = el('button', { class: 'dt-act', style: 'margin-top:10px', text: '+ New folder' });
    addF.addEventListener('click', newFolder);
    treeWrap.appendChild(addF);
  }
  function folderName(id) {
    if (id === 'root') return 'All documents';
    var f = state.folders.filter(function (x) { return x.id === id; })[0];
    return f ? f.name : '—';
  }
  function select(id) { state.folderId = id; state.page = 1; state.selected = {}; renderTree(); crumb.textContent = 'Vault / ' + folderName(id); load(); }

  function qs() {
    var p = new URLSearchParams({ folder_id: state.folderId, page: state.page, pageSize: state.pageSize, archived: state.archived ? '1' : '0' });
    if (state.q) p.set('q', state.q);
    return p.toString();
  }
  async function load() {
    listWrap.replaceChildren(el('p', { class: 'muted', text: 'Loading…' }));
    var r = await AdminAPI.get(API + '/list?' + qs());
    if (r.status !== 200) { listWrap.replaceChildren(el('p', { class: 'muted', text: 'Could not load documents (' + r.status + ').' })); return; }
    render(r.data);
  }
  function render(d) {
    listWrap.replaceChildren();
    if (!d.rows.length) {
      listWrap.appendChild(el('p', { class: 'muted', text: state.archived ? 'No archived documents.' : 'No documents in this folder yet. Use “Upload” to add one.' }));
      pager.textContent = ''; return;
    }
    var tbl = el('table', { class: 'dt-table' });
    tbl.appendChild(el('thead', {}, [el('tr', {}, [
      el('th', { text: '' }), el('th', { text: 'Title' }), el('th', { text: 'Type' }), el('th', { text: 'Ver' }),
      el('th', { text: 'Approval' }), el('th', { text: 'Confidentiality' }), el('th', { text: 'Integrity' }),
      el('th', { text: 'Size' }), el('th', { text: 'Updated' }), el('th', { text: 'Actions' })
    ])]));
    var tb = el('tbody');
    d.rows.forEach(function (row) {
      var cb = el('input', { type: 'checkbox', checked: !!state.selected[row.id] });
      cb.addEventListener('change', function () { if (cb.checked) state.selected[row.id] = 1; else delete state.selected[row.id]; });
      var act = el('td', { class: 'dt-actions' });
      act.appendChild(mkAct('Download', function () { doDownload(row); }));
      act.appendChild(mkAct('Preview', function () { doPreview(row); }));
      if (!state.archived) {
        act.appendChild(mkAct('Verify', function () { doVerify(row); }));
        act.appendChild(mkAct('Edit', function () { editMeta(row); }));
        act.appendChild(mkAct('New ver.', function () { newVersion(row); }));
        act.appendChild(mkAct('Link', function () { linkDoc(row); }));
        act.appendChild(mkAct('Archive', function () { archive(row, 'archive'); }));
      } else {
        act.appendChild(mkAct('Restore', function () { archive(row, 'restore'); }));
      }
      tb.appendChild(el('tr', {}, [
        el('td', {}, [cb]),
        el('td', { text: row.title }),
        el('td', { text: (row.mime_type || '').split('/').pop() || '—' }),
        el('td', { text: 'v' + row.version }),
        el('td', { text: row.approval_status }),
        el('td', { text: row.confidentiality }),
        el('td', { text: row.verification_status }),
        el('td', { text: kb(row.file_size) }),
        el('td', { text: dt(row.updated_at) }),
        act
      ]));
    });
    tbl.appendChild(tb);
    listWrap.appendChild(el('div', { class: 'dt-wrap' }, [tbl]));
    pager.replaceChildren();
    var start = (d.page - 1) * d.pageSize + 1, end = Math.min(d.total, d.page * d.pageSize);
    pager.appendChild(el('span', { class: 'muted mono', text: start + '–' + end + ' of ' + d.total }));
    var prev = el('button', { class: 'btn btn-secondary', style: 'width:auto;padding:.35rem .8rem', text: 'Prev' });
    prev.disabled = d.page <= 1; prev.addEventListener('click', function () { state.page--; load(); });
    var next = el('button', { class: 'btn btn-secondary', style: 'width:auto;padding:.35rem .8rem', text: 'Next' });
    next.disabled = end >= d.total; next.addEventListener('click', function () { state.page++; load(); });
    pager.appendChild(prev); pager.appendChild(next);
  }
  function mkAct(label, fn) { var a = el('button', { class: 'dt-act', text: label }); a.addEventListener('click', fn); return a; }

  // ---- upload ----
  async function uploadOne(file, meta) {
    var cr = await AdminAPI.post(API + '/create', {
      title: meta.title || file.name, filename: file.name, mime_type: file.type,
      file_size: file.size, folder_id: meta.folder_id, category: meta.category,
      confidentiality: meta.confidentiality, tags: meta.tags
    });
    if (cr.status !== 200) throw new Error(cr.data && cr.data.error || 'create_failed');
    var sha = await sha256hex(file);
    var put = await fetch(cr.data.signedUrl, { method: 'PUT', headers: { 'content-type': file.type || 'application/octet-stream' }, body: file });
    if (!put.ok) throw new Error('upload_failed_' + put.status);
    var fin = await AdminAPI.post(API + '/finalize', { document_id: cr.data.document_id, sha256: sha, file_size: file.size, path: cr.data.path });
    if (fin.status !== 200) throw new Error('finalize_failed');
    return fin.data;
  }
  function uploadModal() {
    var box = el('div', { class: 'dt-modal' });
    box.appendChild(el('h2', { text: 'Upload document' }));
    var drop = el('div', { style: 'border:1px dashed var(--line-strong);border-radius:4px;padding:22px;text-align:center;color:var(--ink-muted);cursor:pointer', text: 'Drag & drop a file here, or click to choose' });
    var fileInput = el('input', { type: 'file', style: 'display:none' });
    var camInput = el('input', { type: 'file', accept: 'image/*', capture: 'environment', style: 'display:none' });
    drop.addEventListener('click', function () { fileInput.click(); });
    drop.addEventListener('dragover', function (e) { e.preventDefault(); drop.style.borderColor = 'var(--accent)'; });
    drop.addEventListener('dragleave', function () { drop.style.borderColor = 'var(--line-strong)'; });
    var chosen = { file: null };
    function setFile(f) { chosen.file = f; drop.textContent = f ? (f.name + ' · ' + kb(f.size)) : 'Drag & drop a file here, or click to choose'; if (f && !title.value) title.value = f.name; }
    drop.addEventListener('drop', function (e) { e.preventDefault(); drop.style.borderColor = 'var(--line-strong)'; if (e.dataTransfer.files[0]) setFile(e.dataTransfer.files[0]); });
    fileInput.addEventListener('change', function () { if (fileInput.files[0]) setFile(fileInput.files[0]); });
    camInput.addEventListener('change', function () { if (camInput.files[0]) setFile(camInput.files[0]); });
    var title = el('input', { type: 'text' });
    var folderSel = el('select');
    folderSel.appendChild(el('option', { value: '', text: '(root)' }));
    state.folders.forEach(function (f) { var o = el('option', { value: f.id, text: f.name }); if (f.id === state.folderId) o.setAttribute('selected', 'selected'); folderSel.appendChild(o); });
    var cat = el('input', { type: 'text' });
    var conf = el('select');
    ['internal', 'public', 'confidential', 'restricted'].forEach(function (o) { conf.appendChild(el('option', { value: o, text: o })); });
    var tags = el('input', { type: 'text', placeholder: 'comma,separated' });
    var cam = el('button', { class: 'btn btn-secondary', type: 'button', style: 'width:auto;padding:.4rem .8rem', text: '📷 Camera' });
    cam.addEventListener('click', function () { camInput.click(); });
    function field(l, i) { return el('div', { class: 'field' }, [el('label', { text: l }), i]); }
    var note = el('p', { class: 'notice', hidden: 'hidden' });
    var save = el('button', { class: 'btn btn-primary', style: 'width:auto;padding:.55rem 1.2rem', text: 'Upload' });
    var cancel = el('button', { class: 'btn btn-secondary', type: 'button', style: 'width:auto;padding:.55rem 1.2rem;margin-left:8px', text: 'Cancel' });
    var form = el('form', {}, [drop, fileInput, camInput, el('div', { style: 'margin:6px 0' }, [cam]),
      field('Title *', title), field('Folder', folderSel), field('Category', cat), field('Confidentiality', conf), field('Tags', tags), note,
      el('div', { class: 'dt-form-actions' }, [save, cancel])]);
    box.appendChild(form);
    var dispose = overlay(box);
    cancel.addEventListener('click', dispose);
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (!chosen.file) { note.hidden = false; note.className = 'notice notice-err'; note.textContent = 'Choose a file first.'; return; }
      save.disabled = true; note.hidden = false; note.className = 'notice notice-info'; note.textContent = 'Uploading…';
      try {
        var r = await uploadOne(chosen.file, {
          title: title.value.trim(), folder_id: folderSel.value || null, category: cat.value.trim(),
          confidentiality: conf.value, tags: tags.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean)
        });
        dispose();
        msg('info', 'Uploaded.' + (r.duplicate ? ' Note: identical content already exists as “' + r.duplicate.title + '”.' : ''));
        loadTree(); load();
      } catch (err) {
        save.disabled = false; note.className = 'notice notice-err'; note.textContent = 'Upload failed (' + err.message + ').';
      }
    });
  }

  async function newFolder() {
    var name = window.prompt('New folder name:');
    if (!name) return;
    var parent = state.folderId !== 'root' ? state.folderId : null;
    var r = await AdminAPI.post(API + '/folders', { name: name, parent_id: parent });
    if (r.status === 200) { msg('info', 'Folder created.'); loadTree(); } else msg('err', 'Could not create folder.');
  }

  async function doDownload(row) {
    var r = await AdminAPI.get(API + '/download?id=' + encodeURIComponent(row.id));
    if (r.status === 200 && r.data.url) window.open(r.data.url, '_blank', 'noopener');
    else msg('err', 'Download failed.');
  }
  async function doPreview(row) {
    var r = await AdminAPI.get(API + '/download?id=' + encodeURIComponent(row.id));
    if (r.status !== 200 || !r.data.url) { msg('err', 'Preview unavailable.'); return; }
    var mime = row.mime_type || '';
    var box = el('div', { class: 'dt-modal', style: 'max-width:900px;width:92vw' });
    box.appendChild(el('h2', { text: row.title }));
    if (mime.indexOf('image/') === 0) box.appendChild(el('img', { src: r.data.url, style: 'max-width:100%;border:1px solid var(--line)' }));
    else if (mime === 'application/pdf') box.appendChild(el('iframe', { src: r.data.url, style: 'width:100%;height:70vh;border:1px solid var(--line)' }));
    else box.appendChild(el('p', { class: 'muted', text: 'Inline preview is not available for this type. Use Download.' }));
    var close = el('button', { class: 'btn btn-secondary', style: 'width:auto;padding:.5rem 1rem;margin-top:12px', text: 'Close' });
    box.appendChild(close);
    var dispose = overlay(box); close.addEventListener('click', dispose);
  }
  async function doVerify(row) {
    msg('info', 'Verifying integrity…');
    var r = await AdminAPI.post(API + '/verify', { id: row.id });
    if (r.status === 200) msg(r.data.match ? 'info' : 'err', r.data.match ? 'Integrity verified (SHA-256 matches).' : 'INTEGRITY FAILED — hash mismatch.');
    else msg('err', 'Verification failed.');
    load();
  }
  function editMeta(row) {
    var box = el('div', { class: 'dt-modal' });
    box.appendChild(el('h2', { text: 'Edit — ' + row.title }));
    var title = el('input', { type: 'text' }); title.value = row.title || '';
    var cat = el('input', { type: 'text' }); cat.value = row.category || '';
    var conf = el('select'); ['internal', 'public', 'confidential', 'restricted'].forEach(function (o) { var op = el('option', { value: o, text: o }); if (row.confidentiality === o) op.setAttribute('selected', 'selected'); conf.appendChild(op); });
    var appr = el('select'); ['missing', 'draft', 'under_review', 'approved', 'requires_revision', 'expired', 'not_applicable'].forEach(function (o) { var op = el('option', { value: o, text: o }); if (row.approval_status === o) op.setAttribute('selected', 'selected'); appr.appendChild(op); });
    var exp = el('input', { type: 'date' }); exp.value = row.expiration_date ? String(row.expiration_date).slice(0, 10) : '';
    var tags = el('input', { type: 'text' }); tags.value = (row.tags || []).join(', ');
    function field(l, i) { return el('div', { class: 'field' }, [el('label', { text: l }), i]); }
    var note = el('p', { class: 'notice', hidden: 'hidden' });
    var save = el('button', { class: 'btn btn-primary', type: 'submit', style: 'width:auto;padding:.55rem 1.2rem', text: 'Save' });
    var cancel = el('button', { class: 'btn btn-secondary', type: 'button', style: 'width:auto;padding:.55rem 1.2rem;margin-left:8px', text: 'Cancel' });
    var form = el('form', {}, [field('Title', title), field('Category', cat), field('Confidentiality', conf), field('Approval', appr), field('Expiration', exp), field('Tags', tags), note, el('div', { class: 'dt-form-actions' }, [save, cancel])]);
    box.appendChild(form);
    var dispose = overlay(box); cancel.addEventListener('click', dispose);
    form.addEventListener('submit', async function (e) {
      e.preventDefault(); save.disabled = true;
      var values = { title: title.value.trim(), category: cat.value.trim(), confidentiality: conf.value, approval_status: appr.value, expiration_date: exp.value || null, tags: tags.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean) };
      var r = await AdminAPI.post(API + '/update', { id: row.id, rowVersion: row.row_version, values: values });
      save.disabled = false;
      if (r.status === 200) { dispose(); msg('info', 'Document updated.'); load(); }
      else if (r.status === 409) { note.hidden = false; note.className = 'notice notice-warn'; note.textContent = 'Changed since opened — close and retry.'; }
      else { note.hidden = false; note.className = 'notice notice-err'; note.textContent = 'Update failed.'; }
    });
  }
  function newVersion(row) {
    var input = el('input', { type: 'file', style: 'display:none' });
    input.addEventListener('change', async function () {
      var file = input.files[0]; if (!file) return;
      msg('info', 'Uploading new version…');
      try {
        var v = await AdminAPI.post(API + '/version', { document_id: row.id, filename: file.name });
        if (v.status !== 200) throw new Error('version_url');
        var sha = await sha256hex(file);
        var put = await fetch(v.data.signedUrl, { method: 'PUT', headers: { 'content-type': file.type || 'application/octet-stream' }, body: file });
        if (!put.ok) throw new Error('put_' + put.status);
        var fin = await AdminAPI.post(API + '/finalize', { document_id: row.id, sha256: sha, file_size: file.size, path: v.data.path });
        if (fin.status !== 200) throw new Error('finalize');
        msg('info', 'New version v' + (fin.data.version) + ' uploaded.'); load();
      } catch (e) { msg('err', 'New version failed (' + e.message + ').'); }
    });
    document.body.appendChild(input); input.click();
  }
  function linkDoc(row) {
    var box = el('div', { class: 'dt-modal' });
    box.appendChild(el('h2', { text: 'Link — ' + row.title }));
    box.appendChild(el('p', { class: 'muted', style: 'font-size:.8rem', text: 'Associate this document with a record (without duplicating the file).' }));
    var res = el('select');
    [['corporate.governance_records', 'Corporate Governance'], ['corporate.ip_assets', 'Intellectual Property'], ['finance.financial_records', 'Financial Record'], ['research.programs', 'Research Program'], ['funding.funding_applications', 'Funding Application'], ['funding.awards', 'Award']].forEach(function (o) { res.appendChild(el('option', { value: o[0], text: o[1] })); });
    var rid = el('input', { type: 'text', placeholder: 'Record ID (UUID)' });
    function field(l, i) { return el('div', { class: 'field' }, [el('label', { text: l }), i]); }
    var note = el('p', { class: 'notice', hidden: 'hidden' });
    var save = el('button', { class: 'btn btn-primary', type: 'submit', style: 'width:auto;padding:.55rem 1.2rem', text: 'Create link' });
    var cancel = el('button', { class: 'btn btn-secondary', type: 'button', style: 'width:auto;padding:.55rem 1.2rem;margin-left:8px', text: 'Cancel' });
    var form = el('form', {}, [field('Record type', res), field('Record ID', rid), note, el('div', { class: 'dt-form-actions' }, [save, cancel])]);
    box.appendChild(form);
    var dispose = overlay(box); cancel.addEventListener('click', dispose);
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var parts = res.value.split('.');
      var r = await AdminAPI.post(API + '/link', { action: 'create', document_id: row.id, entity_schema: parts[0], entity_table: parts[1], record_id: rid.value.trim() });
      if (r.status === 200) { dispose(); msg('info', r.data.deduped ? 'Link already existed.' : 'Link created.'); }
      else { note.hidden = false; note.className = 'notice notice-err'; note.textContent = 'Could not create link.'; }
    });
  }
  async function archive(row, action) {
    if (!window.confirm(action === 'archive' ? 'Archive this document? The file is preserved.' : 'Restore this document?')) return;
    var r = await AdminAPI.post(API + '/archive', { id: row.id, rowVersion: row.row_version, action: action });
    if (r.status === 200) { msg('info', action === 'archive' ? 'Archived.' : 'Restored.'); loadTree(); load(); }
    else msg('err', action + ' failed.');
  }
  function exportZip() {
    var ids = Object.keys(state.selected);
    if (!ids.length) { msg('warn', 'Select documents first (checkboxes).'); return; }
    window.location = API + '/zip?ids=' + ids.join(',');
  }

  document.addEventListener('DOMContentLoaded', async function () {
    if (window.AdminShell) await window.AdminShell.mount('Document Vault');
    view = document.getElementById('view');
    if (!view) return;
    view.replaceChildren();
    crumb = el('p', { class: 'muted', style: 'margin:0 0 4px;font-size:.8rem', text: 'Vault / All documents' });
    view.appendChild(el('div', { class: 'page-head' }, [el('h1', { text: 'Document Vault' }), crumb]));
    noticeEl = el('p', { class: 'notice', hidden: 'hidden' }); view.appendChild(noticeEl);

    var toolbar = el('div', { class: 'dt-toolbar' });
    var up = el('button', { class: 'btn btn-primary', style: 'width:auto;padding:.5rem 1rem', text: '↑ Upload' }); up.addEventListener('click', uploadModal);
    var zipb = el('button', { class: 'btn btn-secondary', style: 'width:auto;padding:.5rem 1rem', text: 'Export ZIP (selected)' }); zipb.addEventListener('click', exportZip);
    var refresh = el('button', { class: 'btn btn-secondary', style: 'width:auto;padding:.5rem 1rem', text: 'Refresh' }); refresh.addEventListener('click', function () { loadTree(); load(); });
    var search = el('input', { type: 'search', class: 'dt-search', placeholder: 'Search documents…' });
    var stt; search.addEventListener('input', function () { clearTimeout(stt); stt = setTimeout(function () { state.q = search.value.trim(); state.page = 1; load(); }, 300); });
    var arLbl = el('label', { class: 'dt-check' }); var arBox = el('input', { type: 'checkbox' });
    arBox.addEventListener('change', function () { state.archived = arBox.checked; state.page = 1; load(); });
    arLbl.appendChild(arBox); arLbl.appendChild(document.createTextNode(' Show archived'));
    toolbar.appendChild(up); toolbar.appendChild(zipb); toolbar.appendChild(refresh); toolbar.appendChild(search); toolbar.appendChild(arLbl);
    view.appendChild(toolbar);

    var layout = el('div', { style: 'display:grid;grid-template-columns:230px 1fr;gap:18px;align-items:start' });
    treeWrap = el('nav', { class: 'card', style: 'margin:0;padding:12px' });
    var right = el('div');
    listWrap = el('div'); pager = el('div', { class: 'dt-pager' });
    right.appendChild(listWrap); right.appendChild(pager);
    layout.appendChild(treeWrap); layout.appendChild(right);
    view.appendChild(layout);

    await loadTree();
    load();
  });
})();
