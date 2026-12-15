const STORAGE_KEYS = {
  COLOR_SCHEME: 'color-scheme',
  RECENT_FILES: 'htmlview-recent-v1',
};

const WELCOME_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="HTMLView — Offline-first HTML file reader, DOM inspector, and live editor for iOS.">
  <title>Welcome to HTMLView</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
      max-width: 680px;
      margin: 40px auto;
      padding: 0 20px;
      line-height: 1.65;
      color: #0f172a;
    }
    h1 { font-size: 2rem; margin-bottom: 0.4rem; }
    .badge {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 999px;
      background: #ffe4e6;
      color: #be123c;
      font-size: 0.82rem;
      font-weight: 600;
    }
    .card {
      margin-top: 20px;
      padding: 16px 20px;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      background: #f8fafc;
    }
    code {
      background: #e2e8f0;
      padding: 2px 6px;
      border-radius: 5px;
      font-size: 0.9em;
    }
  </style>
</head>
<body>
  <span class="badge">iOS PWA · Sandboxed Preview</span>
  <h1>Welcome to HTMLView</h1>
  <p>Open any <code>.html</code>, <code>.htm</code>, or <code>.svg</code> file from <strong>Files</strong> or <strong>iCloud Drive</strong>, inspect its DOM, test responsive viewports, and edit the source live.</p>
  <div class="card">
    <h2>Key Features</h2>
    <ul>
      <li><strong>Sandboxed Preview:</strong> Scripts are blocked by default for safety, with an optional toggle to run scripts in an isolated origin.</li>
      <li><strong>DOM Inspector:</strong> Open the menu drawer to view page title, meta tags, headings, and links.</li>
      <li><strong>Viewport Simulator:</strong> Preview at Full width, iPhone (390px), or iPad (768px).</li>
      <li><strong>Live Source Editor:</strong> Tap <code>&lt;/&gt;</code> to edit HTML and save or download your changes.</li>
    </ul>
  </div>
</body>
</html>`;

const el = {
  docTitle: document.getElementById('doc-title'),
  docStats: document.getElementById('doc-stats'),
  previewFrame: document.getElementById('preview-frame'),
  previewStage: document.getElementById('preview-stage'),
  readerLayout: document.getElementById('reader-layout'),
  editorPane: document.getElementById('editor-pane'),
  htmlEditor: document.getElementById('html-editor'),
  fileInput: document.getElementById('file-input'),
  openFileBtn: document.getElementById('open-file-btn'),
  editToggleBtn: document.getElementById('edit-toggle-btn'),
  saveFileBtn: document.getElementById('save-file-btn'),
  pasteBtn: document.getElementById('paste-btn'),
  pasteDialog: document.getElementById('paste-dialog'),
  pasteTitleInput: document.getElementById('paste-title-input'),
  pasteTextarea: document.getElementById('paste-textarea'),
  pasteRenderBtn: document.getElementById('paste-render-btn'),
  controlsToggleBtn: document.getElementById('controls-toggle-btn'),
  controlsBar: document.getElementById('controls-bar'),
  themeToggleBtn: document.getElementById('theme-toggle-btn'),
  dropOverlay: document.getElementById('drop-overlay'),
  inspectorSummary: document.getElementById('inspector-summary'),
  headingsList: document.getElementById('headings-list'),
  headingsEmpty: document.getElementById('headings-empty'),
  linksList: document.getElementById('links-list'),
  linksEmpty: document.getElementById('links-empty'),
  metaList: document.getElementById('meta-list'),
  metaEmpty: document.getElementById('meta-empty'),
  recentList: document.getElementById('recent-list'),
  recentEmpty: document.getElementById('recent-empty'),
  clearRecentBtn: document.getElementById('clear-recent-btn'),
  drawer: document.getElementById('drawer'),
  drawerOpen: document.getElementById('drawer-open'),
  drawerClose: document.getElementById('drawer-close'),
};

const scroller = el.drawer.querySelector('.Drawer-scroller');
const sheet = el.drawer.querySelector('.Drawer-sheet');

let currentTitle = 'Welcome.html';
let currentHtml = '';
let currentFileHandle = null;
let isEditing = false;

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function renderDocument(title, htmlText, { saveRecent = true, syncEditor = true } = {}) {
  currentTitle = title || 'Untitled.html';
  currentHtml = String(htmlText || '');

  const lines = currentHtml ? currentHtml.split(/\r\n|\r|\n/).length : 0;
  const bytes = new Blob([currentHtml]).size;

  el.docTitle.textContent = currentTitle;
  document.title = `${currentTitle} — HTMLView`;
  el.docStats.textContent = `${lines.toLocaleString()} lines · ${formatBytes(bytes)}`;

  el.previewFrame.srcdoc = currentHtml;
  inspectHtml(currentHtml);

  if (syncEditor && el.htmlEditor.value !== currentHtml) {
    el.htmlEditor.value = currentHtml;
  }
  if (saveRecent && title) {
    saveRecentFile(title, currentHtml);
  }
}

function inspectHtml(htmlText) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlText, 'text/html');

  const summaryRows = [
    ['Title', doc.title || '(none)'],
    ['Elements', String(doc.querySelectorAll('*').length)],
    ['Images', String(doc.querySelectorAll('img').length)],
    ['Scripts', String(doc.querySelectorAll('script').length)],
  ];
  el.inspectorSummary.replaceChildren();
  for (const [k, v] of summaryRows) {
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    dd.textContent = v;
    dd.title = v;
    el.inspectorSummary.append(dt, dd);
  }

  const headings = Array.from(doc.querySelectorAll('h1,h2,h3,h4,h5,h6'));
  el.headingsList.replaceChildren();
  el.headingsEmpty.hidden = headings.length > 0;
  for (const h of headings.slice(0, 40)) {
    const li = document.createElement('li');
    li.className = 'inspector-item';
    li.textContent = `${h.tagName}: ${h.textContent.trim()}`;
    el.headingsList.appendChild(li);
  }

  const links = Array.from(doc.querySelectorAll('a[href]'));
  el.linksList.replaceChildren();
  el.linksEmpty.hidden = links.length > 0;
  for (const a of links.slice(0, 30)) {
    const li = document.createElement('li');
    li.className = 'inspector-item';
    const label = a.textContent.trim() || a.getAttribute('href');
    li.textContent = `${label} → ${a.getAttribute('href')}`;
    li.title = li.textContent;
    el.linksList.appendChild(li);
  }

  const metas = Array.from(doc.querySelectorAll('meta'));
  el.metaList.replaceChildren();
  el.metaEmpty.hidden = metas.length > 0;
  for (const m of metas.slice(0, 20)) {
    const name = m.getAttribute('name') || m.getAttribute('property') || m.getAttribute('charset') || 'meta';
    const content = m.getAttribute('content') || '';
    const li = document.createElement('li');
    li.className = 'inspector-item';
    li.textContent = content ? `${name}: ${content}` : name;
    li.title = li.textContent;
    el.metaList.appendChild(li);
  }
}

// --- Edit & Save ---

el.editToggleBtn.addEventListener('click', () => {
  isEditing = !isEditing;
  el.editorPane.hidden = !isEditing;
  el.saveFileBtn.hidden = !isEditing;
  el.readerLayout.classList.toggle('is-editing', isEditing);
  el.editToggleBtn.setAttribute('aria-pressed', String(isEditing));
  if (isEditing) {
    el.htmlEditor.value = currentHtml;
    el.htmlEditor.focus();
  }
});

el.htmlEditor.addEventListener('input', () => {
  renderDocument(currentTitle, el.htmlEditor.value, { saveRecent: true, syncEditor: false });
});

el.saveFileBtn.addEventListener('click', async () => {
  if (currentFileHandle && 'createWritable' in currentFileHandle) {
    try {
      const writable = await currentFileHandle.createWritable();
      await writable.write(currentHtml);
      await writable.close();
      return;
    } catch {}
  }
  const blob = new Blob([currentHtml], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = currentTitle.endsWith('.html') || currentTitle.endsWith('.htm')
    ? currentTitle
    : `${currentTitle}.html`;
  a.click();
  URL.revokeObjectURL(url);
});

// --- Preview Controls (Viewport & Sandbox) ---

el.controlsToggleBtn.addEventListener('click', () => {
  const isHidden = el.controlsBar.hidden;
  el.controlsBar.hidden = !isHidden;
  el.controlsToggleBtn.setAttribute('aria-expanded', String(isHidden));
});

el.controlsBar.addEventListener('click', (event) => {
  const vpBtn = event.target.closest('[data-viewport]');
  if (vpBtn) {
    const vp = vpBtn.dataset.viewport;
    el.previewStage.dataset.viewport = vp;
    for (const b of el.controlsBar.querySelectorAll('[data-viewport]')) {
      b.setAttribute('aria-pressed', String(b === vpBtn));
    }
    return;
  }

  const scriptBtn = event.target.closest('[data-scripts]');
  if (scriptBtn) {
    const allow = scriptBtn.dataset.scripts === 'on';
    el.previewFrame.setAttribute('sandbox', allow ? 'allow-scripts' : '');
    el.previewFrame.srcdoc = currentHtml;
    for (const b of el.controlsBar.querySelectorAll('[data-scripts]')) {
      b.setAttribute('aria-pressed', String(b === scriptBtn));
    }
  }
});

// --- Recent Files ---

function loadRecentFiles() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.RECENT_FILES);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveRecentFile(name, content) {
  try {
    const existing = loadRecentFiles().filter((item) => item.name !== name);
    const next = [{ name, content, updatedAt: Date.now() }, ...existing].slice(0, 12);
    localStorage.setItem(STORAGE_KEYS.RECENT_FILES, JSON.stringify(next));
    renderRecentFiles();
  } catch {}
}

function renderRecentFiles() {
  const files = loadRecentFiles();
  el.recentList.replaceChildren();
  el.recentEmpty.hidden = files.length > 0;
  el.clearRecentBtn.hidden = files.length === 0;

  for (const file of files) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'recent-btn';
    btn.textContent = file.name;
    btn.addEventListener('click', () => {
      currentFileHandle = null;
      renderDocument(file.name, file.content);
      closeDrawer();
    });
    li.appendChild(btn);
    el.recentList.appendChild(li);
  }
}

el.clearRecentBtn.addEventListener('click', () => {
  try { localStorage.removeItem(STORAGE_KEYS.RECENT_FILES); } catch {}
  renderRecentFiles();
});

// --- File Opening ---

async function readFileObject(file, handle = null) {
  if (!file) return;
  currentFileHandle = handle;
  const text = await file.text();
  renderDocument(file.name, text);
}

el.openFileBtn.addEventListener('click', async () => {
  if ('showOpenFilePicker' in window) {
    try {
      const [handle] = await window.showOpenFilePicker({
        multiple: false,
        types: [{ description: 'HTML files', accept: { 'text/html': ['.html', '.htm', '.xhtml'] } }],
      });
      if (handle) await readFileObject(await handle.getFile(), handle);
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  el.fileInput.click();
});

el.fileInput.addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (file) await readFileObject(file);
  el.fileInput.value = '';
});

let dragDepth = 0;
window.addEventListener('dragenter', (event) => {
  if (event.dataTransfer?.types?.includes('Files')) {
    event.preventDefault();
    dragDepth++;
    el.dropOverlay.hidden = false;
  }
});
window.addEventListener('dragover', (event) => {
  if (event.dataTransfer?.types?.includes('Files')) event.preventDefault();
});
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) el.dropOverlay.hidden = true;
});
window.addEventListener('drop', async (event) => {
  event.preventDefault();
  dragDepth = 0;
  el.dropOverlay.hidden = true;
  const file = event.dataTransfer?.files?.[0];
  if (file) await readFileObject(file);
});

if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async (launchParams) => {
    if (!launchParams.files?.length) return;
    const handle = launchParams.files[0];
    await readFileObject(await handle.getFile(), handle);
  });
}

// --- Paste Modal ---

el.pasteBtn.addEventListener('click', () => {
  el.pasteDialog.showModal();
  el.pasteTextarea.focus();
});

el.pasteRenderBtn.addEventListener('click', () => {
  const text = el.pasteTextarea.value;
  if (!text.trim()) return;
  const title = el.pasteTitleInput.value.trim() || 'Snippet.html';
  currentFileHandle = null;
  renderDocument(title, text);
  el.pasteDialog.close();
});

// --- Dark Mode Toggle ---

const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
const darkMedia = window.matchMedia('(prefers-color-scheme: dark)');

function getSystemScheme() { return darkMedia.matches ? 'dark' : 'light'; }
function getRenderedScheme() {
  const c = colorSchemeMeta.content;
  return (c === 'light' || c === 'dark') ? c : getSystemScheme();
}

el.themeToggleBtn.addEventListener('click', () => {
  const target = getRenderedScheme() === 'dark' ? 'light' : 'dark';
  const system = getSystemScheme();
  try {
    if (target === system) {
      localStorage.removeItem(STORAGE_KEYS.COLOR_SCHEME);
      colorSchemeMeta.content = 'light dark';
    } else {
      localStorage.setItem(STORAGE_KEYS.COLOR_SCHEME, target);
      colorSchemeMeta.content = target;
    }
  } catch {
    colorSchemeMeta.content = target === system ? 'light dark' : target;
  }
});

window.addEventListener('storage', (event) => {
  if (event.key === STORAGE_KEYS.COLOR_SCHEME) {
    const val = event.newValue;
    colorSchemeMeta.content = (val === 'light' || val === 'dark') ? val : 'light dark';
  }
});

// --- Swipeable Navigation Drawer ---

async function openDrawer() {
  el.drawer.showModal();
  if (!CSS.supports('scroll-initial-target', 'nearest')) {
    scroller.scrollTo({ left: scroller.offsetWidth, behavior: 'instant' });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }
  scroller.scrollTo({ left: 0, behavior: 'auto' });
}

function closeDrawer() {
  scroller.scrollTo({ left: scroller.offsetWidth, behavior: 'auto' });
}

const visibleThreshold = 1 / Math.max(1, window.innerWidth);
const drawerObserver = new IntersectionObserver(
  (entries) => {
    const entry = entries.at(-1);
    if (!entry) return;
    if (entry.intersectionRatio < visibleThreshold) {
      if (el.drawer.open) el.drawer.close();
      el.drawerOpen.setAttribute('aria-expanded', 'false');
    }
    if (entry.intersectionRatio === 1) {
      el.drawerOpen.setAttribute('aria-expanded', 'true');
    }
  },
  { root: el.drawer, threshold: [visibleThreshold, 1] }
);
drawerObserver.observe(sheet);

if (!CSS.supports('animation-timeline: scroll()')) {
  scroller.addEventListener('scroll', () => {
    const width = sheet.offsetWidth || 1;
    const ratio = Math.max(0, Math.min(1, 1 - scroller.scrollLeft / width));
    el.drawer.style.setProperty('--drawer-backdrop', String(ratio));
  });
}

el.drawerOpen.addEventListener('click', openDrawer);
el.drawerClose.addEventListener('click', closeDrawer);
el.drawer.addEventListener('click', (event) => {
  if (!sheet.contains(event.target)) closeDrawer();
});
el.drawer.addEventListener('cancel', (event) => {
  if (event.cancelable) {
    event.preventDefault();
    closeDrawer();
  }
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

renderRecentFiles();
const recent = loadRecentFiles();
if (recent.length > 0) {
  renderDocument(recent[0].name, recent[0].content, { saveRecent: false });
} else {
  renderDocument('Welcome.html', WELCOME_HTML, { saveRecent: false });
}
