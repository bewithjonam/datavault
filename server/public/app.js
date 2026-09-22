/* DataVault table browser — read-only. All writes happen through the API (Postman, curl). */
(() => {
  const $ = (id) => document.getElementById(id);
  const els = {
    list: $('table-list'), title: $('table-title'), meta: $('table-meta'), filter: $('filter'), pageSize: $('page-size'),
    refresh: $('refresh'), error: $('error'), grid: $('grid'), empty: $('empty'), prev: $('prev'), next: $('next'),
    pageInfo: $('page-info'), dbStatus: $('db-status'),
  };

  const state = { table: null, page: 1, pageSize: 50, orderBy: undefined, dir: 'desc', filter: '' };

  function readHash() {
    const params = new URLSearchParams(location.hash.slice(1));
    state.table = params.get('t') || null;
    state.page = Number(params.get('p')) || 1;
    state.pageSize = Number(params.get('n')) || 50;
    state.orderBy = params.get('o') || undefined;
    state.dir = params.get('d') === 'asc' ? 'asc' : 'desc';
    state.filter = params.get('q') || '';
  }
  function writeHash() {
    const p = new URLSearchParams();
    if (state.table) p.set('t', state.table);
    if (state.page > 1) p.set('p', String(state.page));
    if (state.pageSize !== 50) p.set('n', String(state.pageSize));
    if (state.orderBy) p.set('o', state.orderBy);
    if (state.dir !== 'desc') p.set('d', state.dir);
    if (state.filter) p.set('q', state.filter);
    history.replaceState(null, '', '#' + p.toString());
  }

  async function api(path) {
    const res = await fetch(path);
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(body?.error?.message || `HTTP ${res.status}`);
    return body;
  }

  function showError(msg) { els.error.textContent = msg; els.error.hidden = !msg; }

  async function loadTables() {
    try {
      const health = await api('/api/health');
      els.dbStatus.textContent = health.database === 'up' ? 'PostgreSQL connected' : 'database down';
    } catch { els.dbStatus.textContent = 'API unreachable'; }

    const { items } = await api('/api/tables');
    els.list.innerHTML = '';
    for (const t of items) {
      const a = document.createElement('a');
      a.href = '#t=' + t.name;
      a.dataset.table = t.name;
      a.innerHTML = `<span>${t.name}</span><span class="count">${t.rowCount.toLocaleString()}</span>`;
      a.addEventListener('click', (e) => { e.preventDefault(); selectTable(t.name); });
      els.list.appendChild(a);
    }
    if (!state.table && items.length) state.table = items[0].name;
    highlightActive();
  }

  function highlightActive() {
    for (const a of els.list.querySelectorAll('a')) a.classList.toggle('active', a.dataset.table === state.table);
  }

  function selectTable(name) {
    state.table = name; state.page = 1; state.orderBy = undefined; state.dir = 'desc'; state.filter = '';
    els.filter.value = '';
    highlightActive(); writeHash(); loadRows();
  }

  function formatCell(td, value, dataType) {
    if (value === null || value === undefined) { td.textContent = 'null'; td.classList.add('null'); return; }
    if (typeof value === 'boolean') { td.textContent = String(value); td.classList.add(value ? 'bool-true' : 'bool-false'); return; }
    if (typeof value === 'object') {
      const compact = JSON.stringify(value);
      td.textContent = compact.length > 80 ? compact.slice(0, 80) + '…' : compact;
      td.classList.add('json'); td.title = 'Click to expand';
      td.addEventListener('click', () => {
        const open = td.classList.toggle('open');
        td.textContent = open ? JSON.stringify(value, null, 2) : (compact.length > 80 ? compact.slice(0, 80) + '…' : compact);
      });
      return;
    }
    if (dataType.startsWith('timestamp') && typeof value === 'string') { td.textContent = value.replace('T', ' ').replace(/\.\d+Z$/, 'Z'); return; }
    td.textContent = String(value);
  }

  async function loadRows() {
    if (!state.table) return;
    showError('');
    els.title.textContent = state.table;
    els.meta.textContent = 'Loading…';
    const p = new URLSearchParams({ page: state.page, pageSize: state.pageSize, dir: state.dir });
    if (state.orderBy) p.set('orderBy', state.orderBy);
    if (state.filter) p.set('filter', state.filter);
    let data;
    try { data = await api(`/api/tables/${encodeURIComponent(state.table)}?${p}`); }
    catch (err) { showError(err.message); els.meta.textContent = ''; return; }

    state.orderBy = data.orderBy; state.dir = data.dir;
    els.meta.textContent = `${data.total.toLocaleString()} row${data.total === 1 ? '' : 's'}` + (state.filter ? ` matching “${state.filter}”` : '') + ` · sorted by ${data.orderBy} ${data.dir}`;

    const thead = els.grid.querySelector('thead'); const tbody = els.grid.querySelector('tbody');
    thead.innerHTML = ''; tbody.innerHTML = '';
    const tr = document.createElement('tr');
    for (const col of data.columns) {
      const th = document.createElement('th');
      th.innerHTML = `${col.name}${col.name === data.orderBy ? (data.dir === 'asc' ? ' ▲' : ' ▼') : ''}<span class="type">${col.dataType}</span>`;
      if (col.name === data.orderBy) th.classList.add('sorted');
      th.addEventListener('click', () => {
        if (state.orderBy === col.name) state.dir = state.dir === 'asc' ? 'desc' : 'asc';
        else { state.orderBy = col.name; state.dir = 'desc'; }
        state.page = 1; writeHash(); loadRows();
      });
      tr.appendChild(th);
    }
    thead.appendChild(tr);

    for (const row of data.rows) {
      const r = document.createElement('tr');
      for (const col of data.columns) { const td = document.createElement('td'); formatCell(td, row[col.name], col.dataType); r.appendChild(td); }
      tbody.appendChild(r);
    }
    els.empty.hidden = data.rows.length > 0;
    els.grid.hidden = data.rows.length === 0;
    els.pageInfo.textContent = `Page ${data.page} of ${data.totalPages}`;
    els.prev.disabled = data.page <= 1; els.next.disabled = data.page >= data.totalPages;
  }

  let filterTimer;
  els.filter.addEventListener('input', () => {
    clearTimeout(filterTimer);
    filterTimer = setTimeout(() => { state.filter = els.filter.value.trim(); state.page = 1; writeHash(); loadRows(); }, 300);
  });
  els.pageSize.addEventListener('change', () => { state.pageSize = Number(els.pageSize.value); state.page = 1; writeHash(); loadRows(); });
  els.refresh.addEventListener('click', () => { loadTables().then(loadRows); });
  els.prev.addEventListener('click', () => { state.page -= 1; writeHash(); loadRows(); });
  els.next.addEventListener('click', () => { state.page += 1; writeHash(); loadRows(); });
  window.addEventListener('hashchange', () => { readHash(); els.filter.value = state.filter; els.pageSize.value = String(state.pageSize); highlightActive(); loadRows(); });

  readHash();
  els.filter.value = state.filter; els.pageSize.value = String(state.pageSize);
  loadTables().then(loadRows).catch((err) => showError(err.message));
})();
