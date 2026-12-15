/**
 * Lightweight, zero-dependency GitHub-Flavored Markdown parser.
 * Produces clean semantic HTML and extracts a Table of Contents.
 */

const SAFE_URL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);

export function isSafeUrl(url) {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('#') || trimmed.startsWith('/') || trimmed.startsWith('./') || trimmed.startsWith('../')) {
    return true;
  }
  try {
    const parsed = new URL(trimmed, 'https://example.invalid');
    return SAFE_URL_PROTOCOLS.has(parsed.protocol);
  } catch {
    return false;
  }
}

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function slugify(text, seen) {
  const base = text
    .toLowerCase()
    .replace(/<[^>]*>/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-') || 'section';

  const count = seen.get(base) || 0;
  seen.set(base, count + 1);
  return count === 0 ? base : `${base}-${count}`;
}

function parseInline(text) {
  const codeSpans = [];
  // Protect inline code spans first
  let processed = text.replace(/(`+)([\s\S]*?)\1/g, (_, ticks, code) => {
    const idx = codeSpans.length;
    const trimmed = code.startsWith(' ') && code.endsWith(' ') && code.trim().length > 0
      ? code.slice(1, -1)
      : code;
    codeSpans.push(`<code>${escapeHtml(trimmed)}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  // Escape remaining raw HTML characters so user markdown text is safe
  processed = escapeHtml(processed);

  // Images: ![alt](url "title")
  processed = processed.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g, (_, alt, url, title) => {
    if (!isSafeUrl(url)) return escapeHtml(alt);
    const titleAttr = title ? ` title="${title}"` : '';
    return `<img src="${escapeHtml(url)}" alt="${alt}"${titleAttr} loading="lazy">`;
  });

  // Links: [text](url "title")
  processed = processed.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g, (_, label, url, title) => {
    if (!isSafeUrl(url)) return label;
    const titleAttr = title ? ` title="${title}"` : '';
    const isExternal = /^https?:\/\//i.test(url);
    const relAttr = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
    return `<a href="${escapeHtml(url)}"${titleAttr}${relAttr}>${label}</a>`;
  });

  // Bold & Italic
  processed = processed.replace(/\*\*\*([\s\S]+?)\*\*\*/g, '<strong><em>$1</em></strong>');
  processed = processed.replace(/___([\s\S]+?)___/g, '<strong><em>$1</em></strong>');
  processed = processed.replace(/\*\*([\s\S]+?)\*\*/g, '<strong>$1</strong>');
  processed = processed.replace(/__([\s\S]+?)__/g, '<strong>$1</strong>');
  processed = processed.replace(/(^|[^\w])\*([^\s*](?:[\s\S]*?[^\s*])?)\*(?!\w)/g, '$1<em>$2</em>');
  processed = processed.replace(/(^|[^\w])_([^\s_](?:[\s\S]*?[^\s_])?)_(?!\w)/g, '$1<em>$2</em>');

  // Strikethrough & Highlight
  processed = processed.replace(/~~([\s\S]+?)~~/g, '<del>$1</del>');
  processed = processed.replace(/==([\s\S]+?)==/g, '<mark>$1</mark>');

  // Hard line breaks (two spaces or backslash at end of line)
  processed = processed.replace(/ {2,}\n/g, '<br>\n').replace(/\\\n/g, '<br>\n');

  // Restore inline code spans
  processed = processed.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeSpans[Number(idx)]);

  return processed;
}

function splitTableRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  const cells = [];
  let current = '';
  let escaped = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (escaped) {
      current += ch;
      escaped = false;
    } else if (ch === '\\') {
      escaped = true;
    } else if (ch === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseTableAlignments(separatorLine) {
  const cells = splitTableRow(separatorLine);
  if (cells.length === 0) return null;
  const aligns = [];
  for (const cell of cells) {
    if (!/^:?-{3,}:?$/.test(cell)) return null;
    if (cell.startsWith(':') && cell.endsWith(':')) aligns.push('center');
    else if (cell.endsWith(':')) aligns.push('right');
    else if (cell.startsWith(':')) aligns.push('left');
    else aligns.push('');
  }
  return aligns;
}

function extractFrontmatter(src) {
  const match = src.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return { frontmatter: null, body: src };
  const lines = match[1].split(/\r?\n/);
  const meta = {};
  for (const line of lines) {
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.+)$/);
    if (kv) {
      meta[kv[1].trim()] = kv[2].trim().replace(/^["']|["']$/g, '');
    }
  }
  return {
    frontmatter: Object.keys(meta).length ? meta : null,
    body: src.slice(match[0].length),
  };
}

export function parseMarkdown(markdownText) {
  const normalized = String(markdownText || '').replace(/\r\n?/g, '\n');
  const { frontmatter, body } = extractFrontmatter(normalized);
  const lines = body.split('\n');
  const headings = [];
  const seenSlugs = new Map();
  const out = [];

  if (frontmatter) {
    const entries = Object.entries(frontmatter)
      .map(([k, v]) => `<span class="fm-item"><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</span>`)
      .join('');
    out.push(`<div class="frontmatter">${entries}</div>`);
  }

  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Blank line
    if (/^\s*$/.test(line)) {
      i++;
      continue;
    }

    // Fenced code block (``` or ~~~)
    const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fenceMatch) {
      const fenceChar = fenceMatch[1][0];
      const fenceLen = fenceMatch[1].length;
      const lang = fenceMatch[2].trim().split(/\s+/)[0] || '';
      const codeLines = [];
      i++;
      while (i < lines.length) {
        const closeRe = new RegExp(`^ {0,3}${fenceChar}{${fenceLen},}\\s*$`);
        if (closeRe.test(lines[i])) {
          i++;
          break;
        }
        codeLines.push(lines[i]);
        i++;
      }
      const langLabel = lang ? `<span class="code-lang">${escapeHtml(lang)}</span>` : '<span class="code-lang">text</span>';
      const codeHtml = escapeHtml(codeLines.join('\n'));
      out.push(
        `<div class="code-block">` +
          `<div class="code-header">${langLabel}<button type="button" class="copy-code-btn">Copy</button></div>` +
          `<pre><code>${codeHtml}</code></pre>` +
        `</div>`
      );
      continue;
    }

    // ATX Heading (# ... ######)
    const headingMatch = line.match(/^ {0,3}(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const rawText = headingMatch[2];
      const plainText = rawText.replace(/`([^`]+)`/g, '$1').replace(/[*_~]/g, '');
      const id = slugify(plainText, seenSlugs);
      headings.push({ level, text: plainText, id });
      out.push(`<h${level} id="${id}">${parseInline(rawText)}</h${level}>`);
      i++;
      continue;
    }

    // Horizontal rule
    if (/^ {0,3}(?:(\*\s*){3,}|(-\s*){3,}|(_\s*){3,})$/.test(line)) {
      out.push('<hr>');
      i++;
      continue;
    }

    // Blockquote
    if (/^ {0,3}>\s?/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && (/^ {0,3}>\s?/.test(lines[i]) || (!/^\s*$/.test(lines[i]) && quoteLines.length > 0 && !/^ {0,3}(#{1,6}\s|```|~~~|[-*+]\s|\d+\.\s)/.test(lines[i])))) {
        quoteLines.push(lines[i].replace(/^ {0,3}>\s?/, ''));
        i++;
      }
      const inner = parseMarkdown(quoteLines.join('\n'));
      out.push(`<blockquote>${inner.html}</blockquote>`);
      continue;
    }

    // GFM Table
    if (i + 1 < lines.length && line.includes('|')) {
      const aligns = parseTableAlignments(lines[i + 1]);
      if (aligns) {
        const headerCells = splitTableRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].includes('|') && !/^\s*$/.test(lines[i])) {
          rows.push(splitTableRow(lines[i]));
          i++;
        }
        const ths = aligns
          .map((align, idx) => {
            const style = align ? ` style="text-align:${align}"` : '';
            return `<th${style}>${parseInline(headerCells[idx] || '')}</th>`;
          })
          .join('');
        const trs = rows
          .map((row) => {
            const tds = aligns
              .map((align, idx) => {
                const style = align ? ` style="text-align:${align}"` : '';
                return `<td${style}>${parseInline(row[idx] || '')}</td>`;
              })
              .join('');
            return `<tr>${tds}</tr>`;
          })
          .join('');
        out.push(`<div class="table-wrap"><table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`);
        continue;
      }
    }

    // Lists (unordered / ordered / task lists)
    const ulMatch = line.match(/^ {0,3}([-*+])\s+(.*)$/);
    const olMatch = line.match(/^ {0,3}(\d+)\.\s+(.*)$/);
    if (ulMatch || olMatch) {
      const isOrdered = Boolean(olMatch);
      const tag = isOrdered ? 'ol' : 'ul';
      const startAttr = isOrdered && olMatch[1] !== '1' ? ` start="${olMatch[1]}"` : '';
      const items = [];
      const itemPattern = isOrdered ? /^ {0,3}\d+\.\s+(.*)$/ : /^ {0,3}[-*+]\s+(.*)$/;

      while (i < lines.length) {
        const m = lines[i].match(itemPattern);
        if (!m) break;
        let itemText = m[1];
        i++;
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !lines[i].match(/^ {0,3}([-*+]|\d+\.)\s+/)) {
          itemText += ' ' + lines[i].trim();
          i++;
        }
        const taskMatch = !isOrdered ? itemText.match(/^\[([ xX])\]\s+(.*)$/) : null;
        if (taskMatch) {
          const checked = taskMatch[1].toLowerCase() === 'x' ? ' checked' : '';
          items.push(`<li class="task-item"><input type="checkbox" disabled${checked}> <span>${parseInline(taskMatch[2])}</span></li>`);
        } else {
          items.push(`<li>${parseInline(itemText)}</li>`);
        }
      }
      out.push(`<${tag}${startAttr}>${items.join('')}</${tag}>`);
      continue;
    }

    // Paragraph (also supports Setext heading === or --- on next line)
    if (i + 1 < lines.length && /^ {0,3}(=+|-+)\s*$/.test(lines[i + 1])) {
      const level = lines[i + 1].trim().startsWith('=') ? 1 : 2;
      const rawText = line.trim();
      const plainText = rawText.replace(/`([^`]+)`/g, '$1').replace(/[*_~]/g, '');
      const id = slugify(plainText, seenSlugs);
      headings.push({ level, text: plainText, id });
      out.push(`<h${level} id="${id}">${parseInline(rawText)}</h${level}>`);
      i += 2;
      continue;
    }

    const paraLines = [];
    while (
      i < lines.length &&
      !/^\s*$/.test(lines[i]) &&
      !/^ {0,3}(#{1,6}\s|```|~~~|>\s?|[-*+]\s|\d+\.\s|(?:(\*\s*){3,}|(-\s*){3,}|(_\s*){3,})$)/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    out.push(`<p>${parseInline(paraLines.join('\n'))}</p>`);
  }

  const words = body.trim() ? body.trim().split(/\s+/).length : 0;
  const readingMinutes = Math.max(1, Math.ceil(words / 220));

  return {
    html: out.join('\n'),
    headings,
    stats: { words, readingMinutes },
    frontmatter,
  };
}
