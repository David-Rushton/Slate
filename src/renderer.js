'use strict';

// ── Platform ───────────────────────────────────────────────────────────────
document.body.classList.add(`platform-${window.electronAPI.platform}`);

// ── Debug helper (remove when done) ───────────────────────────────────────
// Call debugWebview() from the main DevTools console to compare the webview
// element dimensions against the viewport the page actually sees.
window.debugWebview = async (id) => {
  const paneEl = paneView
    ? paneView.querySelector(`.pane[data-id="${id ?? activeId}"]`)
    : null;
  if (!paneEl) return console.warn('no pane found');
  const wv = paneEl.querySelector('webview');
  if (!wv) return console.warn('no webview found');
  const [iw, ih] = await Promise.all([
    wv.executeJavaScript('window.innerWidth'),
    wv.executeJavaScript('window.innerHeight'),
  ]);
  console.table({
    'webview element (clientWidth/Height)': { w: wv.clientWidth,  h: wv.clientHeight  },
    'page viewport   (innerWidth/Height)':  { w: iw,              h: ih               },
  });
};

// ── Pane tree ──────────────────────────────────────────────────────────────
//
// The layout is a binary tree of two node types:
//
//   Leaf:  { type: 'pane',  id: string, createdAt: number }
//   Node:  { type: 'split', dir: 'v'|'h', ratio: number, a: Node, b: Node }
//
//   'v' = vertical split   — a is left,  b is right
//   'h' = horizontal split — a is top,   b is bottom
//   ratio = fraction of space allocated to child a (0..1)

let tree      = null;  // root of layout tree; null when no panes are open
let activeId  = null;  // id of the currently active pane
let _uid      = 0;     // monotonic id counter (shared by pane ids and split ids)
let dragState = null;  // non-null while a divider is being dragged

const paneUrls = new Map(); // pane id → current URL string

// ── Modifier key tracking ───────────────────────────────────────────────────
// Webview link handlers read this to decide where to open a navigation.
const modKeys = { alt: false, ctrl: false };
window.addEventListener('keydown', e => {
  modKeys.alt = e.altKey; modKeys.ctrl = e.ctrlKey;
  if (e.ctrlKey && e.key === 'l') {
    e.preventDefault();
    searchBar.focus();
    return;
  }
  // alt+arrows are handled as hotkeys; prevent the browser from acting on them
  // (e.g. alt+left navigating back in the search bar).
  if (e.altKey && document.activeElement !== searchBar &&
      ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
    e.preventDefault();
    handleHotkey(e.key, e.shiftKey);
  }
});
window.addEventListener('keyup', e => { modKeys.alt = e.altKey; modKeys.ctrl = e.ctrlKey; });

// ── Tree helpers ───────────────────────────────────────────────────────────

/**
 * Walk the tree and return every leaf with its bounding rect as fractions
 * of the pane view (each value in the range 0..1).
 * @returns {{ node, x, y, w, h }[]}
 */
function collectLeaves(node, x, y, w, h) {
  if (!node) return [];
  if (node.type === 'pane') return [{ node, x, y, w, h }];
  if (node.dir === 'v') {
    const wa = w * node.ratio;
    return [
      ...collectLeaves(node.a, x,      y, wa,     h),
      ...collectLeaves(node.b, x + wa, y, w - wa, h)
    ];
  }
  const ha = h * node.ratio;
  return [
    ...collectLeaves(node.a, x, y,      w, ha),
    ...collectLeaves(node.b, x, y + ha, w, h - ha)
  ];
}

/**
 * Walk the tree and return every split node with its bounding rect.
 * @returns {{ node, x, y, w, h }[]}
 */
function collectSplits(node, x, y, w, h) {
  if (!node || node.type === 'pane') return [];
  if (node.dir === 'v') {
    const wa = w * node.ratio;
    return [
      { node, x, y, w, h },
      ...collectSplits(node.a, x,      y, wa,     h),
      ...collectSplits(node.b, x + wa, y, w - wa, h)
    ];
  }
  const ha = h * node.ratio;
  return [
    { node, x, y, w, h },
    ...collectSplits(node.a, x, y,      w, ha),
    ...collectSplits(node.b, x, y + ha, w, h - ha)
  ];
}

/** Find a split node by id (used to resolve drag state after re-renders). */
function findSplitById(node, id) {
  if (!node || node.type === 'pane') return null;
  if (node.id === id) return node;
  return findSplitById(node.a, id) || findSplitById(node.b, id);
}

/** Return a new tree with `target` node replaced by `replacement`. */
function replaceNode(root, target, replacement) {
  if (root === target) return replacement;
  if (!root || root.type === 'pane') return root;
  return {
    ...root,
    a: replaceNode(root.a, target, replacement),
    b: replaceNode(root.b, target, replacement)
  };
}

/**
 * Return a new tree with the leaf matching `id` removed.
 * The removed leaf's sibling is promoted to fill its parent's space.
 */
function removeLeaf(node, id) {
  if (!node || node.type === 'pane') return node;
  if (node.a.type === 'pane' && node.a.id === id) return node.b;
  if (node.b.type === 'pane' && node.b.id === id) return node.a;
  return { ...node, a: removeLeaf(node.a, id), b: removeLeaf(node.b, id) };
}

// ── Pane actions ───────────────────────────────────────────────────────────

/**
 * Open a new pane.
 * Splits the largest existing pane (tie-break: active pane, then newest).
 * If no panes exist the new pane fills 100 % of the pane view.
 * @returns {string} id of the new pane
 */
function openPane() {
  const id   = String(_uid++);
  const leaf = { type: 'pane', id, createdAt: Date.now() };

  if (!tree) {
    tree = leaf;
  } else {
    const all = collectLeaves(tree, 0, 0, 1, 1);
    all.sort((a, b) => {
      const diff = (b.w * b.h) - (a.w * a.h);
      if (Math.abs(diff) > 1e-9) return diff;          // largest area first
      if (a.node.id === activeId) return -1;            // active pane wins tie
      if (b.node.id === activeId) return 1;
      return b.node.createdAt - a.node.createdAt;       // newest wins tie
    });
    const { node: target, w, h } = all[0];
    // Split along the longest dimension; equal dimensions → vertical
    const dir = h > w ? 'h' : 'v';
    tree = replaceNode(tree, target, {
      type: 'split', id: String(_uid++), dir, ratio: 0.5, a: target, b: leaf
    });
  }

  setActive(id);
  render();
  return id;
}

/**
 * Close the pane with the given id.
 * The sibling pane absorbs the freed space.
 */
function closePane(id) {
  if (!tree) return;
  paneUrls.delete(id);
  tree = (tree.type === 'pane' && tree.id === id)
    ? null
    : removeLeaf(tree, id);

  if (activeId === id) {
    const remaining = collectLeaves(tree, 0, 0, 1, 1);
    activeId = remaining.length ? remaining[0].node.id : null;
  }

  render();
  syncSearchBar();
}

/** Make the pane with `id` the active pane. */
function setActive(id) {
  activeId = id;
  document.querySelectorAll('.pane').forEach(el =>
    el.classList.toggle('pane--active', el.dataset.id === id)
  );
  syncSearchBar();
}

// ── DOM rendering ──────────────────────────────────────────────────────────

const paneView = document.getElementById('pane-view');

function render() {
  const leavesNow = collectLeaves(tree, 0, 0, 1, 1);
  const liveIds   = new Set(leavesNow.map(l => l.node.id));

  // Remove DOM elements for panes no longer in the tree
  paneView.querySelectorAll('.pane').forEach(el => {
    if (!liveIds.has(el.dataset.id)) el.remove();
  });

  // Create or reposition each live pane
  leavesNow.forEach(({ node, x, y, w, h }) => {
    let el = paneView.querySelector(`.pane[data-id="${node.id}"]`);
    if (!el) el = createPaneDom(node.id);
    Object.assign(el.style, {
      left:   `${(x * 100).toFixed(4)}%`,
      top:    `${(y * 100).toFixed(4)}%`,
      width:  `${(w * 100).toFixed(4)}%`,
      height: `${(h * 100).toFixed(4)}%`
    });
    el.classList.toggle('pane--active', node.id === activeId);
  });

  // Sync divider handles — one per split node
  const splitsNow   = collectSplits(tree, 0, 0, 1, 1);
  const liveSplitIds = new Set(splitsNow.map(s => s.node.id));

  paneView.querySelectorAll('.pane-divider').forEach(el => {
    if (!liveSplitIds.has(el.dataset.splitId)) el.remove();
  });

  splitsNow.forEach(({ node, x, y, w, h }) => {
    let el = paneView.querySelector(`.pane-divider[data-split-id="${node.id}"]`);
    if (!el) el = createDividerDom(node);
    if (node.dir === 'v') {
      const cx = x + node.ratio * w;
      Object.assign(el.style, { left: `${(cx * 100).toFixed(4)}%`, top: `${(y * 100).toFixed(4)}%`, height: `${(h * 100).toFixed(4)}%`, width: '' });
    } else {
      const cy = y + node.ratio * h;
      Object.assign(el.style, { left: `${(x * 100).toFixed(4)}%`, top: `${(cy * 100).toFixed(4)}%`, width: `${(w * 100).toFixed(4)}%`, height: '' });
    }
    el.classList.toggle('pane-divider--dragging', dragState?.splitId === node.id);
  });
}

function createPaneDom(id) {
  const el = document.createElement('div');
  el.className = 'pane';
  el.dataset.id = id;

  // Close button — top-left corner, revealed on hover
  const toolbar = document.createElement('div');
  toolbar.className = 'pane-toolbar';

  const closeBtn = document.createElement('button');
  closeBtn.className = 'pane-close';
  closeBtn.setAttribute('aria-label', 'Close pane');
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', e => { e.stopPropagation(); closePane(id); });
  toolbar.appendChild(closeBtn);
  el.appendChild(toolbar);

  // Content area — hosts the webview
  const content = document.createElement('div');
  content.className = 'pane-content';

  const wv = document.createElement('webview');
  // Keep paneUrls in sync when the webview navigates (links, back/forward, etc.)
  wv.addEventListener('did-navigate', e => {
    paneUrls.set(id, e.url);
    if (activeId === id) syncSearchBar();
  });
  wv.addEventListener('did-navigate-in-page', e => {
    if (!e.isMainFrame) return;
    paneUrls.set(id, e.url);
    if (activeId === id) syncSearchBar();
  });
  // Link click behaviour (section 6):
  //   alt+click  → open in new pane
  //   ctrl+click → open in system default browser
  //   plain click → navigate within this pane (default)
  wv.addEventListener('will-navigate', e => {
    if (modKeys.ctrl) {
      e.preventDefault();
      window.electronAPI.openExternal(e.url);
    } else if (modKeys.alt) {
      e.preventDefault();
      const newId = openPane();
      navigateTo(newId, e.url);
    }
  });
  // target="_blank", ctrl+click, and shift+click all fire setWindowOpenHandler
  // in the main process (Electron v12+), which sends 'webview-new-window' IPC.
  // The legacy DOM 'new-window' event is kept as a fallback with preventDefault
  // so older Electron builds also avoid pop-out windows.
  wv.addEventListener('new-window', e => {
    e.preventDefault();
    if (e.disposition === 'new-window') {
      window.electronAPI.openExternal(e.url);
    } else {
      const newId = openPane();
      navigateTo(newId, e.url);
    }
  });
  content.appendChild(wv);
  el.appendChild(content);

  // Clicking anywhere in the pane (including inside its webview) makes it active.
  // mousedown covers clicks on the pane chrome; webview 'focus' covers clicks
  // inside the page itself, which don't bubble to the outer DOM.
  el.addEventListener('mousedown', () => setActive(id));
  wv.addEventListener('focus', () => setActive(id));

  paneView.appendChild(el);
  return el;
}

// ── Drag-to-resize ─────────────────────────────────────────────────────────

function createDividerDom(splitNode) {
  const el = document.createElement('div');
  el.className     = `pane-divider pane-divider--${splitNode.dir}`;
  el.dataset.splitId = splitNode.id;
  el.addEventListener('mousedown', onDividerMouseDown);
  paneView.appendChild(el);
  return el;
}

function onDividerMouseDown(e) {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();

  const splitId = e.currentTarget.dataset.splitId;
  const splits  = collectSplits(tree, 0, 0, 1, 1);
  const meta    = splits.find(s => s.node.id === splitId);
  if (!meta) return;

  dragState = { splitId, dir: meta.node.dir, x: meta.x, y: meta.y, w: meta.w, h: meta.h };
  paneView.classList.add(`is-dragging-${meta.node.dir}`);
  // Webviews render in a separate compositor layer and capture all pointer
  // events regardless of z-index.  Disable them for the drag duration.
  paneView.querySelectorAll('webview').forEach(wv => { wv.style.pointerEvents = 'none'; });

  window.addEventListener('mousemove', onDragMouseMove);
  window.addEventListener('mouseup',   onDragMouseUp);
}

function onDragMouseMove(e) {
  if (!dragState) return;
  const split = findSplitById(tree, dragState.splitId);
  if (!split) { onDragMouseUp(); return; }

  const viewRect = paneView.getBoundingClientRect();
  let newRatio;
  if (dragState.dir === 'v') {
    newRatio = ((e.clientX - viewRect.left) / viewRect.width  - dragState.x) / dragState.w;
  } else {
    newRatio = ((e.clientY - viewRect.top)  / viewRect.height - dragState.y) / dragState.h;
  }
  tree = updateRatio(tree, split, Math.min(0.9, Math.max(0.1, newRatio)));
  render();
}

function onDragMouseUp() {
  if (!dragState) return;
  paneView.classList.remove('is-dragging-v', 'is-dragging-h');
  paneView.querySelectorAll('webview').forEach(wv => { wv.style.pointerEvents = ''; });
  dragState = null;
  window.removeEventListener('mousemove', onDragMouseMove);
  window.removeEventListener('mouseup',   onDragMouseUp);
}

// ── Search bar ─────────────────────────────────────────────────────────────

const searchBar = document.getElementById('search-bar');

/**
 * Resolve a raw user input string to a navigable URL.
 * - Inputs that already carry a scheme are used as-is.
 * - Inputs that look like a hostname (contain a dot, no spaces) get https://.
 * - Everything else is sent to Google search.
 */
function resolveInput(raw) {
  const s = raw.trim();
  if (!s) return null;
  if (/^[a-z][a-z0-9+\-.]*:\/\//i.test(s)) return s;
  if (/^localhost(:\d+)?(\/.*)?$/.test(s) || (/^[^\s]+\.[^\s]+$/.test(s) && !s.includes(' '))) {
    return `https://${s}`;
  }
  return `https://duckduckgo.com/?q=${encodeURIComponent(s)}`;
}

/**
 * Navigate the pane with `id` to `url`.
 * Stores the URL, drives the webview, and syncs the search bar.
 */
function navigateTo(id, url) {
  paneUrls.set(id, url);
  const paneEl = paneView.querySelector(`.pane[data-id="${id}"]`);
  if (paneEl) {
    const wv = paneEl.querySelector('webview');
    // Set the src attribute rather than calling loadURL() — the webview
    // observes src and navigates as soon as its web contents are ready,
    // avoiding the timing issue where loadURL() is called before dom-ready.
    if (wv) wv.src = url;
  }
  syncSearchBar();
}

searchBar.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const raw = searchBar.value.trim();
  if (!raw) { searchBar.blur(); return; }
  const url        = resolveInput(raw);
  const currentUrl = activeId ? (paneUrls.get(activeId) || '') : '';
  // Navigate in the active pane only when both URLs are http navigations.
  // shift+Enter, search queries, or no active pane all force a new pane.
  const openInActive = !e.shiftKey && !!activeId &&
                       currentUrl.startsWith('http') && url.startsWith('http');
  if (!openInActive) openPane();
  navigateTo(activeId, url);
  searchBar.blur();
});

searchBar.addEventListener('focus', () => {
  const url = activeId ? (paneUrls.get(activeId) || '') : '';
  searchBar.value = url;
  searchBar.placeholder = '';
  searchBar.select();
});

searchBar.addEventListener('blur', syncSearchBar);

function syncSearchBar() {
  if (document.activeElement === searchBar) return;
  const url = activeId ? (paneUrls.get(activeId) || '') : '';
  searchBar.value       = url;
  searchBar.placeholder = url ? '' : 'search...';
}

// ── Hotkeys ────────────────────────────────────────────────────────────────
//
//   alt + arrow        → resize: grow the active pane in that direction
//   alt + shift + arrow → focus: move the active pane in that direction
//
// Hotkeys are handled via two paths:
//   1. window 'keydown' — fires when the main renderer has focus
//   2. IPC 'hotkey'     — fired by main.js when a webview has focus

const RESIZE_STEP = 0.05; // fraction of the split to shift per keypress

/** Return true if the subtree rooted at `node` contains a pane with `id`. */
function containsPane(node, id) {
  if (!node) return false;
  if (node.type === 'pane') return node.id === id;
  return containsPane(node.a, id) || containsPane(node.b, id);
}

/**
 * Return the innermost split node whose direction equals `splitDir` and
 * which has the target pane in its `side` ('a' or 'b') subtree.
 */
function findSplitForResize(node, id, splitDir, side) {
  if (!node || node.type === 'pane') return null;
  // Recurse first so the innermost (closest-to-leaf) split wins.
  const fromA = findSplitForResize(node.a, id, splitDir, side);
  if (fromA) return fromA;
  const fromB = findSplitForResize(node.b, id, splitDir, side);
  if (fromB) return fromB;
  if (node.dir === splitDir && containsPane(node[side], id)) return node;
  return null;
}

/** Return a new tree with the target split node's ratio replaced. */
function updateRatio(node, target, newRatio) {
  if (node === target) return { ...node, ratio: newRatio };
  if (!node || node.type === 'pane') return node;
  return { ...node, a: updateRatio(node.a, target, newRatio), b: updateRatio(node.b, target, newRatio) };
}

/**
 * Grow the active pane in `dir` by nudging the nearest relevant split ratio.
 *
 *   Right → v-split where active is 'a' (left child)  → increase ratio
 *   Left  → v-split where active is 'b' (right child) → decrease ratio
 *   Down  → h-split where active is 'a' (top child)   → increase ratio
 *   Up    → h-split where active is 'b' (bottom child) → decrease ratio
 */
function resizeActive(dir) {
  if (!activeId || !tree) return;
  const map = {
    Right: { splitDir: 'v', side: 'a', delta: +RESIZE_STEP },
    Left:  { splitDir: 'v', side: 'b', delta: -RESIZE_STEP },
    Down:  { splitDir: 'h', side: 'a', delta: +RESIZE_STEP },
    Up:    { splitDir: 'h', side: 'b', delta: -RESIZE_STEP },
  };
  const { splitDir, side, delta } = map[dir];
  const split = findSplitForResize(tree, activeId, splitDir, side);
  if (!split) return;
  const newRatio = Math.min(0.9, Math.max(0.1, split.ratio + delta));
  tree = updateRatio(tree, split, newRatio);
  render();
}

/**
 * Move focus to the nearest pane in `dir`.
 * Scored by centre-to-centre distance: primary axis weighted 2× over cross axis.
 */
function focusInDirection(dir) {
  if (!activeId) return;
  const leaves = collectLeaves(tree, 0, 0, 1, 1);
  const active = leaves.find(l => l.node.id === activeId);
  if (!active) return;
  const acx = active.x + active.w / 2;
  const acy = active.y + active.h / 2;

  let best = null, bestScore = Infinity;
  for (const leaf of leaves) {
    if (leaf.node.id === activeId) continue;
    const cx = leaf.x + leaf.w / 2;
    const cy = leaf.y + leaf.h / 2;
    let primary, cross;
    if      (dir === 'Right' && cx > acx) { primary = cx - acx; cross = Math.abs(cy - acy); }
    else if (dir === 'Left'  && cx < acx) { primary = acx - cx; cross = Math.abs(cy - acy); }
    else if (dir === 'Down'  && cy > acy) { primary = cy - acy; cross = Math.abs(cx - acx); }
    else if (dir === 'Up'    && cy < acy) { primary = acy - cy; cross = Math.abs(cx - acx); }
    else continue;
    const score = primary + cross * 0.5;
    if (score < bestScore) { bestScore = score; best = leaf; }
  }
  if (best) setActive(best.node.id);
}

/** Dispatch an alt+arrow hotkey from any source. */
function handleHotkey(key, shift) {
  const dir = { ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down' }[key];
  if (!dir) return;
  if (shift) resizeActive(dir);
  else focusInDirection(dir);
}

// IPC path: hotkeys forwarded from webview web contents by main.js
window.electronAPI.onHotkey(({ key, shift }) => handleHotkey(key, shift));

// IPC path: Ctrl+L pressed inside a webview
window.electronAPI.onFocusSearchBar(() => searchBar.focus());

// IPC path: window.open / ctrl+click / shift+click from any webview.
//   disposition 'new-window'  → shift+click → open in system browser
//   all other dispositions    → ctrl+click, target=_blank → open in new pane
window.electronAPI.onWebviewNewWindow(({ url, disposition }) => {
  if (disposition === 'new-window') {
    window.electronAPI.openExternal(url);
  } else {
    const newId = openPane();
    navigateTo(newId, url);
  }
});
