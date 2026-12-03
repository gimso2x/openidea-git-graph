/**
 * Git Graph for OpenIDEA - view logic (Sourcetree + VS Code Git Graph style).
 *
 * Talks to the plugin's Rust side over `window.openidea.postMessage` /
 * `onMessage`, renders a lane graph with a repository sidebar, a Working Copy
 * staging/commit panel, two-commit comparison, and right-click Git operations.
 */
(function () {
  'use strict';

  const bridge = typeof window !== 'undefined' && window.openidea ? window.openidea : null;
  const layoutApi = window.GitGraphLayout;
  const ROW_HEIGHT = 30;
  const MIN_GRAPH_W = 140;
  const WORKING_HASH = '__WORKING__';
  const PREFS_KEY = 'openidea.git-graph.prefs.v1';
  const MAX_DETAILS_CACHE = 100;

  const i18n = window.GitGraphI18n;
  const t = (key, vars) => (i18n ? i18n.t(key, vars) : key);

  const detailsCache = new Map();
  let searchTimer = 0;
  let vcsTimer = 0;

  function loadPrefs() {
    try {
      const raw = window.localStorage.getItem(PREFS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function savePrefs(patch) {
    try {
      const next = Object.assign(loadPrefs(), patch);
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    } catch (_) {
      /* ignore storage errors in restricted webviews */
    }
  }

  const state = {
    seq: 0,
    loadSeq: 0,
    detailsSeq: 0,
    data: null,
    layout: null,
    selected: null,
    compareFrom: null,
    compareMode: null,
    filter: '__ALL__',
    order: 'date',
    limit: 250,
    search: '',
    view: 'history',
    loading: false,
    pendingPush: false,
  };

  const $ = (id) => document.getElementById(id);

  /* ------------------------------------------------------------------ helpers */

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function formatDate(seconds) {
    if (!seconds) return '-';
    const d = new Date(seconds * 1000);
    if (Number.isNaN(d.getTime())) return '-';
    const now = new Date();
    const year = d.getFullYear() === now.getFullYear() ? '' : d.getFullYear() + '-';
    return year + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function fullDate(seconds) {
    if (!seconds) return '';
    const d = new Date(seconds * 1000);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString();
  }

  function hashString(text) {
    let h = 0;
    for (let i = 0; i < text.length; i++) {
      h = (h * 31 + text.charCodeAt(i)) >>> 0;
    }
    return h;
  }

  function branchColor(name) {
    const palette = layoutApi ? layoutApi.PALETTE : ['#3b82f6'];
    return palette[hashString(name) % palette.length];
  }

  function shortName(remoteRef) {
    const slash = remoteRef.indexOf('/');
    return slash >= 0 ? remoteRef.slice(slash + 1) : remoteRef;
  }

  function formatTrack(track) {
    if (!track) return '';
    const t = String(track).trim();
    if (!t || t === '=') return '';
    if (t === '>') return '↑';
    if (t === '<') return '↓';
    if (t === '<>') return '↑↓';
    if (t === 'gone') return '×';
    const parts = [];
    const ahead = t.match(/ahead\s+(\d+)/i);
    const behind = t.match(/behind\s+(\d+)/i);
    if (ahead) parts.push('↑' + ahead[1]);
    if (behind) parts.push('↓' + behind[1]);
    return parts.join(' ');
  }

  function commitByHash(hash) {
    if (!state.data || !Array.isArray(state.data.commits)) return null;
    return state.data.commits.find((c) => c.hash === hash) || null;
  }

  /* ------------------------------------------------------------------- bridge */

  function send(message) {
    const seq = ++state.seq;
    const payload = Object.assign({}, message, { seq: seq });
    if (bridge && typeof bridge.postMessage === 'function') {
      bridge.postMessage(JSON.stringify(payload));
    } else if (window.GitGraphDemo) {
      window.GitGraphDemo.handle(payload, receive);
    } else {
      showBanner(t('status.previewUnavailable'), true);
    }
    return seq;
  }

  function receive(text) {
    let message;
    try {
      message = JSON.parse(text);
    } catch (err) {
      return;
    }
    if (!message || typeof message.op !== 'string') return;

    switch (message.op) {
      case 'graph':
        if (message.seq !== undefined && message.seq !== state.loadSeq) return;
        applyGraph(message.data);
        break;
      case 'details':
        if (message.seq !== undefined && message.seq !== state.detailsSeq) return;
        applyDetails(message.data);
        break;
      case 'compare':
        if (message.seq !== undefined && message.seq !== state.detailsSeq) return;
        applyCompare(message.data);
        break;
      case 'error':
        state.loading = false;
        showBanner(message.message || t('err.unknown'), true);
        break;
      case 'diff-error':
        showBanner(message.error || t('err.unknown'), true);
        break;
      case 'action-result':
        handleActionResult(message);
        break;
      case 'vcs-changed':
        window.clearTimeout(vcsTimer);
        vcsTimer = window.setTimeout(() => loadGraph(false), 250);
        break;
      default:
        break;
    }
  }

  /* -------------------------------------------------------------------- state */

  function showBanner(text, isError) {
    const banner = $('state-banner');
    if (!banner) return;
    if (!text) {
      banner.classList.add('hidden');
      banner.textContent = '';
      return;
    }
    banner.textContent = text;
    banner.classList.remove('hidden');
    banner.classList.toggle('info', !isError);
  }

  let toastTimer = 0;

  function toast(text, kind) {
    const node = $('toast');
    if (!node) return;
    node.textContent = text;
    node.classList.remove('hidden', 'success', 'error');
    if (kind) node.classList.add(kind);
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => node.classList.add('hidden'), 4200);
  }

  function loadGraph(showLoading) {
    state.loading = true;
    if (showLoading !== false) showBanner(t('status.loading'), false);
    state.loadSeq = send({
      op: 'load',
      limit: state.limit,
      branch: state.filter,
      order: state.order,
    });
  }

  function applyGraph(data) {
    state.loading = false;
    state.data = data || null;
    if (!data || !Array.isArray(data.commits)) {
      showBanner(t('err.graphData'), true);
      return;
    }
    if (data.commits.length === 0) {
      showBanner(t('status.emptyRepo'), false);
    } else {
      showBanner('', false);
    }
    renderHeader(data);
    renderSidebar(data);
    renderBranchOptions(data);
    renderGraph();
    renderWorkingCopy(data);
    if (state.selected && !commitByHash(state.selected)) closeDetails();
    else if (state.selected) loadDetails(state.selected, true);
  }

  /* ------------------------------------------------------------------- header */

  function renderHeader(data) {
    const headPill = $('head-pill');
    if (headPill) {
      headPill.textContent = data.headBranch || (data.headHash ? data.headHash.slice(0, 8) + ' (detached)' : t('status.none'));
      headPill.title = data.headHash ? 'HEAD: ' + data.headHash : '';
    }
    const dirty = $('dirty-pill');
    if (dirty) {
      if (data.uncommittedCount > 0) {
        dirty.textContent = t('status.dirty', { count: data.uncommittedCount });
        dirty.title = t('status.dirtyTitle', { count: data.uncommittedCount });
        dirty.classList.remove('hidden');
      } else {
        dirty.classList.add('hidden');
      }
    }
    const dirtyCount = $('sidebar-dirty-count');
    if (dirtyCount) {
      dirtyCount.textContent = String(data.uncommittedCount || 0);
      dirtyCount.classList.toggle('hidden', !data.uncommittedCount);
    }
    const op = data.workingCopy && data.workingCopy.operation;
    const opPill = $('op-pill');
    const abortBtn = $('btn-abort-op');
    if (opPill) {
      opPill.textContent = op ? t('status.opRunning', { op: op }) : '';
      opPill.classList.toggle('hidden', !op);
    }
    if (abortBtn) abortBtn.classList.toggle('hidden', !op);
  }

  /* ------------------------------------------------------------------ sidebar */

  function sidebarItem(label, meta, color, options) {
    const item = el('button', 'sidebar-item');
    item.type = 'button';
    if (options && options.isHead) item.classList.add('is-head');
    if (options && options.active) item.classList.add('active');
    const dot = el('span', 'sidebar-ref-dot');
    dot.style.setProperty('--dot-color', color);
    item.appendChild(dot);
    const text = el('span', 'sidebar-item-label', label);
    text.title = label;
    item.appendChild(text);
    if (meta) item.appendChild(el('span', 'sidebar-item-meta', meta));
    return item;
  }

  function renderSidebar(data) {
    const refs = Array.isArray(data.branches) ? data.branches : [];
    const locals = refs.filter((r) => r.kind === 'local');
    const remotes = refs.filter((r) => r.kind === 'remote');
    const tags = refs.filter((r) => r.kind === 'tag');

    const headName = data.headBranch;
    locals.sort((a, b) => {
      if (a.isHead !== b.isHead) return a.isHead ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    fillList('sidebar-branches', locals, (ref) => {
      const meta = formatTrack(ref.track);
      return sidebarItem(ref.name, meta, branchColor(ref.name), {
        isHead: ref.isHead,
        active: state.filter === ref.name,
      });
    }, (ref, item) => wireRefItem(item, ref, 'local'));

    fillList('sidebar-remotes', remotes, (ref) => {
      return sidebarItem(ref.name, '', branchColor(ref.name), { active: state.filter === ref.name });
    }, (ref, item) => wireRefItem(item, ref, 'remote'));

    fillList('sidebar-tags', tags, (ref) => {
      return sidebarItem(ref.name, '', '#f59e0b', { active: state.filter === ref.name });
    }, (ref, item) => wireRefItem(item, ref, 'tag'));

    const stashes = Array.isArray(data.stashes) ? data.stashes : [];
    fillList('sidebar-stashes', stashes, (stash) => {
      return sidebarItem(stash.selector + ' · ' + stash.message, '', '#c084fc', {});
    }, (stash, item) => {
      item.addEventListener('click', () => openStashMenuAt(item, stash));
      item.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        openStashMenuAt(item, stash, event.clientX, event.clientY);
      });
      item.title = stash.message;
    });

    setCount('sidebar-branches-count', locals.length);
    setCount('sidebar-remotes-count', remotes.length);
    setCount('sidebar-tags-count', tags.length);
    setCount('sidebar-stashes-count', stashes.length);
  }

  function setCount(id, n) {
    const node = $(id);
    if (node) node.textContent = String(n);
  }

  function fillList(containerId, items, build, wire) {
    const container = $(containerId);
    if (!container) return;
    container.replaceChildren();
    if (!items.length) {
      container.appendChild(el('div', 'sidebar-empty', t('common.none')));
      return;
    }
    for (const item of items) {
      const node = build(item);
      wire(item, node);
      container.appendChild(node);
    }
  }

  function wireRefItem(item, ref, kind) {
    item.title = ref.fullName + (ref.upstream ? '  ⇄ ' + ref.upstream : '');
    item.addEventListener('click', () => {
      state.filter = kind === 'tag' || kind === 'remote' || kind === 'local' ? ref.name : '__ALL__';
      loadGraph(false);
    });
    item.addEventListener('dblclick', (event) => {
      event.preventDefault();
      checkoutRef({ kind: kind, name: ref.name, isHead: ref.isHead });
    });
    item.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      event.stopPropagation();
      openRefMenu(event.clientX, event.clientY, { kind: kind, name: ref.name, isHead: ref.isHead });
    });
  }

  /* ------------------------------------------------------------------- filters */

  function renderBranchOptions(data) {
    const select = $('branch-select');
    if (!select) return;
    const refs = Array.isArray(data.branches) ? data.branches : [];
    const locals = refs.filter((r) => r.kind === 'local').sort((a, b) => a.name.localeCompare(b.name));
    const remotes = refs.filter((r) => r.kind === 'remote').sort((a, b) => a.name.localeCompare(b.name));

    select.replaceChildren();
    const all = el('option', null, t('ui.allBranches'));
    all.value = '__ALL__';
    select.appendChild(all);
    if (locals.length) {
      const group = el('optgroup');
      group.label = t('filter.local');
      for (const ref of locals) {
        const option = el('option', null, ref.name);
        option.value = ref.name;
        group.appendChild(option);
      }
      select.appendChild(group);
    }
    if (remotes.length) {
      const group = el('optgroup');
      group.label = t('filter.remote');
      for (const ref of remotes) {
        const option = el('option', null, ref.name);
        option.value = ref.name;
        group.appendChild(option);
      }
      select.appendChild(group);
    }
    const hasFilter = Array.from(select.options).some((o) => o.value === state.filter);
    if (!hasFilter) state.filter = '__ALL__';
    select.value = state.filter;
  }

  /* --------------------------------------------------------------------- graph */

  function filteredCommits() {
    const data = state.data;
    if (!data || !Array.isArray(data.commits)) return [];
    const q = state.search.trim().toLowerCase();
    if (!q) return data.commits;
    return data.commits.filter((c) => {
      const refs = Array.isArray(c.refs) ? c.refs.map((r) => r.name).join(' ') : '';
      return (c.subject + ' ' + c.author + ' ' + c.hash + ' ' + refs).toLowerCase().includes(q);
    });
  }

  function graphRows() {
    const commits = filteredCommits();
    const rows = [];
    const data = state.data;
    if (data && !state.search.trim() && data.uncommittedCount > 0 && data.headHash) {
      rows.push({
        hash: WORKING_HASH,
        parents: [data.headHash],
        refs: [],
        subject: t('wip.subject', { count: data.uncommittedCount }),
        author: '',
        email: '',
        timestamp: 0,
        shortHash: 'WIP',
        uncommitted: true,
      });
    }
    for (const commit of commits) rows.push(Object.assign({}, commit, { uncommitted: false }));
    return rows;
  }

  function renderGraph() {
    const list = $('commit-list');
    const svg = $('graph-svg');
    if (!list || !svg) return;
    if (!layoutApi) {
      showBanner(t('err.renderer'), true);
      return;
    }

    const rows = graphRows();
    const layout = layoutApi.computeGraphLayout(
      rows.map((r) => ({ hash: r.hash, parents: r.parents, refs: r.refs })),
      { headHash: state.data ? state.data.headHash : null, rowHeight: ROW_HEIGHT }
    );
    state.layout = layout;
    layoutApi.renderGraphSvg(svg, layout);
    svg.setAttribute('height', String(Math.max(ROW_HEIGHT, rows.length * ROW_HEIGHT)));

    const graphWidth = Math.max(MIN_GRAPH_W, Math.ceil(layout.width));
    document.documentElement.style.setProperty('--gg-graph-w', graphWidth + 'px');

    const frag = document.createDocumentFragment();
    rows.forEach((row, index) => frag.appendChild(buildRow(row, index)));
    list.replaceChildren(frag);

    if (!rows.length) {
      list.appendChild(el('div', 'wc-empty', t('graph.empty')));
    }
  }

  function parseRemoteRefName(remoteRefName) {
    const remotes = state.data && Array.isArray(state.data.remotes) ? state.data.remotes : [];
    for (const remote of remotes) {
      if (remoteRefName.startsWith(remote + '/')) {
        return { remote: remote, branch: remoteRefName.slice(remote.length + 1) };
      }
    }
    const slash = remoteRefName.indexOf('/');
    if (slash > 0) {
      return { remote: remoteRefName.slice(0, slash), branch: remoteRefName.slice(slash + 1) };
    }
    return { remote: '', branch: remoteRefName };
  }

  function groupCommitRefs(refs) {
    const locals = [];
    const remotes = [];
    const tags = [];
    for (const ref of refs) {
      if (ref.kind === 'local') locals.push(ref);
      else if (ref.kind === 'remote') remotes.push(ref);
      else tags.push(ref);
    }
    locals.sort((a, b) => {
      if (a.isHead !== b.isHead) return a.isHead ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    const localByName = new Map();
    const combinedByLocal = new Map();
    for (const local of locals) {
      localByName.set(local.name, local);
      combinedByLocal.set(local.name, []);
    }

    const standaloneRemotes = [];
    for (const remoteRef of remotes) {
      const parsed = parseRemoteRefName(remoteRef.name);
      const matchedLocal =
        localByName.get(parsed.branch) ||
        locals.find((l) => l.upstream === remoteRef.name) ||
        null;
      if (matchedLocal && parsed.remote) {
        combinedByLocal.get(matchedLocal.name).push({
          remote: parsed.remote,
          ref: remoteRef,
        });
      } else {
        standaloneRemotes.push(remoteRef);
      }
    }

    const grouped = [];
    for (const local of locals) {
      grouped.push({ ref: local, combinedRemotes: combinedByLocal.get(local.name) || [] });
    }
    for (const remoteRef of standaloneRemotes) {
      grouped.push({ ref: remoteRef, combinedRemotes: [] });
    }
    for (const tag of tags) {
      grouped.push({ ref: tag, combinedRemotes: [] });
    }
    return grouped;
  }

  function buildRow(row, index) {
    const node = el('div', 'commit-row');
    node.dataset.hash = row.hash;
    node.setAttribute('role', 'option');
    node.tabIndex = -1;
    if (row.uncommitted) node.classList.add('is-uncommitted');
    if (row.hash === state.selected) node.classList.add('selected');
    if (row.hash === state.compareFrom) node.classList.add('compare-selected');
    if (state.data && row.hash === state.data.headHash) node.classList.add('is-head');
    node.setAttribute('aria-selected', row.hash === state.selected ? 'true' : 'false');

    node.appendChild(el('div', 'cell-graph'));

    const desc = el('div', 'cell-desc');
    const badges = el('span', 'ref-badges');
    const refs = Array.isArray(row.refs) ? row.refs : [];
    const groupedRefs = groupCommitRefs(refs);
    for (const entry of groupedRefs) {
      badges.appendChild(buildBadge(entry.ref, entry.combinedRemotes));
    }
    if (groupedRefs.length) desc.appendChild(badges);
    const subject = el('span', 'commit-subject', row.subject || t('common.noMessage'));
    subject.title = row.subject || '';
    desc.appendChild(subject);
    node.appendChild(desc);

    const dateCell = el('div', 'cell-date', row.uncommitted ? '' : formatDate(row.timestamp));
    if (!row.uncommitted) dateCell.title = fullDate(row.timestamp);
    node.appendChild(dateCell);

    const authorCell = el('div', 'cell-author', row.uncommitted ? '' : row.author || '');
    if (!row.uncommitted) authorCell.title = row.email || row.author || '';
    node.appendChild(authorCell);

    const hashCell = el('div', 'cell-hash', row.uncommitted ? 'WIP' : (row.shortHash || row.hash.slice(0, 7)));
    hashCell.title = row.hash;
    node.appendChild(hashCell);

    node.dataset.index = String(index);
    return node;
  }

  function buildBadge(ref, combinedRemotes) {
    const badge = el('span', 'ref-badge');
    badge.dataset.refKind = ref.kind;
    badge.dataset.refName = ref.name;
    badge.dataset.refFull = ref.fullName || ref.name;
    badge.dataset.isHead = ref.isHead ? '1' : '0';
    if (ref.kind === 'local') {
      badge.style.setProperty('--badge-color', branchColor(ref.name));
      if (ref.isHead) badge.classList.add('ref-head');
    } else if (ref.kind === 'remote') {
      badge.classList.add('ref-remote');
      badge.style.setProperty('--badge-color', branchColor(shortName(ref.name)));
    } else {
      badge.classList.add('ref-tag');
    }
    badge.appendChild(el('span', 'ref-name', ref.name));
    const trackLabel = formatTrack(ref.track);
    if (trackLabel) badge.appendChild(el('span', 'ref-track', trackLabel));

    const extras = Array.isArray(combinedRemotes) ? combinedRemotes : [];
    if (extras.length) {
      badge.classList.add('has-remotes');
      for (const item of extras) {
        const remoteChip = el('span', 'ref-head-remote', item.remote);
        remoteChip.dataset.refKind = 'remote';
        remoteChip.dataset.refName = item.ref.name;
        remoteChip.dataset.refFull = item.ref.fullName || item.ref.name;
        remoteChip.title = item.ref.fullName || item.ref.name;
        badge.appendChild(remoteChip);
      }
    }

    const remoteNames = extras.map((e) => e.ref.name);
    const titleParts = [ref.fullName || ref.name];
    if (remoteNames.length) titleParts.push(t('badge.remotes', { names: remoteNames.join(', ') }));
    else if (ref.upstream) titleParts.push('⇄ ' + ref.upstream);
    badge.title = titleParts.join(' · ');
    return badge;
  }

  /* ------------------------------------------------------------------- details */

  function closeDetails() {
    state.selected = null;
    state.compareMode = null;
    const pane = $('detail-pane');
    if (pane) pane.classList.add('hidden');
    const rows = document.querySelectorAll('.commit-row.selected');
    rows.forEach((r) => r.classList.remove('selected'));
  }

  function loadDetails(hash, silent) {
    if (hash && detailsCache.has(hash)) {
      const cached = detailsCache.get(hash);
      detailsCache.delete(hash);
      detailsCache.set(hash, cached);
      applyDetails(cached);
      return;
    }
    state.detailsSeq = send({ op: 'details', hash: hash });
    if (!silent) {
      const pane = $('detail-pane');
      if (pane) pane.classList.remove('hidden');
    }
  }

  function requestCompare(fromHash, toHash) {
    state.detailsSeq = send({ op: 'compare', fromHash: fromHash, toHash: toHash });
    const pane = $('detail-pane');
    if (pane) pane.classList.remove('hidden');
  }

  function applyDetails(data) {
    state.compareMode = null;
    const pane = $('detail-pane');
    if (!pane || !data) return;
    if (data.hash) {
      if (detailsCache.size >= MAX_DETAILS_CACHE) {
        const oldest = detailsCache.keys().next().value;
        if (oldest) detailsCache.delete(oldest);
      }
      detailsCache.set(data.hash, data);
    }
    pane.classList.remove('hidden');

    const commit = commitByHash(data.hash);
    const hashNode = $('detail-hash');
    if (hashNode) hashNode.textContent = data.hash ? data.hash.slice(0, 10) : '';
    const metaNode = $('detail-meta');
    if (metaNode) {
      metaNode.textContent = commit ? commit.author + ' · ' + fullDate(commit.timestamp) : '';
    }
    const message = $('detail-message');
    if (message) message.textContent = data.body || t('common.noMessage');

    renderParents(commit);
    renderFiles(data.files || [], null);
  }

  function applyCompare(data) {
    if (!data) return;
    state.compareMode = { fromHash: data.fromHash, toHash: data.toHash };
    const pane = $('detail-pane');
    if (pane) pane.classList.remove('hidden');

    const hashNode = $('detail-hash');
    if (hashNode) hashNode.textContent = data.fromHash.slice(0, 7) + ' → ' + data.toHash.slice(0, 7);
    const metaNode = $('detail-meta');
    if (metaNode) metaNode.textContent = t('compare.title');
    const message = $('detail-message');
    if (message) {
      const from = commitByHash(data.fromHash);
      const to = commitByHash(data.toHash);
      message.textContent = (from ? from.subject : data.fromHash) + '\n→ ' + (to ? to.subject : data.toHash);
    }
    const parents = $('detail-parents');
    if (parents) parents.replaceChildren();
    renderFiles(data.files || [], state.compareMode);
  }

  function renderParents(commit) {
    const container = $('detail-parents');
    if (!container) return;
    container.replaceChildren();
    if (!commit || !Array.isArray(commit.parents) || !commit.parents.length) return;
    container.appendChild(el('span', null, commit.parents.length > 1 ? t('detail.parentsMerge') : t('detail.parents')));
    for (const parent of commit.parents) {
      const chip = el('button', 'parent-chip', parent.slice(0, 7));
      chip.type = 'button';
      chip.title = parent;
      chip.addEventListener('click', () => {
        if (commitByHash(parent)) selectCommit(parent);
        else toast(t('err.parentOutsideGraph'), 'error');
      });
      container.appendChild(chip);
    }
  }

  function renderFiles(files, compare) {
    const container = $('detail-files');
    const count = $('detail-files-count');
    const title = $('detail-files-title');
    if (title) title.textContent = compare ? t('compare.files') : t('ui.changedFiles');
    if (count) count.textContent = String(files.length);
    if (!container) return;
    container.replaceChildren();
    if (!files.length) {
      container.appendChild(el('div', 'wc-empty', compare ? t('compare.noDiff') : t('detail.noFiles')));
      return;
    }
    for (const file of files) {
      const row = el('div', 'detail-file-row');
      row.appendChild(el('span', 'file-status file-status-' + file.status, file.status));
      const path = el('span', 'file-path', file.path);
      path.title = file.oldPath ? file.oldPath + ' → ' + file.path : file.path;
      row.appendChild(path);
      if (file.additions !== null && file.additions !== undefined) {
        const stat = el('span', 'file-stat');
        stat.appendChild(el('span', 'stat-add', '+' + file.additions));
        stat.appendChild(el('span', 'stat-del', '-' + (file.deletions || 0)));
        row.appendChild(stat);
      }
      row.tabIndex = -1;
      const openDiff = () => {
        if (compare) {
          send({
            op: 'open-compare-diff',
            fromHash: compare.fromHash,
            toHash: compare.toHash,
            path: file.path,
            oldPath: file.oldPath,
            status: file.status,
          });
        } else if (state.selected) {
          send({
            op: 'open-commit-diff',
            hash: state.selected,
            path: file.path,
            oldPath: file.oldPath,
            status: file.status,
          });
        }
      };
      const selectRow = () => {
        for (const other of container.querySelectorAll('.detail-file-row.selected')) {
          other.classList.remove('selected');
        }
        row.classList.add('selected');
        row.focus();
      };
      row.addEventListener('click', selectRow);
      row.addEventListener('dblclick', (event) => {
        event.preventDefault();
        selectRow();
        openDiff();
      });
      row.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          openDiff();
        }
      });
      row.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        event.stopPropagation();
        selectRow();
        const items = [
          { label: t('menu.viewDiff'), action: openDiff },
        ];
        if (!compare && state.selected) {
          items.push({
            label: t('menu.resetFileToRevision'),
            danger: true,
            action: () => confirmResetFile(file),
          });
        }
        items.push({ label: t('menu.copyPath'), action: () => copyText(file.path) });
        showContextMenu(event.clientX, event.clientY, file.path, items);
      });
      container.appendChild(row);
    }
  }

  function confirmResetFile(file) {
    if (!state.selected) return;
    const hash = state.selected;
    openModal({
      title: t('modal.resetFile.title'),
      confirmText: t('action.revert'),
      danger: true,
      body: [
        warnText(
          t('modal.resetFile.body', { path: file.path, hash: hash.slice(0, 7) })
        ),
      ],
      onSubmit: () => gitAction('reset-file', { hash: hash, path: file.path }),
    });
  }

  function selectCommit(hash) {
    if (hash === WORKING_HASH) {
      switchView('working');
      return;
    }
    state.selected = hash;
    const rows = document.querySelectorAll('.commit-row');
    rows.forEach((row) => {
      const on = row.dataset.hash === hash;
      row.classList.toggle('selected', on);
      row.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    loadDetails(hash, false);
  }

  /* -------------------------------------------------------------- working copy */

  function renderWorkingCopy(data) {
    const wc = data.workingCopy || { staged: [], unstaged: [], conflicted: [], totalCount: 0 };

    setCount('wc-staged-count', wc.staged.length);
    setCount('wc-unstaged-count', wc.unstaged.length);
    setCount('wc-conflicted-count', wc.conflicted.length);

    const conflictedSection = $('wc-conflicted-section');
    if (conflictedSection) conflictedSection.classList.toggle('hidden', !wc.conflicted.length);

    fillWorkingList('wc-conflicted-list', wc.conflicted, { staged: false, conflicted: true });
    fillWorkingList('wc-staged-list', wc.staged, { staged: true });
    fillWorkingList('wc-unstaged-list', wc.unstaged, { staged: false });

    const amend = $('chk-amend');
    const messageInput = $('commit-message-input');
    if (amend && amend.checked && messageInput && !messageInput.value.trim() && wc.lastCommitMessage) {
      messageInput.value = wc.lastCommitMessage;
    }
  }

  function fillWorkingList(containerId, files, opts) {
    const container = $(containerId);
    if (!container) return;
    container.replaceChildren();
    if (!files.length) {
      container.appendChild(el('div', 'wc-empty', opts.conflicted ? t('wc.noConflicts') : t('wc.noChanges')));
      return;
    }
    for (const file of files) container.appendChild(buildWorkingRow(file, opts));
  }

  function buildWorkingRow(file, opts) {
    const row = el('div', 'wc-file-row');
    row.appendChild(el('span', 'file-status file-status-' + file.status, file.status));
    const path = el('span', 'file-path', file.path);
    path.title = file.oldPath ? file.oldPath + ' → ' + file.path : file.path;
    row.appendChild(path);

    const actions = el('div', 'wc-file-actions');
    if (opts.conflicted) {
      const resolved = el('button', 'btn btn-sm btn-primary', t('wc.resolved'));
      resolved.type = 'button';
      resolved.title = t('wc.resolvedTitle');
      resolved.addEventListener('click', () => gitAction('stage', { path: file.path }));
      actions.appendChild(resolved);
    } else if (opts.staged) {
      const unstage = el('button', 'btn btn-sm', t('action.unstage'));
      unstage.type = 'button';
      unstage.title = t('wc.unstageTitle');
      unstage.addEventListener('click', () => gitAction('unstage', { path: file.path }));
      actions.appendChild(unstage);
    } else {
      const stage = el('button', 'btn btn-sm btn-primary', t('action.stage'));
      stage.type = 'button';
      stage.title = t('wc.stageTitle');
      stage.addEventListener('click', () => gitAction('stage', { path: file.path }));
      actions.appendChild(stage);

      const discard = el('button', 'btn btn-sm btn-danger', t('action.discard'));
      discard.type = 'button';
      discard.title = file.untracked ? t('wc.discardTitleUntracked') : t('wc.discardTitle');
      discard.addEventListener('click', () => confirmDiscard(file));
      actions.appendChild(discard);
    }
    row.appendChild(actions);

    row.addEventListener('click', (event) => {
      if (event.target.closest('button')) return;
      send({
        op: 'open-working-diff',
        path: file.path,
        oldPath: file.oldPath,
        staged: Boolean(opts.staged),
        status: file.status,
      });
    });
    row.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      openWorkingFileMenu(event.clientX, event.clientY, file, opts);
    });
    return row;
  }

  /* ------------------------------------------------------------------ view mode */

  function switchView(view) {
    state.view = view;
    const history = $('history-view');
    const working = $('working-view');
    if (history) history.classList.toggle('hidden', view !== 'history');
    if (working) working.classList.toggle('hidden', view !== 'working');
    const navWorking = $('nav-working-copy');
    const navHistory = $('nav-history');
    if (navWorking) navWorking.classList.toggle('active', view === 'working');
    if (navHistory) navHistory.classList.toggle('active', view === 'history');
    const commitBtn = $('btn-commit-view');
    if (commitBtn) commitBtn.classList.toggle('active-tab', view === 'working');
    if (view === 'working') {
      const input = $('commit-message-input');
      if (input) input.focus();
    }
  }

  /* -------------------------------------------------------------- context menus */

  function closeContextMenu() {
    const menu = $('context-menu');
    if (!menu) return;
    menu.classList.add('hidden');
    menu.replaceChildren();
  }

  function showContextMenu(x, y, headerText, items) {
    const menu = $('context-menu');
    if (!menu) return;
    menu.replaceChildren();
    if (headerText) menu.appendChild(el('div', 'ctx-header', headerText));
    for (const item of items) {
      if (item.sep) {
        menu.appendChild(el('div', 'ctx-sep'));
        continue;
      }
      const button = el('button', 'ctx-item' + (item.danger ? ' danger' : ''), item.label);
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      button.addEventListener('click', () => {
        closeContextMenu();
        item.action();
      });
      menu.appendChild(button);
    }
    menu.classList.remove('hidden');
    const rect = menu.getBoundingClientRect();
    const left = Math.max(4, Math.min(x, window.innerWidth - rect.width - 8));
    const top = Math.max(4, Math.min(y, window.innerHeight - rect.height - 8));
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
  }

  function openRefMenu(x, y, ref) {
    const items = [];
    if (ref.kind === 'local') {
      items.push({ label: t('menu.checkout', { name: ref.name }), action: () => checkoutRef(ref) });
      items.push({ label: t('menu.mergeIntoCurrent', { name: ref.name }), action: () => confirmMerge(ref.name) });
      items.push({ label: t('menu.rebaseOnto', { name: ref.name }), action: () => confirmRebase(ref.name) });
      if (ref.isHead) {
        items.push({ sep: true });
        items.push({ label: t('menu.pullCurrent'), action: () => doPull() });
        items.push({ label: t('menu.pushCurrent'), action: () => doPush() });
      }
      items.push({ sep: true });
      items.push({ label: t('menu.renameBranch'), action: () => openRenameBranchModal(ref.name) });
      if (!ref.isHead) {
        items.push({ label: t('menu.deleteBranch', { name: ref.name }), danger: true, action: () => confirmDeleteBranch(ref.name) });
      }
      items.push({ sep: true });
      items.push({ label: t('menu.copyBranchName'), action: () => copyText(ref.name) });
    } else if (ref.kind === 'remote') {
      const slash = ref.name.indexOf('/');
      const remote = slash > 0 ? ref.name.slice(0, slash) : 'origin';
      const branch = slash > 0 ? ref.name.slice(slash + 1) : ref.name;
      items.push({ label: t('menu.checkoutTracking', { name: ref.name }), action: () => checkoutRef(ref) });
      items.push({
        label: t('menu.fetchFastForward', { name: ref.name }),
        action: () => gitAction('fetch-branch', { remote: remote, branch: branch, localName: branch }),
      });
      items.push({ label: t('menu.mergeIntoCurrent', { name: ref.name }), action: () => confirmMerge(ref.name) });
      items.push({ label: t('menu.pullIntoCurrent', { name: ref.name }), action: () => doPull() });
      items.push({ label: t('menu.rebaseOnto', { name: ref.name }), action: () => confirmRebase(ref.name) });
      items.push({ sep: true });
      items.push({ label: t('menu.deleteRemoteBranch'), danger: true, action: () => confirmDeleteRemoteBranch(ref.name) });
      items.push({ label: t('menu.copyBranchName'), action: () => copyText(ref.name) });
    } else {
      items.push({ label: t('menu.checkoutDetached', { name: ref.name }), action: () => checkoutRef(ref) });
      items.push({ label: t('menu.mergeIntoCurrent', { name: ref.name }), action: () => confirmMerge(ref.name) });
      items.push({ label: t('menu.rebaseOnto', { name: ref.name }), action: () => confirmRebase(ref.name) });
      items.push({ sep: true });
      items.push({ label: t('menu.pushTag'), action: () => gitAction('push-tag', { name: ref.name, remote: 'origin' }) });
      items.push({ label: t('menu.deleteTag'), danger: true, action: () => confirmDeleteTag(ref.name) });
      items.push({ label: t('menu.copyTagName'), action: () => copyText(ref.name) });
    }
    showContextMenu(x, y, ref.kind === 'tag' ? 'tag: ' + ref.name : ref.name, items);
  }

  function openCommitMenu(x, y, hash) {
    const commit = commitByHash(hash);
    const header = commit ? commit.shortHash + ' · ' + (commit.subject || '').slice(0, 48) : hash;
    const items = [
      { label: t('menu.checkoutCommit'), action: () => gitAction('checkout', { target: hash, kind: 'commit' }) },
      { label: t('menu.newBranchHere'), action: () => openCreateBranchModal(hash) },
      { label: t('menu.newTagHere'), action: () => openCreateTagModal(hash) },
      { sep: true },
      { label: t('menu.mergeCommit'), action: () => confirmMerge(hash) },
      { label: t('menu.rebaseOntoCommit'), action: () => confirmRebase(hash) },
      { label: 'Cherry-pick', action: () => gitAction('cherry-pick', { hash: hash }) },
      { label: 'Revert', action: () => gitAction('revert', { hash: hash }) },
      { label: 'Reset…', action: () => openResetModal(hash) },
      { sep: true },
      { label: t('menu.compareWith'), action: () => startCompare(hash) },
      { label: t('menu.copyCommitHash'), action: () => copyText(hash) },
    ];
    if (commit) items.push({ label: t('menu.copyCommitMessage'), action: () => copyText(commit.subject || '') });
    showContextMenu(x, y, header, items);
  }

  function openWorkingFileMenu(x, y, file, opts) {
    const items = [];
    if (opts.conflicted) {
      items.push({ label: t('menu.markResolved'), action: () => gitAction('stage', { path: file.path }) });
    } else if (opts.staged) {
      items.push({ label: t('action.unstage'), action: () => gitAction('unstage', { path: file.path }) });
    } else {
      items.push({ label: t('action.stage'), action: () => gitAction('stage', { path: file.path }) });
      items.push({
        label: file.untracked ? t('modal.discard.titleUntracked') : t('modal.discard.title'),
        danger: true,
        action: () => confirmDiscard(file),
      });
    }
    items.push({ sep: true });
    items.push({
      label: t('menu.viewDiff'),
      action: () =>
        send({
          op: 'open-working-diff',
          path: file.path,
          oldPath: file.oldPath,
          staged: Boolean(opts.staged),
          status: file.status,
        }),
    });
    items.push({ label: t('menu.copyPath'), action: () => copyText(file.path) });
    showContextMenu(x, y, file.path, items);
  }

  function openStashMenuAt(item, stash, x, y) {
    const rect = item.getBoundingClientRect();
    const px = x !== undefined ? x : rect.left + 24;
    const py = y !== undefined ? y : rect.bottom;
    showContextMenu(px, py, stash.selector + ' · ' + stash.message, [
      { label: t('menu.stashApply'), action: () => gitAction('stash-apply', { selector: stash.selector }) },
      { label: t('menu.stashPop'), action: () => gitAction('stash-pop', { selector: stash.selector }) },
      { label: t('menu.stashBranch'), action: () => openStashBranchModal(stash) },
      { label: t('menu.stashDrop'), danger: true, action: () => confirmStashDrop(stash) },
      { sep: true },
      { label: t('menu.copyStashName'), action: () => copyText(stash.selector) },
      { label: t('menu.copyStashHash'), action: () => copyText(stash.hash) },
    ]);
  }

  function openStashBranchModal(stash) {
    openModal({
      title: t('modal.stashBranch.title'),
      confirmText: t('action.create'),
      body: [
        field(t('modal.newBranch.name'), textInput('name', '', 'recover/' + stash.selector.replace(/[^0-9]/g, ''))),
        warnText(t('modal.stashBranch.body', { selector: stash.selector })),
      ],
      onSubmit: (values) => {
        if (!values.name.trim()) {
          toast(t('toast.needBranchName'), 'error');
          return false;
        }
        gitAction('stash-branch', { selector: stash.selector, name: values.name.trim() });
      },
    });
  }

  function confirmStashDrop(stash) {
    openModal({
      title: t('modal.stashDrop.title'),
      confirmText: t('action.delete'),
      danger: true,
      body: [warnText(t('modal.stashDrop.body', { selector: stash.selector }))],
      onSubmit: () => gitAction('stash-drop', { selector: stash.selector }),
    });
  }

  function openUncommittedMenu(x, y) {
    const wc = state.data && state.data.workingCopy;
    const count = wc ? wc.totalCount : 0;
    showContextMenu(x, y, t('wip.subject', { count: count }), [
      { label: t('wip.open'), action: () => switchView('working') },
      { label: t('wip.stageAll'), action: () => gitAction('stage', { all: true }) },
      { label: t('wip.unstageAll'), action: () => gitAction('unstage', { all: true }) },
      { sep: true },
      { label: t('wip.stash'), action: openStashSaveModal },
      { label: t('wip.reset'), danger: true, action: openResetUncommittedModal },
      { label: t('wip.clean'), danger: true, action: openCleanUntrackedModal },
    ]);
  }

  function openResetUncommittedModal() {
    openModal({
      title: t('modal.resetChanges.title'),
      confirmText: t('action.reset'),
      danger: true,
      body: [
        field(t('modal.resetCommit.mode'), selectInput('mode', [
          { value: 'mixed', label: t('modal.resetMode.mixed') },
          { value: 'hard', label: t('modal.resetMode.hard') },
        ], 'mixed')),
        warnText(t('modal.resetChanges.body')),
      ],
      onSubmit: (values) => gitAction('reset-uncommitted', { mode: values.mode }),
    });
  }

  function openCleanUntrackedModal() {
    openModal({
      title: t('modal.cleanUntracked.title'),
      confirmText: t('action.clean'),
      danger: true,
      body: [
        warnText(t('modal.cleanUntracked.body')),
        checkboxField('directories', t('modal.cleanUntracked.directories'), true),
      ],
      onSubmit: (values) => gitAction('clean-untracked', { directories: values.directories }),
    });
  }

  /* --------------------------------------------------------------------- modal */

  let modalSubmit = null;

  function closeModal() {
    const backdrop = $('modal-backdrop');
    if (backdrop) backdrop.classList.add('hidden');
    modalSubmit = null;
  }

  function openModal(opts) {
    const backdrop = $('modal-backdrop');
    const title = $('modal-title');
    const body = $('modal-body');
    const confirm = $('modal-confirm');
    if (!backdrop || !title || !body || !confirm) return;

    title.textContent = opts.title || '';
    body.replaceChildren();
    for (const node of opts.body || []) body.appendChild(node);
    confirm.textContent = opts.confirmText || t('common.confirm');
    confirm.className = 'btn ' + (opts.danger ? 'btn-danger' : 'btn-primary');
    modalSubmit = opts.onSubmit || null;
    backdrop.classList.remove('hidden');
    const first = body.querySelector('input, select, textarea');
    if (first) first.focus();
  }

  function collectModalValues() {
    const body = $('modal-body');
    const values = {};
    if (!body) return values;
    for (const node of body.querySelectorAll('[name]')) {
      if (node.type === 'checkbox') values[node.name] = node.checked;
      else values[node.name] = node.value;
    }
    return values;
  }

  function field(labelText, control) {
    const wrap = el('div', 'modal-field');
    const label = el('label', 'modal-label', labelText);
    label.htmlFor = control.id || '';
    wrap.appendChild(label);
    wrap.appendChild(control);
    return wrap;
  }

  function textInput(name, value, placeholder) {
    const input = el('input', 'modal-input');
    input.type = 'text';
    input.name = name;
    input.id = 'modal-input-' + name;
    input.value = value || '';
    if (placeholder) input.placeholder = placeholder;
    return input;
  }

  function selectInput(name, options, value) {
    const select = el('select', 'modal-input');
    select.name = name;
    select.id = 'modal-input-' + name;
    for (const option of options) {
      const node = el('option', null, option.label);
      node.value = option.value;
      select.appendChild(node);
    }
    select.value = value;
    return select;
  }

  function checkboxField(name, label, checked) {
    const wrap = el('label', 'modal-checkbox');
    const input = el('input');
    input.type = 'checkbox';
    input.name = name;
    input.checked = Boolean(checked);
    wrap.appendChild(input);
    wrap.appendChild(el('span', null, label));
    return wrap;
  }

  function warnText(text) {
    return el('p', 'modal-warn', text);
  }

  /* ------------------------------------------------------------------- actions */

  function gitAction(action, extra) {
    return send(Object.assign({ op: 'git-action', action: action }, extra || {}));
  }

  function copyText(text) {
    if (!text) return;
    gitAction('copy', { text: String(text) });
  }

  function handleActionResult(message) {
    if (message.ok) {
      toast(message.message || t('toast.done'), 'success');
      if (state.pendingPush && message.action === 'commit') {
        state.pendingPush = false;
        doPush();
        return;
      }
      if (message.action === 'commit') {
        const input = $('commit-message-input');
        if (input) input.value = '';
        const amend = $('chk-amend');
        if (amend) amend.checked = false;
      }
      loadGraph(false);
    } else {
      state.pendingPush = false;
      toast(message.message || t('toast.failed'), 'error');
      loadGraph(false);
    }
  }

  function checkoutRef(ref) {
    if (ref.kind === 'local') {
      if (ref.isHead) {
        toast(t('toast.alreadyOnBranch', { name: ref.name }), 'success');
        return;
      }
      gitAction('checkout', { target: ref.name, kind: 'local' });
    } else if (ref.kind === 'remote') {
      gitAction('checkout', { target: ref.name, kind: 'remote', localName: shortName(ref.name) });
    } else {
      gitAction('checkout', { target: ref.name, kind: 'tag' });
    }
  }

  function doFetch() {
    gitAction('fetch');
  }

  function doPull() {
    gitAction('pull');
  }

  function doPush() {
    const data = state.data;
    const branch = data && data.headBranch;
    if (!branch) {
      gitAction('push');
      return;
    }
    const hasUpstream = (data.branches || []).some((r) => r.kind === 'local' && r.name === branch && r.upstream);
    gitAction('push', { setUpstream: !hasUpstream, remote: 'origin', branch: branch });
  }

  function confirmMerge(target) {
    const body = [
      field(t('modal.merge.source'), textInput('target', target)),
      checkboxField('noFf', t('modal.merge.noFf'), false),
      checkboxField('squash', t('modal.merge.squash'), false),
    ];
    openModal({
      title: t('modal.merge.title'),
      confirmText: t('action.merge'),
      body: body,
      onSubmit: (values) => {
        gitAction('merge', {
          target: values.target.trim(),
          noFf: values.noFf,
          squash: values.squash,
        });
      },
    });
  }

  function confirmRebase(target) {
    openModal({
      title: t('modal.rebase.title'),
      confirmText: t('action.rebase'),
      body: [warnText(t('modal.rebase.body', { target: target }))],
      onSubmit: () => gitAction('rebase', { target: target }),
    });
  }

  function openCreateBranchModal(startPoint) {
    const start = startPoint || 'HEAD';
    openModal({
      title: t('modal.newBranch.title'),
      confirmText: t('action.create'),
      body: [
        field(t('modal.newBranch.name'), textInput('name', '', 'feature/my-branch')),
        field(t('modal.newBranch.start'), textInput('startPoint', start)),
        checkboxField('checkout', t('modal.newBranch.checkout'), true),
      ],
      onSubmit: (values) => {
        if (!values.name.trim()) {
          toast(t('toast.needBranchName'), 'error');
          return false;
        }
        gitAction('create-branch', {
          name: values.name.trim(),
          startPoint: values.startPoint.trim() || 'HEAD',
          checkout: values.checkout,
        });
      },
    });
  }

  function openRenameBranchModal(oldName) {
    openModal({
      title: t('modal.renameBranch.title'),
      confirmText: t('action.rename'),
      body: [field(t('modal.renameBranch.name'), textInput('newName', oldName))],
      onSubmit: (values) => {
        if (!values.newName.trim()) {
          toast(t('toast.needNewName'), 'error');
          return false;
        }
        gitAction('rename-branch', { oldName: oldName, newName: values.newName.trim() });
      },
    });
  }

  function confirmDeleteBranch(name) {
    openModal({
      title: t('modal.deleteBranch.title'),
      confirmText: t('action.delete'),
      danger: true,
      body: [
        warnText(t('modal.deleteBranch.body', { name: name })),
        checkboxField('force', t('modal.deleteBranch.force'), false),
      ],
      onSubmit: (values) => gitAction('delete-branch', { name: name, force: values.force }),
    });
  }

  function confirmDeleteRemoteBranch(fullName) {
    const slash = fullName.indexOf('/');
    const remote = slash > 0 ? fullName.slice(0, slash) : 'origin';
    const branch = slash > 0 ? fullName.slice(slash + 1) : fullName;
    openModal({
      title: t('modal.deleteRemoteBranch.title'),
      confirmText: t('action.delete'),
      danger: true,
      body: [warnText(t('modal.deleteRemoteBranch.body', { name: fullName }))],
      onSubmit: () => gitAction('delete-remote-branch', { remote: remote, branch: branch }),
    });
  }

  function openCreateTagModal(hash) {
    openModal({
      title: t('modal.newTag.title'),
      confirmText: t('action.create'),
      body: [
        field(t('modal.newTag.name'), textInput('name', '', 'v1.0.0')),
        field(t('modal.newTag.hash'), textInput('hash', hash || 'HEAD')),
        field(t('modal.newTag.message'), textInput('message', '')),
      ],
      onSubmit: (values) => {
        if (!values.name.trim()) {
          toast(t('toast.needTagName'), 'error');
          return false;
        }
        gitAction('create-tag', {
          name: values.name.trim(),
          hash: values.hash.trim() || 'HEAD',
          message: values.message.trim(),
        });
      },
    });
  }

  function confirmDeleteTag(name) {
    openModal({
      title: t('modal.deleteTag.title'),
      confirmText: t('action.delete'),
      danger: true,
      body: [
        warnText(t('modal.deleteTag.body', { name: name })),
        checkboxField('deleteRemote', t('modal.deleteTag.remote'), false),
      ],
      onSubmit: (values) => gitAction('delete-tag', { name: name, deleteRemote: values.deleteRemote }),
    });
  }

  function openResetModal(hash) {
    openModal({
      title: 'Reset',
      confirmText: 'Reset',
      danger: true,
      body: [
        field(t('modal.resetCommit.mode'), selectInput('mode', [
          { value: 'soft', label: t('modal.resetCommit.soft') },
          { value: 'mixed', label: t('modal.resetCommit.mixed') },
          { value: 'hard', label: t('modal.resetMode.hard') },
        ], 'mixed')),
        warnText(t('modal.resetCommit.hardWarn')),
      ],
      onSubmit: (values) => gitAction('reset', { hash: hash, mode: values.mode }),
    });
  }

  function confirmDiscard(file) {
    openModal({
      title: file.untracked ? t('modal.discard.titleUntracked') : t('modal.discard.title'),
      confirmText: file.untracked ? t('action.delete') : t('action.revert'),
      danger: true,
      body: [
        warnText(
          file.untracked
            ? t('modal.discard.bodyUntracked', { path: file.path })
            : t('modal.discard.body', { path: file.path })
        ),
      ],
      onSubmit: () => gitAction('discard', { path: file.path, untracked: Boolean(file.untracked) }),
    });
  }

  function openStashSaveModal() {
    openModal({
      title: t('modal.stashSave.title'),
      confirmText: t('action.save'),
      body: [
        field(t('modal.stashSave.message'), textInput('message', '')),
        checkboxField('includeUntracked', t('modal.stashSave.untracked'), true),
      ],
      onSubmit: (values) =>
        gitAction('stash-save', {
          message: values.message.trim(),
          includeUntracked: values.includeUntracked,
        }),
    });
  }

  function doCommit() {
    const input = $('commit-message-input');
    if (!input) return;
    const message = input.value.trim();
    if (!message) {
      toast(t('toast.needMessage'), 'error');
      input.focus();
      return;
    }
    const amend = $('chk-amend') ? $('chk-amend').checked : false;
    const noVerify = $('chk-no-verify') ? $('chk-no-verify').checked : false;
    const pushAfter = $('chk-commit-push') ? $('chk-commit-push').checked : false;
    const wc = state.data && state.data.workingCopy;
    if (!amend && wc && (!wc.staged || wc.staged.length === 0)) {
      toast(t('toast.nothingStaged'), 'error');
      return;
    }
    state.pendingPush = pushAfter;
    gitAction('commit', { message: message, amend: amend, noVerify: noVerify });
  }

  /* ------------------------------------------------------------------- compare */

  function startCompare(hash) {
    if (state.compareFrom && state.compareFrom !== hash) {
      requestCompare(state.compareFrom, hash);
      return;
    }
    state.compareFrom = state.compareFrom === hash ? null : hash;
    if (state.compareFrom) toast(t('compare.pickSecond'), 'success');
    renderCompareBar();
    const rows = document.querySelectorAll('.commit-row');
    rows.forEach((row) => row.classList.toggle('compare-selected', row.dataset.hash === state.compareFrom));
  }

  function renderCompareBar() {
    const bar = $('compare-bar');
    const label = $('compare-label');
    if (!bar || !label) return;
    if (!state.compareFrom) {
      bar.classList.add('hidden');
      label.textContent = '';
      return;
    }
    const commit = commitByHash(state.compareFrom);
    const short = commit ? commit.shortHash : state.compareFrom.slice(0, 7);
    label.textContent = t('compare.base', { label: short + (commit ? ' · ' + (commit.subject || '').slice(0, 30) : '') });
    bar.classList.remove('hidden');
  }

  function clearCompare() {
    state.compareFrom = null;
    state.compareMode = null;
    renderCompareBar();
    const rows = document.querySelectorAll('.commit-row.compare-selected');
    rows.forEach((row) => row.classList.remove('compare-selected'));
  }

  /* -------------------------------------------------------------------- events */

  function wireEvents() {
    const list = $('commit-list');

    if (list) {
      list.addEventListener('click', (event) => {
        const badge = event.target.closest('.ref-badge');
        if (badge && !event.ctrlKey && !event.metaKey) {
          event.stopPropagation();
          return;
        }
        const row = event.target.closest('.commit-row');
        if (!row || !row.dataset.hash) return;
        if (event.ctrlKey || event.metaKey) {
          event.preventDefault();
          startCompare(row.dataset.hash);
          return;
        }
        selectCommit(row.dataset.hash);
      });

      list.addEventListener('dblclick', (event) => {
        const remoteChip = event.target.closest('.ref-head-remote');
        if (remoteChip && remoteChip.dataset.refName) {
          event.preventDefault();
          event.stopPropagation();
          checkoutRef({
            kind: 'remote',
            name: remoteChip.dataset.refName,
            isHead: false,
          });
          return;
        }
        const badge = event.target.closest('.ref-badge');
        if (badge && badge.dataset.refName) {
          event.preventDefault();
          event.stopPropagation();
          checkoutRef({
            kind: badge.dataset.refKind,
            name: badge.dataset.refName,
            isHead: badge.dataset.isHead === '1',
          });
          return;
        }
        const row = event.target.closest('.commit-row');
        if (!row || !row.dataset.hash) return;
        event.preventDefault();
        const hash = row.dataset.hash;
        if (hash === WORKING_HASH) {
          switchView('working');
          return;
        }
        if (state.data && state.data.headHash === hash) {
          toast(t('toast.alreadyAtHead'), 'success');
          return;
        }
        gitAction('checkout', { target: hash, kind: 'commit' });
      });

      list.addEventListener('contextmenu', (event) => {
        const remoteChip = event.target.closest('.ref-head-remote');
        if (remoteChip && remoteChip.dataset.refName) {
          event.preventDefault();
          openRefMenu(event.clientX, event.clientY, {
            kind: 'remote',
            name: remoteChip.dataset.refName,
            isHead: false,
          });
          return;
        }
        const badge = event.target.closest('.ref-badge');
        if (badge && badge.dataset.refName) {
          event.preventDefault();
          openRefMenu(event.clientX, event.clientY, {
            kind: badge.dataset.refKind,
            name: badge.dataset.refName,
            isHead: badge.dataset.isHead === '1',
          });
          return;
        }
        const row = event.target.closest('.commit-row');
        if (!row || !row.dataset.hash) return;
        event.preventDefault();
        if (row.dataset.hash === WORKING_HASH) {
          openUncommittedMenu(event.clientX, event.clientY);
          return;
        }
        openCommitMenu(event.clientX, event.clientY, row.dataset.hash);
      });

      list.addEventListener('keydown', (event) => {
        const row = event.target.closest('.commit-row');
        if (!row) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          selectCommit(row.dataset.hash);
        }
      });
    }

    const detailFiles = $('detail-files');
    if (detailFiles) {
      detailFiles.addEventListener('contextmenu', (event) => {
        const row = event.target.closest('.detail-file-row');
        if (!row) return;
        event.preventDefault();
      });
    }

    $('btn-refresh').addEventListener('click', () => loadGraph(true));
    $('btn-fetch').addEventListener('click', doFetch);
    $('btn-pull').addEventListener('click', doPull);
    $('btn-push').addEventListener('click', doPush);
    $('btn-new-branch').addEventListener('click', () => openCreateBranchModal('HEAD'));
    $('btn-merge-dialog').addEventListener('click', () => {
      const data = state.data;
      const candidates = (data && data.branches ? data.branches : []).filter((r) => r.kind === 'local' && !r.isHead);
      if (!candidates.length) {
        toast(t('toast.noBranchToMerge'), 'error');
        return;
      }
      openModal({
        title: t('modal.merge.title'),
        confirmText: t('action.merge'),
        body: [
          field(t('modal.merge.target'), selectInput('target', candidates.map((r) => ({ value: r.name, label: r.name })), candidates[0].name)),
          checkboxField('noFf', t('modal.merge.noFf'), false),
          checkboxField('squash', t('modal.merge.squash'), false),
        ],
        onSubmit: (values) =>
          gitAction('merge', { target: values.target, noFf: values.noFf, squash: values.squash }),
      });
    });
    $('btn-stash-save').addEventListener('click', openStashSaveModal);
    $('btn-new-tag').addEventListener('click', () => openCreateTagModal('HEAD'));
    $('btn-commit-view').addEventListener('click', () => switchView(state.view === 'working' ? 'history' : 'working'));
    $('nav-working-copy').addEventListener('click', () => switchView('working'));
    $('nav-history').addEventListener('click', () => switchView('history'));
    $('dirty-pill').addEventListener('click', () => switchView('working'));

    const abort = $('btn-abort-op');
    if (abort) {
      abort.addEventListener('click', () => {
        const op = state.data && state.data.workingCopy ? state.data.workingCopy.operation : null;
        if (!op) return;
        openModal({
          title: t('modal.abort.title'),
          confirmText: t('ui.abort'),
          danger: true,
          body: [warnText(t('modal.abort.body', { op: op }))],
          onSubmit: () => gitAction('abort-op', { operation: op }),
        });
      });
    }

    const toggle = $('btn-toggle-sidebar');
    if (toggle) {
      toggle.addEventListener('click', () => {
        const sidebar = $('sidebar');
        if (!sidebar) return;
        const collapsed = sidebar.classList.toggle('collapsed');
        toggle.setAttribute('aria-pressed', collapsed ? 'false' : 'true');
        savePrefs({ sidebarCollapsed: collapsed });
      });
    }

    document.querySelectorAll('.sidebar-section-toggle').forEach((button) => {
      button.addEventListener('click', () => {
        const section = button.closest('.sidebar-section');
        if (!section) return;
        const key = section.dataset.collapsible;
        const listNode = $('sidebar-' + key);
        if (!listNode) return;
        const collapsed = listNode.classList.toggle('hidden');
        button.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        const caret = button.querySelector('.caret');
        if (caret) caret.textContent = collapsed ? '▸' : '▾';
      });
    });

    $('btn-copy-hash').addEventListener('click', () => {
      if (state.compareMode) copyText(state.compareMode.fromHash + '..' + state.compareMode.toHash);
      else if (state.selected) copyText(state.selected);
    });
    $('btn-close-detail').addEventListener('click', closeDetails);
    $('btn-clear-compare').addEventListener('click', clearCompare);

    $('branch-select').addEventListener('change', (event) => {
      state.filter = event.target.value;
      loadGraph(false);
    });
    $('order-select').addEventListener('change', (event) => {
      state.order = event.target.value;
      savePrefs({ order: state.order });
      loadGraph(false);
    });
    $('limit-select').addEventListener('change', (event) => {
      state.limit = Number(event.target.value) || 250;
      savePrefs({ limit: state.limit });
      loadGraph(false);
    });
    $('search-input').addEventListener('input', (event) => {
      state.search = event.target.value;
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => renderGraph(), 120);
    });

    $('btn-stage-all').addEventListener('click', () => gitAction('stage', { all: true }));
    $('btn-unstage-all').addEventListener('click', () => gitAction('unstage', { all: true }));
    $('btn-do-commit').addEventListener('click', doCommit);
    $('btn-wc-stash').addEventListener('click', openStashSaveModal);

    const messageInput = $('commit-message-input');
    if (messageInput) {
      messageInput.addEventListener('keydown', (event) => {
        if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
          event.preventDefault();
          doCommit();
        }
      });
    }

    const amend = $('chk-amend');
    if (amend) {
      amend.addEventListener('change', () => {
        const wc = state.data && state.data.workingCopy;
        const input = $('commit-message-input');
        if (!input) return;
        if (amend.checked) {
          if (wc && wc.lastCommitMessage) input.value = wc.lastCommitMessage;
        } else {
          input.value = '';
        }
      });
    }

    $('modal-cancel').addEventListener('click', closeModal);
    $('modal-confirm').addEventListener('click', () => {
      if (!modalSubmit) {
        closeModal();
        return;
      }
      const values = collectModalValues();
      const result = modalSubmit(values);
      if (result !== false) closeModal();
    });
    $('modal-backdrop').addEventListener('mousedown', (event) => {
      if (event.target === $('modal-backdrop')) closeModal();
    });

    document.addEventListener('mousedown', (event) => {
      if (!event.target.closest('#context-menu')) closeContextMenu();
    });
    document.addEventListener('scroll', closeContextMenu, true);
    window.addEventListener('resize', closeContextMenu);

    function moveCommitSelection(delta) {
      if (state.view !== 'history') return;
      const rows = Array.from(document.querySelectorAll('#commit-list .commit-row'));
      if (!rows.length) return;
      let idx = rows.findIndex((r) => r.dataset.hash === state.selected);
      if (idx < 0) idx = delta > 0 ? 0 : rows.length - 1;
      else idx = Math.max(0, Math.min(rows.length - 1, idx + delta));
      const target = rows[idx];
      if (!target || !target.dataset.hash) return;
      selectCommit(target.dataset.hash);
      if (typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ block: 'nearest' });
      }
    }

    document.addEventListener('keydown', (event) => {
      const tag = (event.target && event.target.tagName) || '';
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (event.key === 'Escape') {
        closeContextMenu();
        if (!$('modal-backdrop').classList.contains('hidden')) {
          closeModal();
        } else if (event.target === $('search-input') && $('search-input').value) {
          $('search-input').value = '';
          state.search = '';
          renderGraph();
        } else if (state.compareFrom) {
          clearCompare();
        }
        return;
      }
      if (typing) return;
      if (event.key === '/') {
        const search = $('search-input');
        if (search && state.view === 'history') {
          event.preventDefault();
          search.focus();
          search.select();
        }
        return;
      }
      if (event.key === 'ArrowDown' || event.key === 'j') {
        if (state.view === 'history') {
          event.preventDefault();
          moveCommitSelection(1);
        }
        return;
      }
      if (event.key === 'ArrowUp' || event.key === 'k') {
        if (state.view === 'history') {
          event.preventDefault();
          moveCommitSelection(-1);
        }
        return;
      }
      if (event.key === 'r' || event.key === 'R') {
        event.preventDefault();
        loadGraph(true);
      }
    });
  }

  function applySavedPrefs() {
    const prefs = loadPrefs();
    if (prefs.order === 'date' || prefs.order === 'topo') {
      state.order = prefs.order;
      const sel = $('order-select');
      if (sel) sel.value = prefs.order;
    }
    if (typeof prefs.limit === 'number' && prefs.limit >= 20) {
      state.limit = prefs.limit;
      const sel = $('limit-select');
      if (sel) sel.value = String(prefs.limit);
    }
    const sidebar = $('sidebar');
    const toggle = $('btn-toggle-sidebar');
    const shouldCollapse =
      typeof prefs.sidebarCollapsed === 'boolean'
        ? prefs.sidebarCollapsed
        : window.innerWidth <= 560;
    if (sidebar && shouldCollapse) {
      sidebar.classList.add('collapsed');
      if (toggle) toggle.setAttribute('aria-pressed', 'false');
    }
  }

  function applyLocale(locale) {
    if (!i18n) return;
    i18n.setLocale(locale);
    document.documentElement.lang = locale;
    const select = $('lang-select');
    if (select) select.value = locale;
    savePrefs({ locale: locale });
    // Re-render what the static markup cannot: rows, sidebar, details, banner.
    if (state.data) {
      renderHeader(state.data);
      renderSidebar(state.data);
      renderBranchOptions(state.data);
      renderGraph();
      renderWorkingCopy(state.data);
    }
    if (state.compareMode) renderCompareBar();
  }

  function wireLanguageSelect() {
    const select = $('lang-select');
    if (!select) return;
    select.value = i18n ? i18n.locale : 'en';
    select.addEventListener('change', (event) => applyLocale(event.target.value));
  }

  function boot() {
    if (!layoutApi) {
      showBanner(t('err.renderer'), true);
      return;
    }
    if (bridge && typeof bridge.onMessage === 'function') {
      bridge.onMessage((payload) => receive(typeof payload === 'string' ? payload : JSON.stringify(payload)));
    }
    if (i18n) {
      document.documentElement.lang = i18n.locale;
      i18n.apply();
    }
    wireEvents();
    wireLanguageSelect();
    applySavedPrefs();
    switchView('history');
    loadGraph(true);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
