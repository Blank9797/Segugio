// Renderer Markdown → HTML condiviso tra client e server (export HTML).
// Gestisce: titoli, elenchi, tabelle, citazioni [n] → apici cliccabili.

export function esc(t) {
  return String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function mdInline(t) {
  t = esc(t);
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/(^|[\s(«])\*([^*\n]+)\*(?=[\s).,;:!?»]|$)/g, '$1<em>$2</em>');
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
  t = t.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a class="esterno" href="$2" target="_blank" rel="noopener">$1</a>');
  t = t.replace(/\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\]/g, (_, nn) =>
    nn.split(/\s*,\s*/).map(n => `<a class="cit" href="#fonte-${n}">${n}</a>`).join(''));
  return t;
}

export function mdAHtml(md) {
  const righe = String(md || '').replace(/\r/g, '').split('\n');
  const out = [];
  let i = 0;
  while (i < righe.length) {
    const r = righe[i];
    if (!r.trim()) { i++; continue; }
    // tabella
    if (r.trim().startsWith('|') && righe[i + 1] && /^\s*\|?[\s:|-]+\|?\s*$/.test(righe[i + 1]) && righe[i + 1].includes('-')) {
      const celle = s => s.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const testa = celle(r);
      i += 2;
      const corpo = [];
      while (i < righe.length && righe[i].trim().startsWith('|')) { corpo.push(celle(righe[i])); i++; }
      out.push('<div class="tabella-scroll"><table><thead><tr>'
        + testa.map(c => `<th>${mdInline(c)}</th>`).join('')
        + '</tr></thead><tbody>'
        + corpo.map(rr => '<tr>' + rr.map(c => `<td>${mdInline(c)}</td>`).join('') + '</tr>').join('')
        + '</tbody></table></div>');
      continue;
    }
    const h = /^(#{1,6})\s+(.*)/.exec(r);
    if (h) { const l = Math.min(h[1].length + 2, 5); out.push(`<h${l}>${mdInline(h[2])}</h${l}>`); i++; continue; }
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(r)) { i++; continue; }
    if (/^\s*>/.test(r)) {
      const b = [];
      while (i < righe.length && /^\s*>/.test(righe[i])) { b.push(righe[i].replace(/^\s*>\s?/, '')); i++; }
      out.push(`<blockquote>${mdInline(b.join(' '))}</blockquote>`);
      continue;
    }
    if (/^\s*[-*•]\s+/.test(r)) {
      const li = [];
      while (i < righe.length && /^\s*[-*•]\s+/.test(righe[i])) { li.push(righe[i].replace(/^\s*[-*•]\s+/, '')); i++; }
      out.push('<ul>' + li.map(x => `<li>${mdInline(x)}</li>`).join('') + '</ul>');
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(r)) {
      const li = [];
      while (i < righe.length && /^\s*\d+[.)]\s+/.test(righe[i])) { li.push(righe[i].replace(/^\s*\d+[.)]\s+/, '')); i++; }
      out.push('<ol>' + li.map(x => `<li>${mdInline(x)}</li>`).join('') + '</ol>');
      continue;
    }
    const p = [r];
    i++;
    while (i < righe.length && righe[i].trim() && !/^(\s*([-*•>#|]|\d+[.)])\s)/.test(righe[i]) && !righe[i].trim().startsWith('|')) {
      p.push(righe[i]); i++;
    }
    out.push(`<p>${mdInline(p.join(' '))}</p>`);
  }
  return out.join('\n');
}

// Testo semplice (per TTS e ricerca): markdown → testo pulito
export function mdATesto(md) {
  return String(md || '')
    .replace(/\|/g, ' ')
    .replace(/[#*`>_]/g, '')
    .replace(/\[(\d[\d,\s]*)\]/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}
