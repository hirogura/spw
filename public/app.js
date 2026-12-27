let data = { categories: [] };
let selectedCard = null;
let selectedCategoryId = null;
let authToken = localStorage.getItem('spw_token');
let isDirty = false;
let collapsedGroups = new Set(JSON.parse(localStorage.getItem('spw_collapsed_groups') || '[]'));

function markDirty() {
  if (isDirty) return;
  isDirty = true;
  document.getElementById('btn-save-card').classList.add('dirty');
}

function markClean() {
  isDirty = false;
  document.getElementById('btn-save-card').classList.remove('dirty');
}

async function apiFetch(url, options = {}) {
  const headers = { ...options.headers, 'x-auth-token': authToken };
  return fetch(url, { ...options, headers });
}

async function checkAuth() {
  try {
    const res = await fetch('/api/auth/status');
    const { hasPassword } = await res.json();
    if (!hasPassword) {
      document.getElementById('auth-setup').style.display = 'block';
      document.getElementById('auth-login').style.display = 'none';
    } else if (!authToken) {
      document.getElementById('auth-setup').style.display = 'none';
      document.getElementById('auth-login').style.display = 'block';
    } else {
      const checkRes = await apiFetch('/api/passwords');
      if (checkRes.ok) {
        showApp();
      } else {
        authToken = null;
        localStorage.removeItem('spw_token');
        document.getElementById('auth-setup').style.display = 'none';
        document.getElementById('auth-login').style.display = 'block';
      }
    }
  } catch (e) {
    document.getElementById('auth-setup').style.display = 'none';
    document.getElementById('auth-login').style.display = 'block';
    showAuthError('サーバーに接続できません');
  }
}

function showApp() {
  document.getElementById('auth-screen').style.display = 'none';
  document.getElementById('app').style.display = 'flex';
  loadData();
  loadVersion();
}

async function loadVersion() {
  try {
    const res = await fetch('/api/version');
    const v = await res.json();
    document.getElementById('app-version').textContent = 'v.' + v.version;
  } catch (e) {}
}

async function waitForServer(maxMs = 60000) {
  const deadline = Date.now() + maxMs;
  await new Promise(r => setTimeout(r, 2000));
  while (Date.now() < deadline) {
    try { const res = await fetch('/api/version', { cache: 'no-store' }); if (res.ok) return true; } catch (e) {}
    await new Promise(r => setTimeout(r, 1000));
  }
  return false;
}

function showAuthError(msg) {
  const el = document.getElementById('auth-error');
  el.textContent = msg;
  el.style.display = 'block';
  setTimeout(() => { el.style.display = 'none'; }, 3000);
}

document.getElementById('btn-setup').addEventListener('click', async () => {
  const pw = document.getElementById('setup-password').value;
  const pw2 = document.getElementById('setup-password-confirm').value;
  if (!pw || pw.length < 4) return showAuthError('パスワードは4文字以上');
  if (pw !== pw2) return showAuthError('パスワードが一致しません');
  const res = await fetch('/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: pw })
  });
  const result = await res.json();
  if (result.success) {
    authToken = result.token;
    localStorage.setItem('spw_token', authToken);
    showApp();
  } else {
    showAuthError(result.error);
  }
});

document.getElementById('btn-login').addEventListener('click', async () => {
  const pw = document.getElementById('login-password').value;
  if (!pw) return showAuthError('パスワードを入力してください');
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: pw })
  });
  const result = await res.json();
  if (result.success) {
    authToken = result.token;
    localStorage.setItem('spw_token', authToken);
    showApp();
  } else {
    showAuthError(result.error);
  }
});

document.getElementById('btn-update').addEventListener('click', async () => {
  if (!confirm('GitHubから最新版を取得してアップデートしますか？\n完了後、サービスは自動で再起動されます。')) return;
  const b = document.getElementById('btn-update');
  b.disabled = true;
  try {
    const res = await apiFetch('/api/admin/update', { method: 'POST' });
    const d = await res.json();
    if (!res.ok || !d.success) { alert('アップデートに失敗しました\n' + (d.error || '')); b.disabled = false; return; }
    if (!d.updated) { alert('すでに最新版です'); b.disabled = false; return; }
    b.textContent = '再起動中…';
  } catch (e) {
    alert('アップデートに失敗しました');
    b.disabled = false;
    return;
  }
  await waitForServer(120000);
  location.reload();
});

document.getElementById('btn-restart').addEventListener('click', async () => {
  if (!confirm('SPWサービスを再起動しますか？')) return;
  const b = document.getElementById('btn-restart');
  b.disabled = true;
  try { await apiFetch('/api/admin/restart', { method: 'POST' }); } catch (e) {}
  await waitForServer();
  location.reload();
});

document.getElementById('btn-logout').addEventListener('click', async () => {
  try { await apiFetch('/api/auth/logout', { method: 'POST' }); } catch (e) {}
  authToken = null;
  localStorage.removeItem('spw_token');
  data = { categories: [] };
  selectedCard = null;
  selectedCategoryId = null;
  markClean();
  document.getElementById('card-detail').style.display = 'none';
  document.getElementById('welcome-screen').style.display = 'flex';
  document.getElementById('category-list').innerHTML = '';
  document.getElementById('search-input').value = '';
  document.getElementById('app').style.display = 'none';
  document.getElementById('auth-screen').style.display = 'flex';
  document.getElementById('auth-setup').style.display = 'none';
  document.getElementById('auth-login').style.display = 'block';
  document.getElementById('login-password').value = '';
});

['setup-password', 'setup-password-confirm', 'login-password'].forEach(id => {
  document.getElementById(id).addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      if (id.startsWith('setup')) document.getElementById('btn-setup').click();
      else document.getElementById('btn-login').click();
    }
  });
});

async function loadData() {
  const res = await apiFetch('/api/passwords');
  if (!res.ok) {
    authToken = null;
    localStorage.removeItem('spw_token');
    location.reload();
    return;
  }
  try {
    const parsed = await res.json();
    data = normalizeData(parsed);
  } catch (e) {
    data = { categories: [] };
  }
  renderSidebar();
}

function normalizeData(parsed) {
  if (!parsed || !Array.isArray(parsed.categories)) return { categories: [] };
  parsed.categories.forEach(cat => {
    if (typeof cat.name !== 'string') cat.name = '';
    if (typeof cat.group !== 'string') cat.group = '';
    if (typeof cat.id !== 'string') cat.id = genId();
    if (!Array.isArray(cat.cards)) cat.cards = [];
    cat.cards.forEach(card => {
      if (typeof card.name !== 'string') card.name = '';
      if (typeof card.id !== 'string') card.id = genId();
      if (typeof card.memo !== 'string') card.memo = '';
      if (!Array.isArray(card.fields)) card.fields = [];
      card.fields.forEach(f => {
        if (typeof f.key !== 'string') f.key = '';
        if (typeof f.value !== 'string') f.value = '';
      });
    });
  });
  return parsed;
}

async function saveData() {
  try {
    const res = await apiFetch('/api/passwords', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    if (!res.ok) {
      alert('保存に失敗しました');
      return false;
    }
    markClean();
    return true;
  } catch (e) {
    alert('保存に失敗しました: サーバーに接続できません');
    return false;
  }
}

function collectCurrentInputs() {
  if (!selectedCard) return;
  if (!Array.isArray(selectedCard.fields)) selectedCard.fields = [];
  const nameInput = document.getElementById('detail-card-name');
  if (nameInput) selectedCard.name = nameInput.value;
  const memoInput = document.getElementById('detail-memo-input');
  if (memoInput) selectedCard.memo = memoInput.value;
  document.querySelectorAll('#detail-fields .field-row').forEach((row, idx) => {
    if (!selectedCard.fields[idx]) return;
    const keyInput = row.querySelector('.field-label-input');
    const valInput = row.querySelector('.field-value-input');
    if (keyInput) selectedCard.fields[idx].key = keyInput.value;
    if (valInput) selectedCard.fields[idx].value = valInput.value;
  });
}

function sortedByName(arr) {
  if (!Array.isArray(arr)) return [];
  return [...arr].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' }));
}

function renderSidebar(filter = '') {
  const list = document.getElementById('category-list');
  list.innerHTML = '';
  const lf = (filter || '').toLowerCase();

  // 大カテゴリ（group）で束ねる。group が空のカテゴリはトップにそのまま並ぶ
  const groups = new Map();
  sortedByName(data.categories).forEach(cat => {
    const g = (cat.group || '').trim();
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(cat);
  });
  const groupNames = [...groups.keys()].sort((a, b) =>
    a === '' ? -1 : b === '' ? 1 : a.localeCompare(b, undefined, { sensitivity: 'base' }));

  groupNames.forEach(g => {
    const cats = groups.get(g);
    // 検索時はヒットのあるカテゴリだけ残す（大カテゴリ名・カテゴリ名の一致も可）
    const visible = cats.map(cat => {
      const cards = Array.isArray(cat.cards) ? cat.cards : [];
      const sortedCards = sortedByName(cards);
      const nameHit = lf && (String(cat.name || '').toLowerCase().includes(lf) || g.toLowerCase().includes(lf));
      const filteredCards = sortedCards.filter(c =>
        !lf || nameHit || String(c.name || '').toLowerCase().includes(lf) ||
        (Array.isArray(c.fields) && c.fields.some(f => String(f.value || '').toLowerCase().includes(lf) || String(f.key || '').toLowerCase().includes(lf)))
      );
      return { cat, cards: lf ? filteredCards : sortedCards };
    }).filter(v => !lf || v.cards.length > 0);
    if (lf && visible.length === 0) return;

    const collapsed = !lf && g !== '' && collapsedGroups.has(g);
    if (g !== '') {
      const gEl = document.createElement('div');
      gEl.className = 'group-header';
      gEl.dataset.group = g;
      gEl.innerHTML = `<span class="group-arrow">${collapsed ? '▶' : '▼'}</span><span class="group-name">${escHtml(g)}</span>`;
      list.appendChild(gEl);
      if (collapsed) return;
    }

    visible.forEach(({ cat, cards }) => {
      const catEl = document.createElement('div');
      catEl.className = 'category-item' + (g !== '' ? ' in-group' : '');
      catEl.innerHTML = `
        <div class="category-header" data-id="${escAttr(cat.id || '')}">
          <span class="cat-name">${escHtml(cat.name || '')}</span>
          <span class="cat-actions">
            <button class="btn-small btn-add-card" data-cat="${escAttr(cat.id || '')}" title="カード追加">+</button>
            <button class="btn-small btn-group-cat" data-cat="${escAttr(cat.id || '')}" title="大カテゴリ設定">▦</button>
            <button class="btn-small btn-rename-cat" data-cat="${escAttr(cat.id || '')}" title="名前変更">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            <button class="btn-small btn-del-cat" data-cat="${escAttr(cat.id || '')}" title="削除">×</button>
          </span>
        </div>
      `;
      list.appendChild(catEl);

      cards.forEach(card => {
        const cardEl = document.createElement('div');
        cardEl.className = 'card-item' + (g !== '' ? ' in-group' : '') + (selectedCard && selectedCard.id === card.id ? ' active' : '');
        cardEl.dataset.cardId = card.id;
        cardEl.dataset.catId = cat.id;
        cardEl.innerHTML = `<span class="card-name">${escHtml(card.name || '')}</span>`;
        list.appendChild(cardEl);
      });
    });
  });
}

function isPasswordField(key) {
  const k = String(key || '').toLowerCase();
  return k.includes('パスワード') || k.includes('password') || k.includes('pass') || k.includes('secret');
}

function renderCategorySelect() {
  const sel = document.getElementById('detail-category-select');
  if (!sel) return;
  sel.innerHTML = '';
  sortedByName(data.categories).forEach(cat => {
    const opt = document.createElement('option');
    opt.value = cat.id;
    opt.textContent = (cat.group && cat.group.trim()) ? cat.group.trim() + ' / ' + cat.name : cat.name;
    sel.appendChild(opt);
  });
  if (selectedCategoryId) sel.value = selectedCategoryId;
}

function showCardDetail(catId, cardId, skipCollect = false) {
  if (!skipCollect) collectCurrentInputs();
  const cat = data.categories.find(c => c.id === catId);
  if (!cat || !Array.isArray(cat.cards)) return;
  const card = cat.cards.find(c => c.id === cardId);
  if (!card) return;

  selectedCard = card;
  selectedCategoryId = catId;
  renderCategorySelect();

  document.getElementById('welcome-screen').style.display = 'none';
  document.getElementById('card-detail').style.display = 'block';
  document.getElementById('detail-card-name').value = card.name || '';

  const memoInput = document.getElementById('detail-memo-input');
  if (memoInput) memoInput.value = card.memo || '';

  const fieldsDiv = document.getElementById('detail-fields');
  fieldsDiv.innerHTML = '';

  if (!Array.isArray(card.fields)) card.fields = [];
  card.fields.forEach((field, idx) => {
    if (typeof field.key !== 'string') field.key = '';
    if (typeof field.value !== 'string') field.value = '';
    const row = document.createElement('div');
    row.className = 'field-row';
    const isPasswordType = field.masked !== undefined || isPasswordField(field.key || '');
    const isCurrentlyHidden = isPasswordType && field.masked !== false;
    const eyeOpen = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
    const eyeClosed = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
    row.innerHTML = `
      <input type="text" class="field-label-input" data-idx="${idx}" value="${escAttr(field.key)}">
      <div class="field-input-wrap">
        <input type="${isCurrentlyHidden ? 'password' : 'text'}" class="field-value-input" data-idx="${idx}" value="${escAttr(field.value)}">
        ${isPasswordType ? `<button class="btn-toggle-pw" data-idx="${idx}" title="表示切替">${isCurrentlyHidden ? eyeOpen : eyeClosed}</button>` : ''}
        <button class="btn-copy" data-idx="${idx}">コピー</button>
        <button class="btn-delete-field" data-idx="${idx}" title="削除">×</button>
      </div>
    `;
    fieldsDiv.appendChild(row);
  });

  renderSidebar(document.getElementById('search-input').value);
}

function escHtml(s) {
  const d = document.createElement('div');
  d.textContent = String(s ?? '');
  return d.innerHTML;
}

function escAttr(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function genId() {
  return 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function fallbackCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  document.body.removeChild(ta);
}

document.getElementById('category-list').addEventListener('click', e => {
  const groupHeader = e.target.closest('.group-header');
  if (groupHeader) {
    const g = groupHeader.dataset.group;
    if (collapsedGroups.has(g)) collapsedGroups.delete(g); else collapsedGroups.add(g);
    localStorage.setItem('spw_collapsed_groups', JSON.stringify([...collapsedGroups]));
    renderSidebar(document.getElementById('search-input').value);
    return;
  }

  const groupCat = e.target.closest('.btn-group-cat');
  if (groupCat) {
    const cat = data.categories.find(c => c.id === groupCat.dataset.cat);
    if (!cat) return;
    openCategoryModal({
      title: '大カテゴリ設定: ' + cat.name,
      showName: false,
      group: cat.group || '',
      onOk: (name, group) => {
        cat.group = group;
        saveData();
        renderSidebar(document.getElementById('search-input').value);
        renderCategorySelect();
      }
    });
    return;
  }

  const addCard = e.target.closest('.btn-add-card');
  if (addCard) {
    collectCurrentInputs();
    const catId = addCard.dataset.cat;
    const cat = data.categories.find(c => c.id === catId);
    if (!cat) return;
    const card = { id: genId(), name: '新しいカード', memo: '', fields: [{ key: 'ID', value: '' }, { key: 'パスワード', value: '' }] };
    cat.cards.push(card);
    saveData();
    showCardDetail(catId, card.id);
    return;
  }

  const renameCat = e.target.closest('.btn-rename-cat');
  if (renameCat) {
    const catId = renameCat.dataset.cat;
    const cat = data.categories.find(c => c.id === catId);
    if (!cat) return;
    const newName = prompt('カテゴリー名を入力:', cat.name);
    if (!newName || newName === cat.name) return;
    cat.name = newName;
    saveData();
    renderSidebar(document.getElementById('search-input').value);
    renderCategorySelect();
    return;
  }

  const delCat = e.target.closest('.btn-del-cat');
  if (delCat) {
    const catId = delCat.dataset.cat;
    if (!confirm('カテゴリーを削除しますか？')) return;
    data.categories = data.categories.filter(c => c.id !== catId);
    saveData();
    if (selectedCategoryId === catId) {
      selectedCard = null;
      selectedCategoryId = null;
      document.getElementById('card-detail').style.display = 'none';
      document.getElementById('welcome-screen').style.display = 'flex';
    }
    renderSidebar(document.getElementById('search-input').value);
    renderCategorySelect();
    return;
  }

  const cardEl = e.target.closest('.card-item');
  if (cardEl) showCardDetail(cardEl.dataset.catId, cardEl.dataset.cardId);
});

document.getElementById('search-input').addEventListener('input', e => {
  renderSidebar(e.target.value);
});

document.getElementById('btn-add-category').addEventListener('click', () => {
  openCategoryModal({
    title: 'カテゴリー追加',
    showName: true,
    onOk: (name, group) => {
      if (!name) return;
      data.categories.push({ id: genId(), name, group, cards: [] });
      saveData();
      renderSidebar();
      renderCategorySelect();
    }
  });
});

document.getElementById('btn-add-field').addEventListener('click', () => {
  if (!selectedCard) return;
  collectCurrentInputs();
  if (!Array.isArray(selectedCard.fields)) selectedCard.fields = [];
  selectedCard.fields.push({ key: '新しい項目', value: '', masked: true });
  markDirty();
  showCardDetail(selectedCategoryId, selectedCard.id, true);
});

document.getElementById('detail-category-select').addEventListener('change', e => {
  if (!selectedCard || !selectedCategoryId) return;
  const newCatId = e.target.value;
  if (newCatId === selectedCategoryId) return;
  collectCurrentInputs();
  const oldCat = data.categories.find(c => c.id === selectedCategoryId);
  const newCat = data.categories.find(c => c.id === newCatId);
  if (!oldCat || !newCat) return;
  oldCat.cards = oldCat.cards.filter(c => c.id !== selectedCard.id);
  newCat.cards.push(selectedCard);
  selectedCategoryId = newCatId;
  saveData();
  renderSidebar(document.getElementById('search-input').value);
});

document.getElementById('btn-delete-card').addEventListener('click', () => {
  if (!selectedCard || !selectedCategoryId) return;
  if (!confirm('カードを削除しますか？')) return;
  const cat = data.categories.find(c => c.id === selectedCategoryId);
  if (!cat) return;
  cat.cards = cat.cards.filter(c => c.id !== selectedCard.id);
  saveData();
  selectedCard = null;
  selectedCategoryId = null;
  document.getElementById('card-detail').style.display = 'none';
  document.getElementById('welcome-screen').style.display = 'flex';
  renderSidebar(document.getElementById('search-input').value);
});

document.getElementById('detail-fields').addEventListener('click', e => {
  const toggleBtn = e.target.closest('.btn-toggle-pw');
  if (toggleBtn) {
    const row = toggleBtn.closest('.field-row');
    const input = row.querySelector('.field-value-input');
    const idx = parseInt(toggleBtn.dataset.idx);
    if (selectedCard && selectedCard.fields[idx]) {
      selectedCard.fields[idx].masked = input.type === 'password' ? false : true;
      markDirty();
    }
    if (input.type === 'password') {
      input.type = 'text';
      toggleBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
    } else {
      input.type = 'password';
      toggleBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
    }
    return;
  }

  const copyBtn = e.target.closest('.btn-copy');
  if (copyBtn) {
    const row = copyBtn.closest('.field-row');
    const input = row.querySelector('.field-value-input');
    const text = input.value;
    function showCopied() {
      copyBtn.textContent = 'コピー済み';
      copyBtn.classList.add('copied');
      setTimeout(() => { copyBtn.textContent = 'コピー'; copyBtn.classList.remove('copied'); }, 1500);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(showCopied).catch(() => { fallbackCopy(text); showCopied(); });
    } else {
      fallbackCopy(text); showCopied();
    }
    return;
  }

  const delBtn = e.target.closest('.btn-delete-field');
  if (delBtn) {
    const idx = parseInt(delBtn.dataset.idx);
    if (!selectedCard || !Array.isArray(selectedCard.fields)) return;
    collectCurrentInputs();
    selectedCard.fields.splice(idx, 1);
    markDirty();
    showCardDetail(selectedCategoryId, selectedCard.id, true);
  }
});

document.getElementById('btn-save-card').addEventListener('click', () => {
  if (!selectedCard) return;
  collectCurrentInputs();
  saveData();
  renderSidebar(document.getElementById('search-input').value);
});

document.getElementById('btn-export').addEventListener('click', () => {
  document.getElementById('export-modal').style.display = 'flex';
});

document.getElementById('btn-export-cancel').addEventListener('click', () => {
  document.getElementById('export-modal').style.display = 'none';
});

document.getElementById('btn-export-confirm').addEventListener('click', async () => {
  const res = await apiFetch('/api/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({})
  });
  if (!res.ok) { alert('エクスポートに失敗しました'); return; }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const filename = disposition.includes('filename=')
    ? disposition.split('filename=')[1].replace(/"/g, '')
    : 'spw.zip';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  document.getElementById('export-modal').style.display = 'none';
});

document.getElementById('export-modal').addEventListener('click', e => {
  if (e.target === e.currentTarget) document.getElementById('export-modal').style.display = 'none';
});

document.getElementById('btn-import').addEventListener('click', () => {
  document.getElementById('import-modal').style.display = 'flex';
  document.getElementById('import-password').value = '';
  document.getElementById('import-file').value = '';
  document.getElementById('import-password').focus();
});

document.getElementById('btn-import-cancel').addEventListener('click', () => {
  document.getElementById('import-modal').style.display = 'none';
});

document.getElementById('btn-import-confirm').addEventListener('click', async () => {
  const password = document.getElementById('import-password').value;
  const fileInput = document.getElementById('import-file');
  if (!password) return alert('パスワードを入力してください');
  if (!fileInput.files.length) return alert('ファイルを選択してください');
  const file = fileInput.files[0];
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      if (typeof reader.result !== 'string' || !reader.result.includes(',')) {
        alert('インポートに失敗しました: ファイルを読み込めません');
        return;
      }
      const base64 = reader.result.split(',')[1];
      if (!base64) {
        alert('インポートに失敗しました: ファイルを読み込めません');
        return;
      }
      const res = await apiFetch('/api/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, fileData: base64 })
      });
      const result = await res.json();
      if (result.success) {
        alert('インポートが完了しました');
        document.getElementById('import-modal').style.display = 'none';
        await loadData();
        selectedCard = null;
        selectedCategoryId = null;
        document.getElementById('card-detail').style.display = 'none';
        document.getElementById('welcome-screen').style.display = 'flex';
      } else {
        alert('インポートに失敗しました: ' + (result.error || '不明なエラー'));
      }
    } catch (e) {
      alert('インポートに失敗しました: サーバーに接続できません');
    }
  };
  reader.onerror = () => alert('インポートに失敗しました: ファイルを読み込めません');
  reader.readAsDataURL(file);
});

document.getElementById('import-modal').addEventListener('click', e => {
  if (e.target === e.currentTarget) document.getElementById('import-modal').style.display = 'none';
});

document.getElementById('btn-change-pw').addEventListener('click', () => {
  document.getElementById('change-pw-modal').style.display = 'flex';
  document.getElementById('current-password').value = '';
  document.getElementById('new-password').value = '';
  document.getElementById('new-password-confirm').value = '';
  document.getElementById('current-password').focus();
});

document.getElementById('btn-change-pw-cancel').addEventListener('click', () => {
  document.getElementById('change-pw-modal').style.display = 'none';
});

document.getElementById('btn-change-pw-confirm').addEventListener('click', async () => {
  const current = document.getElementById('current-password').value;
  const newPw = document.getElementById('new-password').value;
  const newPw2 = document.getElementById('new-password-confirm').value;
  if (!current) return alert('現在のパスワードを入力してください');
  if (!newPw || newPw.length < 4) return alert('新しいパスワードは4文字以上');
  if (newPw !== newPw2) return alert('パスワードが一致しません');
  const res = await apiFetch('/api/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword: current, newPassword: newPw })
  });
  const result = await res.json();
  if (result.success) {
    alert('パスワードを変更しました');
    document.getElementById('change-pw-modal').style.display = 'none';
  } else {
    alert(result.error || '変更に失敗しました');
  }
});

document.getElementById('change-pw-modal').addEventListener('click', e => {
  if (e.target === e.currentTarget) document.getElementById('change-pw-modal').style.display = 'none';
});

document.getElementById('detail-card-name').addEventListener('input', () => markDirty());

document.getElementById('detail-memo-input').addEventListener('input', () => markDirty());

document.getElementById('detail-fields').addEventListener('input', e => {
  if (e.target.classList.contains('field-label-input') || e.target.classList.contains('field-value-input')) {
    markDirty();
  }
});

// ---------- 同期 (sync) ----------
let syncRole = 'source';

function setSyncRole(r) {
  syncRole = (r === 'destination') ? 'destination' : 'source';
  document.getElementById('sync-role-source').classList.toggle('active', syncRole === 'source');
  document.getElementById('sync-role-dest').classList.toggle('active', syncRole === 'destination');
  document.getElementById('sync-role-desc').textContent = syncRole === 'source'
    ? 'このPCが「同期元」: 相手（同期先）へ暗号化データを送ります。保存すると相手は自動で「同期先」になります。'
    : 'このPCが「同期先」: 相手（同期元）から暗号化データを受け取ります。保存すると相手は自動で「同期元」になります。';
}

function fmtSyncDate(s) {
  try {
    const d = new Date(s);
    if (isNaN(d)) return s;
    const p = n => String(n).padStart(2, '0');
    return d.getFullYear() + '/' + p(d.getMonth() + 1) + '/' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  } catch { return s; }
}

function fmtSyncText(s) {
  if (typeof s !== 'string') return s;
  return s.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?/g, m => fmtSyncDate(m));
}

function renderSyncStatus(cfg) {
  const roleLabel = cfg.role === 'destination' ? '同期先' : '同期元';
  const peerLabel = cfg.peer_name ? cfg.peer_name + '（' + cfg.peer + '）' : (cfg.peer || '未設定');
  const last = cfg.last_sync ? '最終同期: ' + fmtSyncDate(cfg.last_sync) : '最終同期: まだありません';
  const result = cfg.last_result ? '結果: ' + fmtSyncText(cfg.last_result) : '';
  document.getElementById('sync-status').textContent =
    '役割: ' + roleLabel + ' ／ 相手: ' + peerLabel + ' ／ 時刻: ' + (cfg.sync_time || '--:--') + ' ／ ' + last + (result ? ' ／ ' + result : '');
}

async function openSyncSettings() {
  document.getElementById('sync-modal').style.display = 'flex';
  document.getElementById('sync-status').textContent = '読み込み中…';
  setSyncRole('source');
  try {
    const [peerRes, cfgRes] = await Promise.all([apiFetch('/api/sync/peers'), apiFetch('/api/sync/config')]);
    const peers = await peerRes.json();
    const cfg = await cfgRes.json();
    if (!cfg || cfg.error) { document.getElementById('sync-status').textContent = '設定の読み込みに失敗しました'; return; }
    setSyncRole(cfg.role === 'destination' ? 'destination' : 'source');
    const sel = document.getElementById('sync-peer');
    const cur = cfg.peer || '';
    const list = (peers && peers.peers) || [];
    sel.innerHTML = '<option value="">-- 選択してください --</option>' + list.map(p => {
      const state = p.online ? '' : '（オフライン）';
      const label = p.name + ' [' + p.dns + ']' + state;
      const selected = p.url === cur ? ' selected' : '';
      return '<option value="' + escAttr(p.url) + '" data-name="' + escAttr(p.name) + '"' + selected + '>' + escHtml(label) + '</option>';
    }).join('');
    if (cur && !list.some(p => p.url === cur)) {
      sel.innerHTML += '<option value="' + escAttr(cur) + '" selected>' + escHtml(cfg.peer_name ? cfg.peer_name + ' [' + cur + ']' : cur) + '（一覧外）</option>';
    }
    document.getElementById('sync-time').value = cfg.sync_time || '03:00';
    renderSyncStatus(cfg);
  } catch (e) {
    document.getElementById('sync-status').textContent = '設定の読み込みに失敗しました';
  }
}

function closeSyncSettings() {
  document.getElementById('sync-modal').style.display = 'none';
}

document.getElementById('btn-sync').addEventListener('click', openSyncSettings);
document.getElementById('btn-sync-close').addEventListener('click', closeSyncSettings);
document.getElementById('sync-role-source').addEventListener('click', () => setSyncRole('source'));
document.getElementById('sync-role-dest').addEventListener('click', () => setSyncRole('destination'));
document.getElementById('sync-modal').addEventListener('click', e => {
  if (e.target === e.currentTarget) closeSyncSettings();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.getElementById('sync-modal').style.display !== 'none') closeSyncSettings();
});

document.getElementById('btn-sync-save').addEventListener('click', async () => {
  const sel = document.getElementById('sync-peer');
  const peer = sel.value;
  const peerName = sel.selectedOptions.length ? (sel.selectedOptions[0].dataset.name || '') : '';
  const syncTime = document.getElementById('sync-time').value;
  if (!peer) return alert('同期相手を選択してください');
  if (!syncTime) return alert('同期時刻を指定してください');
  const res = await apiFetch('/api/sync/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: syncRole, peer, peer_name: peerName, sync_time: syncTime })
  });
  const d = await res.json();
  if (!res.ok || !d.ok) return alert(d.error || '保存に失敗しました');
  alert(d.peer_message || '保存しました');
  const cfgRes = await apiFetch('/api/sync/config');
  const cfg = await cfgRes.json();
  if (cfg && !cfg.error) renderSyncStatus(cfg);
});

document.getElementById('btn-sync-now').addEventListener('click', async () => {
  const b = document.getElementById('btn-sync-now');
  b.disabled = true; b.textContent = '同期中…';
  try {
    const res = await apiFetch('/api/sync/run', { method: 'POST' });
    const d = await res.json();
    if (!res.ok || !d.ok) alert(fmtSyncText(d.error || '同期に失敗しました'));
    else { alert(fmtSyncText(d.message || '同期しました')); loadData(); }
    const cfgRes = await apiFetch('/api/sync/config');
    const cfg = await cfgRes.json();
    if (cfg && !cfg.error) renderSyncStatus(cfg);
  } catch (e) {
    alert('同期に失敗しました');
  }
  b.disabled = false; b.textContent = '⚡ 今すぐ同期';
});

document.getElementById('btn-sync-stop').addEventListener('click', async () => {
  if (!confirm('同期を停止しますか？\n相手の指定が外れ、自動同期も行われなくなります。')) return;
  const b = document.getElementById('btn-sync-stop');
  b.disabled = true;
  try {
    const res = await apiFetch('/api/sync/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    const d = await res.json();
    if (!res.ok || !d.ok) alert(d.error || '停止に失敗しました');
    else alert(d.peer_message || '同期を停止しました');
    const cfgRes = await apiFetch('/api/sync/config');
    const cfg = await cfgRes.json();
    if (cfg && !cfg.error) { document.getElementById('sync-peer').value = ''; renderSyncStatus(cfg); }
  } catch (e) {
    alert('停止に失敗しました');
  }
  b.disabled = false;
});

// ---------- カテゴリー／大カテゴリ入力モーダル ----------
let categoryModalCallback = null;

function openCategoryModal({ title, showName, name = '', group = '', onOk }) {
  document.getElementById('category-modal-title').textContent = title;
  const nameInput = document.getElementById('category-name-input');
  nameInput.style.display = showName ? '' : 'none';
  nameInput.value = name;
  const groupInput = document.getElementById('category-group-input');
  groupInput.value = group;
  // 既存の大カテゴリをプルダウン候補に（新規入力も可）
  const existing = [...new Set(data.categories.map(c => (c.group || '').trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  document.getElementById('group-list').innerHTML =
    existing.map(g => `<option value="${escAttr(g)}"></option>`).join('');
  categoryModalCallback = onOk;
  document.getElementById('category-modal').style.display = 'flex';
  (showName ? nameInput : groupInput).focus();
}

function closeCategoryModal() {
  document.getElementById('category-modal').style.display = 'none';
  categoryModalCallback = null;
}

document.getElementById('btn-category-cancel').addEventListener('click', closeCategoryModal);
document.getElementById('category-modal').addEventListener('click', e => {
  if (e.target === e.currentTarget) closeCategoryModal();
});
document.getElementById('btn-category-confirm').addEventListener('click', () => {
  const name = document.getElementById('category-name-input').value.trim();
  const group = document.getElementById('category-group-input').value.trim();
  const cb = categoryModalCallback;
  closeCategoryModal();
  if (cb) cb(name, group);
});
['category-name-input', 'category-group-input'].forEach(id => {
  document.getElementById(id).addEventListener('keydown', e => {
    if (e.key === 'Enter') document.getElementById('btn-category-confirm').click();
  });
});

checkAuth();
