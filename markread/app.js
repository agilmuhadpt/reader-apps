import { parseMarkdown } from './markdown.js';
import { safeSetHTML } from './sanitizer.js';

const STORAGE_KEYS = {
  COLOR_SCHEME: 'color-scheme',
  RECENT_FILES: 'markread-recent-v1',
  PREFS: 'markread-prefs-v1',
};

const WELCOME_MARKDOWN = `---
title: Welcome to MarkRead
platform: iOS PWA & macOS
---

# Welcome to MarkRead

A fast, distraction-free **Markdown reader** built for **iOS (PWA)** and **macOS**.

## Open Any Markdown File

- Tap **Open** in the top bar to pick a \`.md\`, \`.markdown\`, or \`.txt\` file from **Files**, **iCloud Drive**, or your local disk.
- **Drag & drop** any Markdown file directly onto this window.
- Tap the **Paste** icon to paste raw Markdown text and read it immediately.
- Open the **Menu** drawer (top-left) to jump between headings or reopen recent files offline.

## Install as an iPhone / iPad App (PWA)

1. Open this page in **Safari** on your iPhone or iPad.
2. Tap the **Share** button in Safari.
3. Choose **Add to Home Screen**.
4. Launch **MarkRead** from your Home Screen for a full-screen, offline-ready reading experience.

## Supported Markdown Features

> "Simplicity is about subtracting the obvious and adding the meaningful." — John Maeda

### Task Lists & Formatting

- [x] GitHub-Flavored Markdown tables and task lists
- [x] **Bold**, *italic*, ~~strikethrough~~, and ==highlighted== text
- [x] Automatic Table of Contents & reading time estimate
- [x] Safe HTML sanitization and offline caching

### Code Blocks

\`\`\`swift
struct MarkdownDocument {
    let title: String
    let content: String
}
\`\`\`

### Tables

| Feature | iOS PWA | macOS App |
| :--- | :---: | :---: |
| Offline Reading | Yes | Yes |
| Dark & Light Mode | Yes | Yes |
| Table of Contents | Drawer | Sidebar |
| File Associations | Files App | Finder \`.md\` |
`;

const el = {
  docTitle: document.getElementById('doc-title'),
  docStats: document.getElementById('doc-stats'),
  output: document.getElementById('markdown-output'),
  readerLayout: document.getElementById('reader-layout'),
  editorPane: document.getElementById('editor-pane'),
  editorTextarea: document.getElementById('markdown-editor'),
  editToggleBtn: document.getElementById('edit-toggle-btn'),
  saveFileBtn: document.getElementById('save-file-btn'),
  fileInput: document.getElementById('file-input'),
  openFileBtn: document.getElementById('open-file-btn'),
  pasteBtn: document.getElementById('paste-btn'),
  pasteDialog: document.getElementById('paste-dialog'),
  pasteTitleInput: document.getElementById('paste-title-input'),
  pasteTextarea: document.getElementById('paste-textarea'),
  pasteRenderBtn: document.getElementById('paste-render-btn'),
  settingsToggleBtn: document.getElementById('settings-toggle-btn'),
  settingsBar: document.getElementById('settings-bar'),
  fontDec: document.getElementById('font-dec'),
  fontInc: document.getElementById('font-inc'),
  fontSizeValue: document.getElementById('font-size-value'),
  themeToggleBtn: document.getElementById('theme-toggle-btn'),
  dropOverlay: document.getElementById('drop-overlay'),
  tocList: document.getElementById('toc-list'),
  tocEmpty: document.getElementById('toc-empty'),
  recentList: document.getElementById('recent-list'),
  recentEmpty: document.getElementById('recent-empty'),
  clearRecentBtn: document.getElementById('clear-recent-btn'),
  drawer: document.getElementById('drawer'),
  drawerOpen: document.getElementById('drawer-open'),
  drawerClose: document.getElementById('drawer-close'),
};

const scroller = el.drawer.querySelector('.Drawer-scroller');
const sheet = el.drawer.querySelector('.Drawer-sheet');

let currentTitle = 'Welcome.md';
let currentMarkdown = '';
let currentFileHandle = null;
let isEditing = false;

// --- Document Rendering ---

function renderDocument(title, markdownText, { saveRecent = true, scrollTop = true, syncEditor = true } = {}) {
  currentTitle = title || 'Untitled.md';
  currentMarkdown = String(markdownText || '');
  const { html, headings, stats } = parseMarkdown(currentMarkdown);

  el.docTitle.textContent = currentTitle;
  document.title = `${currentTitle} — MarkRead`;
  el.docStats.textContent = `${stats.words.toLocaleString()} words · ${stats.readingMinutes} min read`;

  safeSetHTML(el.output, html);
  renderToc(headings);

  if (syncEditor && el.editorTextarea.value !== currentMarkdown) {
    el.editorTextarea.value = currentMarkdown;
  }

  if (saveRecent && title) {
    saveRecentFile(title, currentMarkdown);
  }
  if (scrollTop) {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
}

// --- Edit & Save ---

function setEditingMode(editing) {
  isEditing = editing;
  el.editorPane.hidden = !editing;
  el.saveFileBtn.hidden = !editing;
  el.readerLayout.classList.toggle('is-editing', editing);
  el.editToggleBtn.setAttribute('aria-pressed', String(editing));
  if (editing) {
    el.editorTextarea.value = currentMarkdown;
    el.editorTextarea.focus();
  }
}

el.editToggleBtn.addEventListener('click', () => {
  setEditingMode(!isEditing);
});

el.editorTextarea.addEventListener('input', () => {
  renderDocument(currentTitle, el.editorTextarea.value, {
    saveRecent: true,
    scrollTop: false,
    syncEditor: false,
  });
});

el.saveFileBtn.addEventListener('click', async () => {
  if (currentFileHandle && 'createWritable' in currentFileHandle) {
    try {
      const writable = await currentFileHandle.createWritable();
      await writable.write(currentMarkdown);
      await writable.close();
      return;
    } catch {}
  }

  const blob = new Blob([currentMarkdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = currentTitle.endsWith('.md') || currentTitle.endsWith('.markdown')
    ? currentTitle
    : `${currentTitle}.md`;
  a.click();
  URL.revokeObjectURL(url);
});

function renderToc(headings) {
  el.tocList.replaceChildren();
  if (!headings.length) {
    el.tocEmpty.hidden = false;
    return;
  }
  el.tocEmpty.hidden = true;

  for (const h of headings) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.className = 'toc-link';
    a.href = `#${h.id}`;
    a.dataset.level = String(h.level);
    a.textContent = h.text;
    a.addEventListener('click', (event) => {
      event.preventDefault();
      closeDrawer();
      const target = document.getElementById(h.id);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
    li.appendChild(a);
    el.tocList.appendChild(li);
  }
}

// --- Recent Files (offline localStorage) ---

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
  } catch {
    // Ignore storage quota errors
  }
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
    btn.title = file.name;
    btn.addEventListener('click', () => {
      renderDocument(file.name, file.content, { saveRecent: true });
      closeDrawer();
    });
    li.appendChild(btn);
    el.recentList.appendChild(li);
  }
}

el.clearRecentBtn.addEventListener('click', () => {
  try {
    localStorage.removeItem(STORAGE_KEYS.RECENT_FILES);
  } catch {}
  renderRecentFiles();
});

// --- File Opening (Picker, Input, Drag & Drop, PWA File Handling) ---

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
        types: [
          {
            description: 'Markdown files',
            accept: {
              'text/markdown': ['.md', '.markdown', '.mdown', '.mkd'],
              'text/plain': ['.txt'],
            },
          },
        ],
      });
      if (handle) {
        await readFileObject(await handle.getFile(), handle);
      }
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  el.fileInput.click();
});

el.fileInput.addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (file) {
    await readFileObject(file);
  }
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
  if (event.dataTransfer?.types?.includes('Files')) {
    event.preventDefault();
  }
});

window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) {
    el.dropOverlay.hidden = true;
  }
});

window.addEventListener('drop', async (event) => {
  event.preventDefault();
  dragDepth = 0;
  el.dropOverlay.hidden = true;
  const file = event.dataTransfer?.files?.[0];
  if (file) {
    await readFileObject(file);
  }
});

if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async (launchParams) => {
    if (!launchParams.files?.length) return;
    const handle = launchParams.files[0];
    const file = await handle.getFile();
    await readFileObject(file);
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
  const title = el.pasteTitleInput.value.trim() || 'Pasted-Note.md';
  renderDocument(title, text);
  el.pasteDialog.close();
});

// --- Code Copy Delegation ---

el.output.addEventListener('click', async (event) => {
  const btn = event.target.closest('.copy-code-btn');
  if (!btn) return;
  const block = btn.closest('.code-block');
  const codeEl = block?.querySelector('pre code');
  if (!codeEl) return;
  try {
    await navigator.clipboard.writeText(codeEl.textContent || '');
    const orig = btn.textContent;
    btn.textContent = 'Copied';
    setTimeout(() => {
      btn.textContent = orig;
    }, 1400);
  } catch {}
});

// --- Reading Preferences ---

const FONT_STACKS = {
  sans: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif',
  serif: 'New York, Iowan Old Style, Georgia, Cambria, "Times New Roman", serif',
  mono: 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Monaco, Consolas, monospace',
};

const WIDTH_VALUES = {
  narrow: '58ch',
  medium: '72ch',
  wide: '92ch',
};

let prefs = { font: 'sans', size: 17, width: 'medium' };
try {
  const savedPrefs = JSON.parse(localStorage.getItem(STORAGE_KEYS.PREFS) || 'null');
  if (savedPrefs && typeof savedPrefs === 'object') {
    prefs = { ...prefs, ...savedPrefs };
  }
} catch {}

function applyPrefs() {
  const root = document.documentElement;
  root.style.setProperty('--reader-font', FONT_STACKS[prefs.font] || FONT_STACKS.sans);
  root.style.setProperty('--reader-size', `${prefs.size}px`);
  root.style.setProperty('--reader-width', WIDTH_VALUES[prefs.width] || WIDTH_VALUES.medium);
  el.fontSizeValue.textContent = `${prefs.size}px`;

  for (const btn of el.settingsBar.querySelectorAll('[data-font]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.font === prefs.font));
  }
  for (const btn of el.settingsBar.querySelectorAll('[data-width]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.width === prefs.width));
  }
  try {
    localStorage.setItem(STORAGE_KEYS.PREFS, JSON.stringify(prefs));
  } catch {}
}

el.settingsToggleBtn.addEventListener('click', () => {
  const isHidden = el.settingsBar.hidden;
  el.settingsBar.hidden = !isHidden;
  el.settingsToggleBtn.setAttribute('aria-expanded', String(isHidden));
});

el.settingsBar.addEventListener('click', (event) => {
  const fontBtn = event.target.closest('[data-font]');
  if (fontBtn) {
    prefs.font = fontBtn.dataset.font;
    applyPrefs();
    return;
  }
  const widthBtn = event.target.closest('[data-width]');
  if (widthBtn) {
    prefs.width = widthBtn.dataset.width;
    applyPrefs();
  }
});

el.fontDec.addEventListener('click', () => {
  prefs.size = Math.max(13, prefs.size - 1);
  applyPrefs();
});

el.fontInc.addEventListener('click', () => {
  prefs.size = Math.min(26, prefs.size + 1);
  applyPrefs();
});

// --- Two-state Dark Mode Toggle (modern-web-guidance: dark-mode-toggle) ---

const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
const darkMedia = window.matchMedia('(prefers-color-scheme: dark)');

function getSystemScheme() {
  return darkMedia.matches ? 'dark' : 'light';
}

function getRenderedScheme() {
  const content = colorSchemeMeta.content;
  if (content === 'light' || content === 'dark') return content;
  return getSystemScheme();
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
    colorSchemeMeta.content = val === 'light' || val === 'dark' ? val : 'light dark';
  }
});

// --- Swipeable Navigation Drawer (modern-web-guidance: navigation-drawer) ---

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

function onDrawerOpened() {
  el.drawerOpen.setAttribute('aria-expanded', 'true');
}

function onDrawerClosed() {
  if (el.drawer.open) {
    el.drawer.close();
  }
  el.drawerOpen.setAttribute('aria-expanded', 'false');
}

const visibleThreshold = 1 / Math.max(1, window.innerWidth);
const drawerObserver = new IntersectionObserver(
  (entries) => {
    const entry = entries.at(-1);
    if (!entry) return;
    if (entry.intersectionRatio < visibleThreshold) onDrawerClosed();
    if (entry.intersectionRatio === 1) onDrawerOpened();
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

// --- Service Worker ---

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// --- Boot ---

applyPrefs();
renderRecentFiles();
const recent = loadRecentFiles();
if (recent.length > 0) {
  renderDocument(recent[0].name, recent[0].content, { saveRecent: false });
} else {
  renderDocument('Welcome.md', WELCOME_MARKDOWN, { saveRecent: false });
}
