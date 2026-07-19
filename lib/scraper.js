// Scarica una pagina ed estrae titolo, testo utile, immagini e data di
// pubblicazione. Se il sito respinge (403) o serve solo JavaScript, riprova
// con User-Agent da crawler e poi con l'eventuale versione AMP.
import { load } from 'cheerio';

const UA_BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const UA_CRAWLER = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
const MAX_BYTE = 2_500_000;

function decodifica(buf, contentType, htmlIniziale) {
  let charset = /charset=([\w-]+)/i.exec(contentType || '')?.[1];
  if (!charset) charset = /<meta[^>]+charset=["']?([\w-]+)/i.exec(htmlIniziale || '')?.[1];
  try {
    return new TextDecoder(charset || 'utf-8', { fatal: false }).decode(buf);
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(buf);
  }
}

async function scaricaGrezza(url, signal, userAgent) {
  const r = await fetch(url, {
    headers: {
      'User-Agent': userAgent,
      'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
    redirect: 'follow',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(18000)]) : AbortSignal.timeout(18000),
  });
  if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.stato = r.status; throw e; }
  const tipo = r.headers.get('content-type') || '';
  if (tipo && !/text\/html|application\/xhtml/i.test(tipo)) throw new Error(`contenuto non HTML (${tipo.split(';')[0]})`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_BYTE) throw new Error('pagina troppo grande');
  const anteprima = buf.subarray(0, 2048).toString('latin1');
  return decodifica(buf, tipo, anteprima);
}

// Scarica una pagina con la UA da browser (usata anche dalla verifica bibliografia).
export function scaricaPagina(url, signal) {
  return scaricaGrezza(url, signal, UA_BROWSER);
}

function assoluto(src, base) {
  try {
    const u = new URL(src, base);
    return /^https?:$/.test(u.protocol) ? u.href : null;
  } catch { return null; }
}

function estraiImmagini($, baseUrl) {
  const viste = new Set();
  const immagini = [];
  const scarta = /logo|icon|sprite|avatar|badge|placeholder|pixel|spacer|banner|button|\.svg(\?|$)/i;

  const aggiungi = (src, alt, peso) => {
    const url = assoluto(src, baseUrl);
    if (!url || url.startsWith('data:') || scarta.test(url)) return;
    const chiave = url.replace(/[#?].*$/, '');
    if (viste.has(chiave)) return;
    viste.add(chiave);
    immagini.push({ src: url, alt: (alt || '').trim().slice(0, 180), peso });
  };

  const og = $('meta[property="og:image"]').attr('content') || $('meta[name="twitter:image"]').attr('content');
  if (og) aggiungi(og, $('meta[property="og:image:alt"]').attr('content') || '', 100);

  $('article img, main img, figure img, .content img, body img').each((_, el) => {
    if (immagini.length >= 14) return false;
    const $el = $(el);
    const src = $el.attr('src') || $el.attr('data-src') || $el.attr('data-lazy-src')
      || ($el.attr('srcset') || $el.attr('data-srcset') || '').split(/\s+/)[0];
    if (!src) return;
    const w = parseInt($el.attr('width'), 10);
    const h = parseInt($el.attr('height'), 10);
    if ((w && w < 180) || (h && h < 120)) return; // icone e miniature
    const didascalia = $el.attr('alt') || $el.closest('figure').find('figcaption').text();
    aggiungi(src, didascalia, (w || 0) * (h || 0) || 10);
  });

  return immagini.sort((a, b) => b.peso - a.peso).slice(0, 8).map(({ src, alt }) => ({ src, alt }));
}

function estraiData($) {
  const candidate = [
    $('meta[property="article:published_time"]').attr('content'),
    $('meta[name="date"]').attr('content'),
    $('meta[itemprop="datePublished"]').attr('content'),
    $('time[datetime]').first().attr('datetime'),
    $('meta[property="og:updated_time"]').attr('content'),
  ];
  for (const c of candidate) {
    if (!c) continue;
    const d = new Date(c);
    if (!isNaN(d) && d.getFullYear() > 1990 && d.getTime() < Date.now() + 86400000) {
      return d.toISOString().slice(0, 10);
    }
  }
  return null;
}

export function estraiTesto(html, maxChar = 8000, baseUrl = 'https://esempio.it/') {
  const $ = load(html);
  const titolo = ($('meta[property="og:title"]').attr('content') || $('h1').first().text() || $('title').text() || '').trim().slice(0, 200);
  const descrizione = ($('meta[name="description"]').attr('content') || $('meta[property="og:description"]').attr('content') || '').trim().slice(0, 300);
  const ampUrl = $('link[rel="amphtml"]').attr('href') || null;
  const dataPub = estraiData($);
  const immagini = estraiImmagini($, baseUrl);

  $('script, style, noscript, svg, iframe, form, nav, footer, header, aside, [role="navigation"], [role="banner"], [aria-hidden="true"], .cookie, .banner, .menu, .sidebar, .comments, .advert, .ads').remove();

  const radice = $('article').first().length ? $('article').first()
    : $('main').first().length ? $('main').first()
    : $('[role="main"]').first().length ? $('[role="main"]').first()
    : $('body');

  const blocchi = [];
  radice.find('h1, h2, h3, h4, p, li, td, th, blockquote, figcaption').each((_, el) => {
    const tag = el.tagName?.toLowerCase();
    let t = $(el).clone().children('ul,ol,table,div').remove().end().text().replace(/\s+/g, ' ').trim();
    if (!t || t.length < 3) return;
    if (/^(cookie|accetta|iscriviti alla newsletter|condividi su)/i.test(t)) return;
    if (/^h[1-4]$/.test(tag)) t = `\n## ${t}`;
    else if (tag === 'li') t = `• ${t}`;
    else if (tag === 'blockquote') t = `> ${t}`;
    blocchi.push(t);
  });

  let testo = blocchi.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (testo.length < 200) testo = radice.text().replace(/\s+/g, ' ').trim();
  if (testo.length > maxChar) testo = testo.slice(0, maxChar) + '…';
  return { titolo, descrizione, testo, immagini, data_pub: dataPub, ampUrl };
}

// Raccolta con strategie in cascata: browser → crawler → AMP.
export async function raccogli(url, signal, maxChar) {
  // la versione old.reddit.com è server-rendered, quella moderna è solo JavaScript
  url = url.replace(/^https?:\/\/(www\.)?reddit\.com\//, 'https://old.reddit.com/');
  const tentativi = [];
  let ampProvato = null;

  const prova = async (u, ua, nota) => {
    const html = await scaricaGrezza(u, signal, ua);
    const r = estraiTesto(html, maxChar, u);
    if (r.ampUrl && !ampProvato) ampProvato = assoluto(r.ampUrl, u);
    if (r.testo.length < 400) throw new Error('testo insufficiente (pagina vuota o resa via JavaScript)');
    return { ...r, strategia: nota, html };
  };

  try {
    return await prova(url, UA_BROWSER, 'diretta');
  } catch (e) {
    if (signal?.aborted) throw e;
    tentativi.push(e.message);
  }
  try {
    return await prova(url, UA_CRAWLER, 'crawler');
  } catch (e) {
    if (signal?.aborted) throw e;
    tentativi.push(`crawler: ${e.message}`);
  }
  if (ampProvato && ampProvato !== url) {
    try {
      return await prova(ampProvato, UA_BROWSER, 'amp');
    } catch (e) {
      if (signal?.aborted) throw e;
      tentativi.push(`amp: ${e.message}`);
    }
  }
  throw new Error(tentativi[0] || 'pagina non raggiungibile');
}
