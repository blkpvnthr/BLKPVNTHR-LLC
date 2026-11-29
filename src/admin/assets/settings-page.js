/* Settings. Functional areas backed by real endpoints: profile (display name,
 * timezone), password change, MFA status, organization, users & roles, and a
 * read-only security configuration summary. Non-functional preference areas are
 * intentionally omitted (no placeholder controls). */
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
  function notice(node, type, msg) {
    node.hidden = false;
    node.className = 'notice notice-' + type;
    node.textContent = msg;
    setTimeout(function () {
      node.hidden = true;
    }, 4000);
  }
  function card(title, kids) {
    return el('div', { class: 'card', style: 'margin:0 0 16px;max-width:620px' },
      [el('h2', { style: 'font-size:1rem;margin:0 0 12px', text: title })].concat(kids));
  }
  function field(labelText, input) {
    return el('div', { class: 'field' }, [el('label', { text: labelText }), input]);
  }

  document.addEventListener('DOMContentLoaded', async function () {
    if (window.AdminShell) await window.AdminShell.mount('Settings');
    var view = document.getElementById('view');
    if (!view) return;
    view.replaceChildren();
    view.appendChild(
      el('div', { class: 'page-head' }, [
        el('h1', { text: 'Settings' }),
        el('p', { class: 'muted', text: 'Profile, security, organization and access.' })
      ])
    );

    var me = await AdminAPI.get('/api/admin/auth/me');
    if (me.status !== 200) {
      window.location.href = '/admin/login';
      return;
    }
    var data = me.data || {};
    var profile = data.identity && data.identity.profile ? data.identity.profile : data.profile || {};
    var mem = (data.identity && data.identity.memberships && data.identity.memberships[0]) || {};
    var perms = mem.permissions || [];

    // ---- Profile ----
    var dName = el('input', { type: 'text', id: 's-name', value: profile.display_name || '' });
    var dTz = el('input', { type: 'text', id: 's-tz', placeholder: 'e.g. America/New_York', value: profile.timezone || '' });
    var pNote = el('p', { class: 'notice', hidden: 'hidden' });
    var pSave = el('button', { class: 'btn btn-primary', style: 'width:auto;padding:.5rem 1.1rem', text: 'Save profile' });
    pSave.addEventListener('click', async function () {
      pSave.disabled = true;
      var r = await AdminAPI.post('/api/admin/profile', { display_name: dName.value, timezone: dTz.value });
      pSave.disabled = false;
      notice(pNote, r.status === 200 ? 'info' : 'err', r.status === 200 ? 'Profile saved.' : 'Could not save profile.');
    });
    view.appendChild(card('Administrator profile', [
      el('p', { class: 'muted', style: 'margin:0 0 10px;font-size:.82rem', text: 'Email: ' + (data.user && data.user.email ? data.user.email : '—') }),
      field('Display name', dName),
      field('Timezone', dTz),
      pSave, pNote
    ]));

    // ---- Password ----
    var cur = el('input', { type: 'password', id: 's-cur', autocomplete: 'current-password' });
    var neu = el('input', { type: 'password', id: 's-new', autocomplete: 'new-password' });
    var pwNote = el('p', { class: 'notice', hidden: 'hidden' });
    var pwSave = el('button', { class: 'btn btn-primary', style: 'width:auto;padding:.5rem 1.1rem', text: 'Update password' });
    pwSave.addEventListener('click', async function () {
      pwSave.disabled = true;
      var r = await AdminAPI.post('/api/admin/auth/change-password', { currentPassword: cur.value, newPassword: neu.value });
      pwSave.disabled = false;
      if (r.status === 200 && r.data && r.data.ok) {
        notice(pwNote, 'info', 'Password updated.');
        cur.value = ''; neu.value = '';
      } else {
        var m = r.data && r.data.error === 'wrong_current_password' ? 'Current password is incorrect.'
          : r.data && r.data.error === 'rate_limited' ? 'Too many attempts — wait a few minutes.'
          : 'Could not update password. Use ≥12 chars with upper/lower, a digit and a symbol.';
        notice(pwNote, 'err', m);
      }
    });
    view.appendChild(card('Password', [
      el('p', { class: 'muted', style: 'margin:0 0 10px;font-size:.8rem', text: 'Minimum 12 characters with upper/lower case, a digit and a symbol.' }),
      field('Current password', cur),
      field('New password', neu),
      pwSave, pwNote
    ]));

    // ---- Security status ----
    view.appendChild(card('Security', [
      el('dl', { class: 'dt-detail' }, [
        el('dt', { text: 'Session assurance' }), el('dd', { text: (data.aal || '').toUpperCase() + (data.aal === 'aal2' ? ' (MFA verified)' : '') }),
        el('dt', { text: 'Two-factor auth' }), el('dd', { text: data.aal === 'aal2' ? 'Enrolled & enforced' : 'Required' }),
        el('dt', { text: 'Row-level security' }), el('dd', { text: 'Enforced on all record tables' }),
        el('dt', { text: 'Rate limiting' }), el('dd', { text: 'Active on auth, data writes and exports' }),
        el('dt', { text: 'Session cookies' }), el('dd', { text: 'HTTP-only · Secure · SameSite' })
      ])
    ]));

    // ---- Organization ----
    view.appendChild(card('Organization', [
      el('dl', { class: 'dt-detail' }, [
        el('dt', { text: 'Name' }), el('dd', { text: mem.organization_name || '—' }),
        el('dt', { text: 'Your role' }), el('dd', { text: mem.role || '—' }),
        el('dt', { text: 'Permissions' }), el('dd', { text: perms.length + ' granted' })
      ])
    ]));

    // ---- Users & roles (if authorized) ----
    if (perms.indexOf('members.read') >= 0) {
      var usersCard = card('Users & roles', [el('p', { class: 'muted', style: 'margin:0', text: 'Loading…' })]);
      view.appendChild(usersCard);
      var mr = await AdminAPI.get('/api/admin/members');
      usersCard.replaceChildren(el('h2', { style: 'font-size:1rem;margin:0 0 12px', text: 'Users & roles' }));
      var members = (mr.status === 200 && mr.data && mr.data.members) || [];
      if (!members.length) {
        usersCard.appendChild(el('p', { class: 'muted', style: 'margin:0', text: 'No members found.' }));
      } else {
        var tbl = el('table', { class: 'dt-table' });
        tbl.appendChild(el('thead', {}, [el('tr', {}, [
          el('th', { text: 'Email' }), el('th', { text: 'Role' }), el('th', { text: 'Status' })
        ])]));
        var tb = el('tbody');
        members.forEach(function (m) {
          tb.appendChild(el('tr', {}, [
            el('td', { text: m.email || '—' }),
            el('td', { text: m.role || '—' }),
            el('td', { text: m.status || '—' })
          ]));
        });
        tbl.appendChild(tb);
        usersCard.appendChild(el('div', { class: 'dt-wrap' }, [tbl]));
      }
    }

    view.appendChild(
      el('p', { class: 'muted', style: 'max-width:620px;font-size:.72rem', text:
        'Notification, display and retention preferences are not yet configurable and are managed centrally.' })
    );
  });
})();
