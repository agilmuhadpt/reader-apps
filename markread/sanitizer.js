/**
 * Safe HTML insertion helper following the native Sanitizer API pattern
 * with a strict offline DOMParser allowlist fallback for Safari / iOS.
 */

const ALLOWED_ELEMENTS = new Set([
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'br', 'hr', 'blockquote', 'pre', 'code',
  'strong', 'em', 'del', 'mark', 'span', 'div',
  'ul', 'ol', 'li', 'input',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'a', 'img', 'button',
]);

const ALLOWED_ATTRIBUTES = new Set([
  'id', 'class', 'href', 'src', 'alt', 'title',
  'target', 'rel', 'loading', 'type', 'disabled', 'checked',
  'start', 'style',
]);

const SAFE_URL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);

function isSafeAttributeUrl(value) {
  const trimmed = String(value || '').trim();
  if (!trimmed) return false;
  if (
    trimmed.startsWith('#') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('./') ||
    trimmed.startsWith('../')
  ) {
    return true;
  }
  try {
    const parsed = new URL(trimmed, 'https://example.invalid');
    return SAFE_URL_PROTOCOLS.has(parsed.protocol);
  } catch {
    return false;
  }
}

function sanitizeNodeTree(node) {
  const children = Array.from(node.childNodes);
  for (const child of children) {
    if (child.nodeType === Node.TEXT_NODE) {
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) {
      child.remove();
      continue;
    }

    const tag = child.tagName.toLowerCase();
    if (!ALLOWED_ELEMENTS.has(tag)) {
      // Match native Sanitizer default: remove disallowed elements with their content
      child.remove();
      continue;
    }

    // Filter attributes strictly
    for (const attr of Array.from(child.attributes)) {
      const name = attr.name.toLowerCase();
      if (!ALLOWED_ATTRIBUTES.has(name)) {
        child.removeAttribute(attr.name);
        continue;
      }
      if ((name === 'href' || name === 'src') && !isSafeAttributeUrl(attr.value)) {
        child.removeAttribute(attr.name);
        continue;
      }
      if (name === 'style') {
        // Only permit safe text-align styles generated for Markdown table columns
        const alignMatch = attr.value.match(/^\s*text-align\s*:\s*(left|center|right)\s*;?\s*$/i);
        if (alignMatch) {
          child.setAttribute('style', `text-align:${alignMatch[1].toLowerCase()}`);
        } else {
          child.removeAttribute('style');
        }
      }
      if (tag === 'input' && name === 'type' && attr.value.toLowerCase() !== 'checkbox') {
        child.setAttribute('type', 'checkbox');
      }
    }

    if (tag === 'input') {
      child.setAttribute('disabled', '');
    }

    sanitizeNodeTree(child);
  }
}

export function safeSetHTML(el, html) {
  const elements = Array.from(ALLOWED_ELEMENTS);
  const attributes = Array.from(ALLOWED_ATTRIBUTES);

  if ('setHTML' in Element.prototype) {
    el.setHTML(html, { sanitizer: { elements, attributes } });
    return;
  }

  // Fallback for Safari / iOS: parse into an isolated document and filter strictly
  const parser = new DOMParser();
  const doc = parser.parseFromString(String(html || ''), 'text/html');
  sanitizeNodeTree(doc.body);
  el.replaceChildren(...Array.from(doc.body.childNodes));
}
