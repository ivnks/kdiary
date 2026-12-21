// Безопасный показ HTML из e-klase (письма, задания, темы уроков).
// DOMParser не выполняет скрипты; затем дерево пересобирается по белому списку тегов.
// Ссылки не кликаются напрямую: адрес хранится в data-href и открывается через главный процесс.
const KEEP = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'HR', 'A', 'SUB', 'SUP', 'CODE', 'PRE']);
const BLOCK = new Set(['DIV', 'SECTION', 'ARTICLE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TABLE', 'TR', 'HEADER', 'FOOTER']);
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'svg', 'SVG', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'LINK', 'META', 'TITLE', 'HEAD', 'NOSCRIPT', 'TEMPLATE', 'IMG', 'VIDEO', 'AUDIO', 'CANVAS']);

export function sanitize(html) {
  const doc = new DOMParser().parseFromString(`<body>${String(html || '')}</body>`, 'text/html');
  const out = document.createElement('div');
  const walk = (src, dst) => {
    for (const n of [...src.childNodes]) {
      if (n.nodeType === 3) {
        const t = n.nodeValue;
        if (/^\s*_{10,}\s*$/.test(t)) { const hr = document.createElement('hr'); hr.className = 'quote-sep'; dst.appendChild(hr); }
        else dst.appendChild(document.createTextNode(t));
        continue;
      }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName.toUpperCase();
      if (DROP.has(tag)) continue;
      if (KEEP.has(tag)) {
        const el = document.createElement(tag === 'A' ? 'a' : tag.toLowerCase());
        if (tag === 'A') {
          const href = (n.getAttribute('href') || '').trim();
          if (/^https:\/\//i.test(href)) el.dataset.href = href;
          else if (href.startsWith('/')) el.dataset.eklase = href;
          el.setAttribute('role', 'link');
          el.tabIndex = 0;
        }
        walk(n, el);
        dst.appendChild(el);
      } else if (BLOCK.has(tag)) {
        const el = document.createElement('p');
        if (/^H\d$/.test(tag)) { const b = document.createElement('strong'); walk(n, b); el.appendChild(b); }
        else walk(n, el);
        if (n.className && /mail-history/.test(n.className)) el.className = 'quote';
        dst.appendChild(el);
      } else {
        walk(n, dst);   // span, font, label и т.п.: только содержимое
      }
    }
  };
  walk(doc.body, out);
  // пустые абзацы-«распорки»
  for (const p of [...out.querySelectorAll('p')]) if (!p.textContent.trim() && !p.querySelector('br,hr')) p.remove();
  return out.innerHTML;
}
