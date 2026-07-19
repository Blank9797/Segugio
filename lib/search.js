// Ricerca web senza API key con catena di motori: Brave Search (primario,
// server-rendered e stabile) → DuckDuckGo HTML → DuckDuckGo Lite → Wikipedia.
// Difese anti-blocco: intervallo minimo tra richieste allo stesso motore,
// pausa su errore duro (con rispetto del Retry-After sul 429) e cache su
// disco delle ricerche recenti, così le nuove edizioni non ri-consumano quota.
import { load } from 'cheerio';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FILE_CACHE = path.join(__dirname, '..', 'data', 'cache-ricerca.json');
const CACHE_TTL = 24 * 3600_000;

let cache = null;
function caricaCache() {
  if (cache) return cache;
  try { cache = JSON.parse(fs.readFileSync(FILE_CACHE, 'utf8')); } catch { cache = {}; }
  return cache;
}
function salvaCache() {
  try {
    const adesso = Date.now();
    for (const k of Object.keys(cache)) if (adesso - cache[k].t > CACHE_TTL) delete cache[k];
    fs.writeFileSync(FILE_CACHE, JSON.stringify(cache));
  } catch { /* la cache è solo un'ottimizzazione */ }
}

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

class ErroreMotore extends Error {
  constructor(msg, pausaMs) { super(msg); this.pausaMs = pausaMs; }
}

async function scarica(url, signal) {
  const r = await fetch(url, {
    headers: {
      'User-Agent': UA,
      'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8',
      Accept: 'text/html,application/xhtml+xml',
    },
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12000)]) : AbortSignal.timeout(12000),
  });
  if (r.status === 429) {
    const dopo = parseInt(r.headers.get('retry-after'), 10);
    throw new ErroreMotore('HTTP 429 (rate limit)', Number.isFinite(dopo) ? (dopo + 5) * 1000 : 10 * 60_000);
  }
  if (!r.ok) throw new ErroreMotore(`HTTP ${r.status}`);
  return r.text();
}

function decodificaUddg(href) {
  try {
    const u = new URL(href, 'https://duckduckgo.com');
    const uddg = u.searchParams.get('uddg');
    if (uddg) return decodeURIComponent(uddg);
    if (/^https?:\/\//.test(href) && !u.hostname.includes('duckduckgo')) return href;
    return null;
  } catch { return null; }
}

/* ---------- motori ---------- */

async function cercaBrave(query, signal) {
  const html = await scarica(`https://search.brave.com/search?q=${encodeURIComponent(query)}&source=web`, signal);
  const $ = load(html);
  const risultati = [];
  $('div.snippet[data-type="web"]').each((_, el) => {
    const $el = $(el);
    const a = $el.find('a[href^="http"]').first();
    const url = a.attr('href');
    if (!url) return;
    const titolo = $el.find('.title').first().text().trim() || a.text().replace(/\s+/g, ' ').trim().slice(0, 100);
    let snippet = $el.find('.snippet-description, .snippet-content, .generated-snippet').first().text().trim();
    if (!snippet) snippet = $el.text().replace(/\s+/g, ' ').trim().slice(0, 220);
    risultati.push({ titolo, url, snippet: snippet.slice(0, 250) });
  });
  return risultati;
}

async function cercaDdgHtml(query, signal) {
  const html = await scarica(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}&kl=it-it`, signal);
  const $ = load(html);
  const risultati = [];
  $('.result').each((_, el) => {
    const $el = $(el);
    if ($el.hasClass('result--ad') || $el.find('.badge--ad').length) return;
    const a = $el.find('a.result__a').first();
    const url = decodificaUddg(a.attr('href') || '');
    if (!url) return;
    risultati.push({
      titolo: a.text().trim(),
      url,
      snippet: $el.find('.result__snippet').text().trim().slice(0, 250),
    });
  });
  return risultati;
}

async function cercaDdgLite(query, signal) {
  const html = await scarica(`https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}&kl=it-it`, signal);
  const $ = load(html);
  const risultati = [];
  $('a.result-link, a[rel="nofollow"]').each((_, el) => {
    const a = $(el);
    const url = decodificaUddg(a.attr('href') || '');
    if (!url) return;
    const snippet = a.closest('tr').next('tr').find('.result-snippet').text().trim().slice(0, 250);
    risultati.push({ titolo: a.text().trim(), url, snippet });
  });
  return risultati;
}

// Rete di sicurezza enciclopedica: API JSON ufficiale con ricerca full-text.
async function cercaWikipedia(query, signal) {
  const pulita = query.replace(/["'']/g, '').slice(0, 120);
  const risultati = [];
  for (const lingua of ['it', 'en']) {
    try {
      const r = await fetch(
        `https://${lingua}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(pulita)}&srlimit=4&format=json&utf8=1`,
        { headers: { 'User-Agent': 'Segugio/1.0 (ricerca personale)' }, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000) },
      );
      if (!r.ok) continue;
      const d = await r.json();
      for (const v of d?.query?.search || []) {
        risultati.push({
          titolo: v.title,
          url: `https://${lingua}.wikipedia.org/wiki/${encodeURIComponent(v.title.replace(/ /g, '_'))}`,
          snippet: String(v.snippet || 'Voce di Wikipedia').replace(/<[^>]+>/g, '').slice(0, 250),
        });
      }
    } catch { /* prova la lingua successiva */ }
  }
  return risultati;
}

/* ---------- catena ---------- */

const MOTORI = [
  { nome: 'brave', esegui: cercaBrave, intervallo: 4000 },
  { nome: 'duckduckgo', esegui: cercaDdgHtml, intervallo: 3000 },
  { nome: 'ddg-lite', esegui: cercaDdgLite, intervallo: 3000 },
  { nome: 'wikipedia', esegui: cercaWikipedia, intervallo: 400 },
];
const inPausa = new Map();        // nome motore → riprova dopo questo timestamp
const ultimaChiamata = new Map(); // nome motore → timestamp ultima richiesta
const PAUSA_MS = 4 * 60_000;

async function conRitmo(m, fn) {
  const attesa = (ultimaChiamata.get(m.nome) || 0) + m.intervallo - Date.now();
  if (attesa > 0) await new Promise(r => setTimeout(r, attesa));
  ultimaChiamata.set(m.nome, Date.now());
  return fn();
}

const ESCLUSI = /duckduckgo\.com|youtube\.com|facebook\.com|instagram\.com|tiktok\.com|(^|\.)x\.com|twitter\.com|pinterest\./i;

// Domini che di norma servono solo JavaScript o respingono gli scraper:
// non vengono esclusi, ma retrocessi in fondo alla lista dei candidati.
export const OSTICI = /tradingview\.com|investing\.com|bloomberg\.com|statista\.com|ft\.com|wsj\.com|nytimes\.com|linkedin\.com|reddit\.com|quora\.com|researchgate\.net|scribd\.com|academia\.edu/i;

function filtra(risultati) {
  const visti = new Set();
  return (risultati || []).filter(r => {
    if (!r.titolo || !r.url) return false;
    if (ESCLUSI.test(r.url)) return false;
    if (/\.(pdf|jpg|png|gif|zip|mp4)(\?|$)/i.test(r.url)) return false;
    const chiave = r.url.replace(/[#?].*$/, '').replace(/\/$/, '');
    if (visti.has(chiave)) return false;
    visti.add(chiave);
    return true;
  }).slice(0, 10);
}

// Restituisce un array di {titolo, url, snippet} con proprietà extra `motore`.
// Pausa un motore SOLO su errore duro (HTTP/timeout): un parse vuoto può
// dipendere dalla query, non dal motore, e non deve azzoppare la catena.
export async function cerca(query, signal) {
  const chiaveCache = query.trim().toLowerCase();
  const c = caricaCache()[chiaveCache];
  if (c && Date.now() - c.t < CACHE_TTL && c.risultati?.length) {
    const r = [...c.risultati];
    r.motore = `${c.motore}, cache`;
    return r;
  }

  for (const m of MOTORI) {
    if ((inPausa.get(m.nome) || 0) > Date.now()) continue;
    try {
      const grezzi = await conRitmo(m, () => m.esegui(query, signal));
      const buoni = filtra(grezzi);
      if (buoni.length > 0) {
        cache[chiaveCache] = { t: Date.now(), motore: m.nome, risultati: [...buoni] };
        salvaCache();
        buoni.motore = m.nome;
        return buoni;
      }
      console.log(`[ricerca] ${m.nome}: 0 risultati per “${query}”`);
    } catch (e) {
      if (signal?.aborted) throw e;
      const pausa = e.pausaMs || PAUSA_MS;
      console.log(`[ricerca] ${m.nome} in pausa ${Math.round(pausa / 60000)} min: ${e.message}`);
      if (m.nome !== 'wikipedia') inPausa.set(m.nome, Date.now() + pausa);
    }
  }
  const vuoto = [];
  vuoto.motore = null;
  return vuoto;
}
