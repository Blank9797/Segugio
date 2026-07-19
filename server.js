// SEGUGIO — intelligence locale: scraping multiagente con Ollama e report consultabili.
import express from 'express';
import os from 'os';
import fs from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import { execFile } from 'child_process';
import { fileURLToPath } from 'url';
import * as store from './lib/store.js';
import * as hub from './lib/events.js';
import * as ollama from './lib/ollama.js';
import * as agenti from './lib/agents.js';
import { scaricaPagina, estraiTesto } from './lib/scraper.js';
import { mdAHtml, mdATesto, esc } from './lib/markdown.js';
import { etichette, riempi } from './lib/etichette.js';

const LOCALE_REPORT = { italiano: 'it-IT', english: 'en-GB', japanese: 'ja-JP' };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 4870;
const DIR_DATI = path.join(__dirname, 'data');
const FILE_FEEDS = path.join(DIR_DATI, 'feeds.json');
const FILE_SORV = path.join(DIR_DATI, 'sorveglianze.json');
const DIR_PODCAST = path.join(DIR_DATI, 'podcast');

function leggiJsonFile(f, fallback) {
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fallback; }
}
function scriviJsonFile(f, dato) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(dato, null, 2));
}

const app = express();
app.use(express.json({ limit: '25mb' }));
app.use(express.static(path.join(__dirname, 'public')));
// modulo markdown condiviso con il client
app.get('/condivisi/markdown.js', (_req, res) => res.sendFile(path.join(__dirname, 'lib', 'markdown.js')));

function indirizzoLan() {
  for (const rete of Object.values(os.networkInterfaces())) {
    for (const i of rete || []) {
      if (i.family === 'IPv4' && !i.internal) return i.address;
    }
  }
  return null;
}

function mutaOccupata() {
  return agenti.inCorso.size > 0 || agenti.coda.length > 0;
}

/* ---------------- stato / salute ---------------- */
app.get('/api/salute', async (_req, res) => {
  const s = await ollama.salute();
  const lan = indirizzoLan();
  res.json({
    ollama: s.ok,
    modelli: s.modelli,
    predefinito: ollama.modelloPredefinito(s.modelli),
    profili: agenti.profili(),
    missione_in_corso: [...agenti.inCorso.keys()][0] || null,
    in_coda: agenti.coda.length,
    lan_url: lan ? `http://${lan}:${PORT}` : null,
  });
});

/* ---------------- missioni ---------------- */
app.get('/api/missioni', (_req, res) => res.json(store.elenca()));

app.get('/api/missioni/:id', (req, res) => {
  const m = store.carica(req.params.id);
  if (!m) return res.status(404).json({ errore: 'missione non trovata' });
  res.json(m);
});

// Estrae il testo dalle fonti locali caricate (testo diretto o PDF base64).
async function preparaFontiLocali(lista) {
  const pronte = [];
  for (const f of (lista || []).slice(0, 6)) {
    if (f?.testo) {
      pronte.push({ nome: f.nome, testo: String(f.testo) });
    } else if (f?.pdf_base64) {
      try {
        const { default: pdf } = await import('pdf-parse');
        const dati = await pdf(Buffer.from(f.pdf_base64, 'base64'));
        pronte.push({ nome: f.nome, testo: dati.text || '' });
      } catch (e) {
        console.log(`[fonti locali] PDF “${f.nome}” non leggibile: ${e.message}`);
      }
    }
  }
  return pronte;
}

async function avviaMissione(corpo) {
  let { argomento, note, urls, profondita, stile, lingua, modello, modello_redazione, modelli_agenti, da, gemella, aereo, oscura_pii, fonti_locali, feeds, cartella } = corpo || {};

  // nuova edizione (da) o dossier gemello con altro modello (da + gemella)
  let parent_id = null;
  let gemella_di = null;
  if (da) {
    const genitore = store.carica(da);
    if (!genitore?.report) return { errore: { codice: 404, msg: 'dossier di partenza non trovato' } };
    if (gemella) gemella_di = genitore.id;
    else parent_id = genitore.id;
    argomento = argomento || genitore.argomento;
    note = note ?? genitore.note;
    urls = urls ?? (genitore.urls_utente || []).join('\n');
    profondita = profondita || genitore.profondita;
    stile = stile || genitore.stile;
    lingua = lingua || genitore.lingua;
    modello = modello || genitore.modello;
    modello_redazione = modello_redazione ?? genitore.modello_redazione;
    cartella = cartella ?? genitore.cartella;
  }

  if (!argomento || argomento.trim().length < 5) {
    return { errore: { codice: 400, msg: 'Descrivi l’argomento con almeno 5 caratteri.' } };
  }
  const salute = await ollama.salute();
  if (!salute.ok) {
    return { errore: { codice: 503, msg: 'Ollama non risponde. Avvialo con “ollama serve” e riprova.' } };
  }
  const scelto = modello && salute.modelli.includes(modello) ? modello : ollama.modelloPredefinito(salute.modelli);
  if (!scelto) {
    return { errore: { codice: 503, msg: 'Nessun modello installato. Esegui ad esempio: ollama pull gemma3:4b' } };
  }
  const redazione = modello_redazione && salute.modelli.includes(modello_redazione) && modello_redazione !== scelto
    ? modello_redazione : null;
  const squadra = {};
  for (const [agente, mod] of Object.entries(modelli_agenti || {})) {
    if (mod && salute.modelli.includes(mod)) squadra[agente] = mod;
  }

  const urlLista = String(urls || '').split(/\s+/).filter(Boolean);
  const locali = await preparaFontiLocali(fonti_locali);
  const occupata = mutaOccupata();
  const m = agenti.creaMissione({
    argomento, note, urls: urlLista, profondita, stile, lingua,
    modello: scelto, modello_redazione: redazione,
    modelli_agenti: Object.keys(squadra).length ? squadra : null,
    parent_id, gemella_di, aereo, oscura_pii, fonti_locali: locali, feeds, cartella,
    stato: occupata ? 'in_coda' : 'in_corso',
  });
  if (occupata) {
    agenti.accoda(m.id);
    return { id: m.id, in_coda: true, posizione: agenti.coda.length };
  }
  agenti.eseguiMissione(m.id);
  return { id: m.id };
}

app.post('/api/missioni', async (req, res) => {
  const esito = await avviaMissione(req.body);
  if (esito.errore) return res.status(esito.errore.codice).json({ errore: esito.errore.msg });
  res.status(201).json(esito);
});

// Coda notturna: più argomenti in un colpo solo, uno per riga.
app.post('/api/missioni/batch', async (req, res) => {
  const { argomenti, ...opzioni } = req.body || {};
  const lista = (argomenti || []).map(a => String(a).trim()).filter(a => a.length >= 5).slice(0, 12);
  if (lista.length === 0) return res.status(400).json({ errore: 'Nessun argomento valido (uno per riga, almeno 5 caratteri).' });
  const esiti = [];
  for (const argomento of lista) {
    const e = await avviaMissione({ ...opzioni, argomento });
    if (e.errore) return res.status(e.errore.codice).json({ errore: e.errore.msg, accodate: esiti });
    esiti.push(e);
  }
  res.status(201).json({ missioni: esiti });
});

// Cartella/etichetta di progetto.
app.patch('/api/missioni/:id', (req, res) => {
  const m = store.carica(req.params.id);
  if (!m) return res.status(404).json({ errore: 'missione non trovata' });
  if ('cartella' in (req.body || {})) m.cartella = String(req.body.cartella || '').trim().slice(0, 40) || null;
  store.salva(m);
  res.json({ ok: true, cartella: m.cartella });
});

app.post('/api/missioni/:id/stop', (req, res) => {
  const id = req.params.id;
  const ac = agenti.inCorso.get(id);
  if (ac) { ac.abort(); return res.json({ ok: true }); }
  if (agenti.rimuoviDaCoda(id)) {
    const m = store.carica(id);
    if (m) {
      m.stato = 'annullata';
      m.conclusa = new Date().toISOString();
      store.salva(m);
      hub.emetti(id, { tipo: 'fine', stato: 'annullata' });
    }
    return res.json({ ok: true });
  }
  res.status(404).json({ errore: 'missione non in esecuzione' });
});

app.delete('/api/missioni/:id', (req, res) => {
  if (agenti.inCorso.has(req.params.id)) {
    return res.status(409).json({ errore: 'fermala prima di eliminarla' });
  }
  agenti.rimuoviDaCoda(req.params.id);
  store.elimina(req.params.id);
  hub.pulisci(req.params.id);
  res.json({ ok: true });
});

/* ---------------- eventi live (SSE) ---------------- */
app.get('/api/missioni/:id/eventi', (req, res) => hub.iscrivi(req.params.id, res));

/* ---------------- chiedi al dossier ---------------- */
app.post('/api/missioni/:id/chiedi', async (req, res) => {
  const m = store.carica(req.params.id);
  if (!m?.report) return res.status(404).json({ errore: 'report non disponibile' });
  const domanda = String(req.body?.domanda || '').trim().slice(0, 400);
  if (domanda.length < 3) return res.status(400).json({ errore: 'Scrivi una domanda.' });
  if (mutaOccupata()) return res.status(409).json({ errore: 'La muta è a caccia su un’altra missione: riprova quando ha finito.' });
  try {
    const risposta = (await agenti.chiediAlDossier(m, domanda)).trim();
    m.domande = m.domande || [];
    m.domande.push({ t: new Date().toISOString(), domanda, risposta });
    if (m.domande.length > 40) m.domande.splice(0, m.domande.length - 40);
    store.salva(m);
    res.json({ risposta });
  } catch (e) {
    res.status(502).json({ errore: `Il modello non ha risposto: ${e.message}` });
  }
});

/* ---------------- export: registro di caccia (audit JSON) ---------------- */
app.get('/api/missioni/:id/registro', (req, res) => {
  const m = store.carica(req.params.id);
  if (!m) return res.status(404).json({ errore: 'missione non trovata' });
  const registro = {
    generato_da: 'Segugio',
    id: m.id,
    argomento: m.argomento,
    parametri: { profondita: m.profondita, stile: m.stile, lingua: m.lingua, modello: m.modello, modello_redazione: m.modello_redazione, edizione: m.edizione },
    tempi: { creata: m.creata, conclusa: m.conclusa, durata_ms: m.durata_ms },
    piano: m.piano || null,
    fonti: (m.fonti || []).map(f => ({
      n: f.n, url: f.url, dominio: f.dominio, titolo: f.titolo, data_pub: f.data_pub,
      pertinente: f.analisi?.pertinente !== false, affidabilita: f.analisi?.affidabilita,
      tipo_fonte: f.analisi?.tipo_fonte, punti_chiave: f.analisi?.punti_chiave, dati_numerici: f.analisi?.dati_numerici,
    })),
    verifica: m.verifica || null,
    contraddittorio: m.contraddittorio || null,
    diario: m.log || [],
    domande_al_dossier: m.domande || [],
  };
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="segugio-registro-${m.id}.json"`);
  res.send(JSON.stringify(registro, null, 2));
});

/* ---------------- export markdown ---------------- */
app.get('/api/missioni/:id/markdown', (req, res) => {
  const m = store.carica(req.params.id);
  if (!m?.report) return res.status(404).json({ errore: 'report non disponibile' });
  const r = m.report;
  const L = etichette(m.lingua);
  const fonti = (m.fonti || []).filter(f => f.analisi && f.analisi.pertinente !== false);
  const righe = [];
  righe.push(`# ${r.titolo}`);
  if (r.sottotitolo) righe.push(`*${r.sottotitolo}*`);
  righe.push('', `> ${riempi(L.generato, { data: new Date(m.conclusa).toLocaleDateString(LOCALE_REPORT[m.lingua] || 'it-IT'), modello: m.modello, n: fonti.length, ed: m.edizione || 1 })}`, '');
  if (r.abstract) righe.push(`## ${L.abstract}`, '', r.abstract, '');
  if (r.statistiche?.length) {
    righe.push(`## ${L.numeri}`, '');
    for (const s of r.statistiche) righe.push(`- **${s.valore}** — ${s.etichetta}${s.dettaglio ? ` (${s.dettaglio})` : ''}${s.fonte ? ` [${s.fonte}]` : ''}`);
    righe.push('');
  }
  if (r.timeline?.length) {
    righe.push(`## ${L.timeline}`, '');
    for (const t of r.timeline) righe.push(`- **${t.data}** — ${t.evento} [${t.fonte}]`);
    righe.push('');
  }
  if (r.novita_md) righe.push(`## ${L.novita}`, '', r.novita_md, '');
  for (const s of r.sezioni) righe.push(`## ${s.titolo}`, '', s.contenuto_md, '');
  if (r.conclusioni_md) righe.push(`## ${L.conclusioni}`, '', r.conclusioni_md, '');
  if (r.prospettive_md) righe.push(`## ${L.prospettive}`, '', r.prospettive_md, '');
  if (m.verifica) {
    righe.push(`## ${L.verifica}`, '');
    for (const c of m.verifica.convergenze || []) righe.push(`- ✔ ${c.affermazione} [${(c.fonti || []).join(', ')}]`);
    for (const d of m.verifica.divergenze || []) righe.push(`- ⚠ ${d.tema}: ${d.dettaglio || ''}`);
    for (const l of m.verifica.lacune || []) righe.push(`- ？ ${L.lacuna}: ${l}`);
    righe.push('');
  }
  if (m.contraddittorio) {
    righe.push(`## ${L.contraddittorio}`, '');
    for (const c of m.contraddittorio.critiche || []) righe.push(`- 😈 **${c.punto}** — ${c.spiegazione || ''}`);
    for (const b of m.contraddittorio.bias_possibili || []) righe.push(`- ⚖ ${L.bias}: ${b}`);
    for (const v of m.contraddittorio.da_verificare || []) righe.push(`- 🔍 ${L.da_verificare}: ${v}`);
    righe.push('');
  }
  if (r.faq?.length) {
    righe.push(`## ${L.faq}`, '');
    for (const f of r.faq) righe.push(`**${f.domanda}**`, '', f.risposta, '');
  }
  if (r.glossario?.length) {
    righe.push(`## ${L.glossario}`, '');
    for (const g of r.glossario) righe.push(`- **${g.termine}** — ${g.definizione}`);
    righe.push('');
  }
  righe.push(`## ${L.fonti}`, '');
  for (const f of fonti) righe.push(`${f.n}. [${f.titolo}](${f.url}) — ${f.dominio}${f.data_pub ? ` · ${f.data_pub}` : ''} · ${L.affidabilita} ${f.analisi?.affidabilita ?? '-'} /5`);
  const nome = (r.titolo || 'report').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="segugio-${nome}.md"`);
  res.send(righe.join('\n'));
});

/* ---------------- export HTML autonomo ---------------- */
app.get('/api/missioni/:id/html', (req, res) => {
  const m = store.carica(req.params.id);
  if (!m?.report) return res.status(404).json({ errore: 'report non disponibile' });
  const r = m.report;
  const L = etichette(m.lingua);
  const fonti = (m.fonti || []).filter(f => f.analisi && f.analisi.pertinente !== false);
  const stelle = v => '●'.repeat(Math.max(0, Math.min(5, Math.round(v || 0)))) + '○'.repeat(5 - Math.max(0, Math.min(5, Math.round(v || 0))));
  const barre = g => {
    const max = Math.max(...g.voci.map(v => v.valore));
    return `<figure><figcaption><b>${esc(g.titolo)}</b></figcaption>${g.voci.map(v =>
      `<div class="riga"><span class="et">${esc(v.etichetta)}</span><span class="tr"><span class="ba" style="width:${Math.max(2, (v.valore / max) * 100)}%"></span></span><span class="va">${esc(v.valore_testo)} [${v.fonte}]</span></div>`).join('')}</figure>`;
  };
  const html = `<!DOCTYPE html><html lang="${m.lingua === 'english' ? 'en' : m.lingua === 'japanese' ? 'ja' : 'it'}"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(r.titolo)}</title>
<style>
body{font-family:Georgia,'Times New Roman',serif;background:#f3f0e9;color:#1c2026;margin:0;line-height:1.7}
.pagina{max-width:820px;margin:0 auto;padding:48px 24px}
h1{font-size:38px;line-height:1.15;margin:8px 0}h2{font-size:24px;border-top:1px solid #e5e1d5;padding-top:16px;margin-top:36px}
.kicker{font-family:system-ui,sans-serif;font-size:12px;letter-spacing:.18em;text-transform:uppercase;color:#b4531f;font-weight:700}
.meta{font-family:system-ui,sans-serif;font-size:13px;color:#5d6570;border-bottom:1px solid #e5e1d5;padding-bottom:12px}
.abstract{background:#fffdf9;border:1px solid #e5e1d5;border-left:3px solid #b4531f;border-radius:8px;padding:16px 20px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;font-family:system-ui,sans-serif;margin:20px 0}
.stat{background:#fffdf9;border:1px solid #e5e1d5;border-radius:8px;padding:12px}.stat b{font-size:24px;display:block}
.stat span{font-size:12px;color:#5d6570}
figure{background:#fffdf9;border:1px solid #e5e1d5;border-radius:8px;padding:14px;margin:20px 0;font-family:system-ui,sans-serif;font-size:13px}
.riga{display:grid;grid-template-columns:150px 1fr 110px;gap:8px;align-items:center;margin:6px 0}
.et{color:#5d6570;text-align:right;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.tr{position:relative;height:13px;border-left:1px solid #898781}
.ba{position:absolute;top:0;bottom:0;left:0;background:#2a78d6;border-radius:0 4px 4px 0}.va{font-weight:600}
table{border-collapse:collapse;width:100%;font-family:system-ui,sans-serif;font-size:14px;background:#fffdf9}
th,td{border:1px solid #e5e1d5;padding:7px 10px;text-align:left}th{background:#efece4;font-size:12px;text-transform:uppercase}
.cit{font-size:.7em;vertical-align:super;color:#b4531f;text-decoration:none;font-weight:700}
.fonte{background:#fffdf9;border:1px solid #e5e1d5;border-radius:8px;padding:12px 14px;margin:8px 0;font-family:system-ui,sans-serif;font-size:14px}
.fonte small{color:#5d6570}img.cop{width:100%;max-height:340px;object-fit:cover;border-radius:10px;margin:14px 0}
.galleria{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px}
.galleria figure{margin:0;padding:6px}.galleria img{width:100%;height:120px;object-fit:cover;border-radius:6px}
.galleria figcaption{font-size:11px;color:#5d6570;margin-top:4px}
.timeline{border-left:2px solid #b4531f;padding-left:18px;font-family:system-ui,sans-serif;font-size:14px}
.timeline div{margin:10px 0}.timeline b{color:#b4531f}
@media print{body{background:#fff}.pagina{padding:0}}
</style></head><body><div class="pagina">
<div class="kicker">${riempi(L.kicker, { ed: m.edizione || 1 })}</div>
<h1>${esc(r.titolo)}</h1>
${r.sottotitolo ? `<p style="font-size:18px;color:#5d6570">${esc(r.sottotitolo)}</p>` : ''}
<p class="meta">${riempi(L.meta, { data: new Date(m.conclusa).toLocaleDateString(LOCALE_REPORT[m.lingua] || 'it-IT'), n: fonti.length, modello: esc(m.modello) })}</p>
${r.copertina ? `<img class="cop" src="${esc(r.copertina.src)}" alt="${esc(r.copertina.alt)}" onerror="this.remove()">` : ''}
${r.abstract ? `<div class="abstract">${mdAHtml(r.abstract)}</div>` : ''}
${r.statistiche?.length ? `<div class="stats">${r.statistiche.map(s => `<div class="stat"><span>${esc(s.etichetta)}</span><b>${esc(s.valore)}</b><span>${esc(s.dettaglio || '')} ${s.fonte ? `[${s.fonte}]` : ''}</span></div>`).join('')}</div>` : ''}
${(r.grafici || []).map(barre).join('')}
${r.timeline?.length ? `<h2>${L.timeline}</h2><div class="timeline">${r.timeline.map(t => `<div><b>${esc(t.data)}</b> — ${esc(t.evento)} <a class="cit" href="#f${t.fonte}">${t.fonte}</a></div>`).join('')}</div>` : ''}
${r.novita_md ? `<h2>${L.novita}</h2>${mdAHtml(r.novita_md)}` : ''}
${r.sezioni.map((s, i) => `<h2>${i + 1}. ${esc(s.titolo)}</h2>${mdAHtml(s.contenuto_md)}`).join('')}
${r.conclusioni_md ? `<h2>${L.conclusioni}</h2>${mdAHtml(r.conclusioni_md)}` : ''}
${r.prospettive_md ? `<h2>${L.prospettive}</h2>${mdAHtml(r.prospettive_md)}` : ''}
${r.galleria?.length > 1 ? `<h2>${L.galleria}</h2><div class="galleria">${r.galleria.map(g => `<figure><img src="${esc(g.src)}" alt="${esc(g.alt)}" onerror="this.parentElement.remove()"><figcaption>${esc(g.alt || '')} [${g.fonte}]</figcaption></figure>`).join('')}</div>` : ''}
${r.faq?.length ? `<h2>${L.faq}</h2>${r.faq.map(f => `<p><b>${esc(f.domanda)}</b><br>${mdAHtml(f.risposta)}</p>`).join('')}` : ''}
${r.glossario?.length ? `<h2>${L.glossario}</h2><ul>${r.glossario.map(g => `<li><b>${esc(g.termine)}</b> — ${esc(g.definizione)}</li>`).join('')}</ul>` : ''}
<h2>${L.fonti}</h2>
${fonti.map(f => `<div class="fonte" id="f${f.n}"><b>[${f.n}]</b> <a href="${esc(f.url)}">${esc(f.titolo)}</a><br><small>${esc(f.dominio)}${f.data_pub ? ` · ${f.data_pub}` : ''} · ${L.affidabilita} ${stelle(f.analisi?.affidabilita)}</small></div>`).join('')}
<p class="meta" style="border:0;margin-top:30px">${L.piede}</p>
</div></body></html>`;
  const nome = (r.titolo || 'report').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="segugio-${nome}.html"`);
  res.send(html);
});

/* ---------------- cassaforte: copia archiviata delle pagine ---------------- */
app.get('/api/missioni/:id/cassaforte/:n', (req, res) => {
  const n = parseInt(req.params.n, 10);
  if (!Number.isFinite(n) || !/^[a-z0-9-]+$/.test(req.params.id)) return res.status(400).json({ errore: 'richiesta non valida' });
  const f = path.join(DIR_DATI, 'cassaforte', req.params.id, `f${n}.html`);
  if (!fs.existsSync(f)) return res.status(404).json({ errore: 'copia archiviata non disponibile' });
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; img-src * data:; style-src 'unsafe-inline' *");
  res.send(fs.readFileSync(f));
});

/* ---------------- note personali di lettura ---------------- */
app.post('/api/missioni/:id/note', (req, res) => {
  const m = store.carica(req.params.id);
  if (!m?.report) return res.status(404).json({ errore: 'report non disponibile' });
  const { sezione_id, testo_selezionato, nota } = req.body || {};
  if (!nota || String(nota).trim().length < 1) return res.status(400).json({ errore: 'nota vuota' });
  m.note_lettura = m.note_lettura || [];
  const voce = {
    id: `n-${Date.now().toString(36)}`,
    t: new Date().toISOString(),
    sezione_id: String(sezione_id || '').slice(0, 30),
    testo_selezionato: String(testo_selezionato || '').slice(0, 200),
    nota: String(nota).slice(0, 600),
  };
  m.note_lettura.push(voce);
  if (m.note_lettura.length > 60) m.note_lettura.splice(0, m.note_lettura.length - 60);
  store.salva(m);
  res.status(201).json(voce);
});

app.delete('/api/missioni/:id/note/:nid', (req, res) => {
  const m = store.carica(req.params.id);
  if (!m) return res.status(404).json({ errore: 'missione non trovata' });
  m.note_lettura = (m.note_lettura || []).filter(n => n.id !== req.params.nid);
  store.salva(m);
  res.json({ ok: true });
});

/* ---------------- verifica bibliografia (le fonti sono ancora lì?) ---------------- */
app.post('/api/missioni/:id/bibliografia', async (req, res) => {
  const m = store.carica(req.params.id);
  if (!m?.report) return res.status(404).json({ errore: 'report non disponibile' });
  const fonti = (m.fonti || []).filter(f => f.analisi && f.analisi.pertinente !== false);
  const esiti = [];
  for (const f of fonti) {
    if (!f.url) { esiti.push({ n: f.n, stato: 'locale' }); continue; }
    try {
      const html = await scaricaPagina(f.url, AbortSignal.timeout(10000));
      const { testo } = estraiTesto(html, 8000, f.url);
      if (!f.hash_testo) esiti.push({ n: f.n, stato: 'raggiungibile' });
      else esiti.push({ n: f.n, stato: createHash('sha256').update(testo).digest('hex') === f.hash_testo ? 'ok' : 'cambiata' });
    } catch (e) {
      esiti.push({ n: f.n, stato: 'irraggiungibile', dettaglio: e.message.slice(0, 60) });
    }
  }
  m.bibliografia = { verificata: new Date().toISOString(), esiti };
  store.salva(m);
  res.json(m.bibliografia);
});

/* ---------------- impronta di integrità ---------------- */
app.get('/api/missioni/:id/impronta', (req, res) => {
  const m = store.carica(req.params.id);
  if (!m?.report || !m.impronta) return res.status(404).json({ errore: 'impronta non disponibile' });
  const attuale = createHash('sha256').update(JSON.stringify(m.report)).digest('hex');
  res.json({ ...m.impronta, integra: attuale === m.impronta.hash });
});

/* ---------------- slide riassuntiva SVG ---------------- */
app.get('/api/missioni/:id/slide.svg', (req, res) => {
  const m = store.carica(req.params.id);
  if (!m?.report) return res.status(404).json({ errore: 'report non disponibile' });
  const r = m.report;
  const titolo = esc(r.titolo || m.argomento).slice(0, 140);
  const meta = `${new Date(m.conclusa).toLocaleDateString('it-IT')} · ${(m.fonti || []).filter(f => f.analisi?.pertinente !== false).length} fonti · ${esc(m.modello)}`;
  const stats = (r.statistiche || []).slice(0, 4);
  const barre = (r.grafici?.[0]?.voci || []).slice(0, 4);
  const maxV = Math.max(1, ...barre.map(v => v.valore));
  const punteggio = r.punteggio?.lettera || '';
  const colPunteggio = { A: '#1c6e3a', B: '#1c6e3a', C: '#93650a', D: '#9a3d34', E: '#9a3d34' }[punteggio] || '#5d6570';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 675" font-family="system-ui, -apple-system, sans-serif">
  <rect width="1200" height="675" fill="#f3f0e9"/>
  <rect x="0" y="0" width="1200" height="8" fill="#b4531f"/>
  <text x="60" y="80" font-size="20" font-weight="800" letter-spacing="4" fill="#b4531f">DOSSIER SEGUGIO</text>
  ${punteggio ? `<g><circle cx="1110" cy="72" r="34" fill="none" stroke="${colPunteggio}" stroke-width="4"/><text x="1110" y="86" font-size="40" font-weight="800" text-anchor="middle" fill="${colPunteggio}">${punteggio}</text></g>` : ''}
  <text x="60" y="150" font-size="46" font-weight="700" fill="#1c2026">${titolo.slice(0, 44)}</text>
  ${titolo.length > 44 ? `<text x="60" y="205" font-size="46" font-weight="700" fill="#1c2026">${titolo.slice(44, 90)}</text>` : ''}
  <text x="60" y="250" font-size="22" fill="#5d6570">${esc(meta)}</text>
  ${stats.map((s, i) => `<g transform="translate(${60 + i * 275}, 300)">
    <rect width="255" height="150" rx="14" fill="#fffdf9" stroke="#e5e1d5"/>
    <text x="22" y="42" font-size="17" fill="#5d6570">${esc(String(s.etichetta)).slice(0, 24)}</text>
    <text x="22" y="100" font-size="42" font-weight="700" fill="#1c2026">${esc(String(s.valore)).slice(0, 14)}</text>
    <text x="22" y="130" font-size="14" fill="#898781">${esc(String(s.dettaglio || '')).slice(0, 28)}</text>
  </g>`).join('')}
  ${barre.length >= 3 ? `<g transform="translate(60, 490)">
    <text x="0" y="0" font-size="18" font-weight="700" fill="#1c2026">${esc(r.grafici[0].titolo).slice(0, 60)}</text>
    ${barre.map((v, i) => `<g transform="translate(0, ${20 + i * 32})">
      <text x="215" y="16" font-size="14" fill="#5d6570" text-anchor="end">${esc(String(v.etichetta)).slice(0, 28)}</text>
      <rect x="230" y="2" width="${Math.max(8, (v.valore / maxV) * 700)}" height="18" rx="4" fill="#2a78d6"/>
      <text x="${240 + Math.max(8, (v.valore / maxV) * 700)}" y="16" font-size="14" font-weight="600" fill="#1c2026">${esc(String(v.valore_testo)).slice(0, 16)}</text>
    </g>`).join('')}
  </g>` : ''}
  <text x="60" y="640" font-size="16" fill="#898781">🐾 Generato in locale da Segugio — dossier completo con ${(r.sezioni || []).length} sezioni, fonti e contraddittorio</text>
</svg>`;
  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  res.setHeader('Content-Disposition', `inline; filename="segugio-slide-${m.id}.svg"`);
  res.send(svg);
});

/* ---------------- podcast (sintesi vocale macOS: say + afconvert) ---------------- */
const podcastLavori = new Map(); // id → 'in_corso' | 'errore: …'

function testoPodcast(m) {
  const r = m.report;
  return [
    `${r.titolo}. Dossier Segugio.`,
    r.abstract ? `Sommario. ${mdATesto(r.abstract)}` : '',
    ...(r.sezioni || []).map((s, i) => `Sezione ${i + 1}. ${s.titolo}. ${mdATesto(s.contenuto_md)}`),
    r.conclusioni_md ? `Conclusioni. ${mdATesto(r.conclusioni_md)}` : '',
    'Fine del dossier. Generato in locale da Segugio.',
  ].filter(Boolean).join('\n\n');
}

function generaPodcast(m) {
  return new Promise((risolvi, fallisci) => {
    fs.mkdirSync(DIR_PODCAST, { recursive: true });
    const base = path.join(DIR_PODCAST, m.id);
    fs.writeFileSync(`${base}.txt`, testoPodcast(m));
    const voci = m.lingua === 'english' ? ['Samantha', 'Alex']
      : m.lingua === 'japanese' ? ['Kyoko', 'O-Ren'] : ['Luca', 'Alice', 'Federica'];
    const prova = i => {
      const arg = i < voci.length ? ['-v', voci[i]] : [];
      execFile('say', [...arg, '-f', `${base}.txt`, '-o', `${base}.aiff`], { timeout: 600000 }, err => {
        if (err) {
          if (i < voci.length) return prova(i + 1); // voce mancante: prova la successiva
          return fallisci(new Error('sintesi vocale non riuscita'));
        }
        execFile('afconvert', ['-f', 'm4af', '-d', 'aac', `${base}.aiff`, `${base}.m4a`], { timeout: 300000 }, err2 => {
          try { fs.unlinkSync(`${base}.aiff`); fs.unlinkSync(`${base}.txt`); } catch { /* pulizia facoltativa */ }
          if (err2) return fallisci(new Error('conversione audio non riuscita'));
          risolvi();
        });
      });
    };
    prova(0);
  });
}

app.get('/api/missioni/:id/podcast', (req, res) => {
  const m = store.carica(req.params.id);
  if (!m?.report) return res.status(404).json({ errore: 'report non disponibile' });
  if (process.platform !== 'darwin') return res.status(501).json({ errore: 'podcast disponibile solo su macOS' });
  const file = path.join(DIR_PODCAST, `${m.id}.m4a`);
  if (fs.existsSync(file)) return res.json({ pronto: true });
  const stato = podcastLavori.get(m.id);
  if (stato === 'in_corso') return res.json({ pronto: false, stato: 'in_preparazione' });
  if (stato?.startsWith('errore')) { podcastLavori.delete(m.id); return res.status(502).json({ errore: stato }); }
  podcastLavori.set(m.id, 'in_corso');
  generaPodcast(m)
    .then(() => podcastLavori.delete(m.id))
    .catch(e => podcastLavori.set(m.id, `errore: ${e.message}`));
  res.json({ pronto: false, stato: 'avviato' });
});

app.get('/api/missioni/:id/podcast/file', (req, res) => {
  const m = store.carica(req.params.id);
  const file = path.join(DIR_PODCAST, `${req.params.id}.m4a`);
  if (!m || !fs.existsSync(file)) return res.status(404).json({ errore: 'podcast non pronto' });
  res.setHeader('Content-Disposition', `attachment; filename="segugio-podcast-${req.params.id}.m4a"`);
  res.sendFile(file);
});

/* ---------------- sorveglianze (agente Cronista) ---------------- */
app.get('/api/sorveglianze', (_req, res) => res.json(leggiJsonFile(FILE_SORV, [])));

app.post('/api/sorveglianze', (req, res) => {
  const { missione_id, ogni_ore } = req.body || {};
  const m = store.carica(missione_id);
  if (!m?.report) return res.status(404).json({ errore: 'dossier non trovato' });
  const ore = Math.max(1, Math.min(720, parseInt(ogni_ore, 10) || 24));
  const lista = leggiJsonFile(FILE_SORV, []).filter(s => s.missione_id !== missione_id);
  lista.push({
    missione_id,
    argomento: m.argomento.slice(0, 120),
    ogni_ore: ore,
    prossima: Date.now() + ore * 3600_000,
    ultimo: null,
    attiva: true,
    creata: new Date().toISOString(),
  });
  scriviJsonFile(FILE_SORV, lista);
  res.status(201).json({ ok: true, ogni_ore: ore });
});

app.delete('/api/sorveglianze/:missioneId', (req, res) => {
  const lista = leggiJsonFile(FILE_SORV, []).filter(s => s.missione_id !== req.params.missioneId);
  scriviJsonFile(FILE_SORV, lista);
  res.json({ ok: true });
});

// Il Cronista controlla ogni 10 minuti se una sorveglianza è scaduta.
setInterval(() => {
  const lista = leggiJsonFile(FILE_SORV, []);
  let cambiata = false;
  for (const s of lista) {
    if (!s.attiva || s.prossima > Date.now()) continue;
    if (mutaOccupata()) continue; // riprova al prossimo giro
    const orig = store.carica(s.ultimo || s.missione_id) || store.carica(s.missione_id);
    if (!orig?.report) { s.attiva = false; cambiata = true; continue; }
    const nuova = agenti.creaMissione({
      argomento: orig.argomento, note: orig.note, urls: orig.urls_utente,
      profondita: orig.profondita, stile: orig.stile, lingua: orig.lingua,
      modello: orig.modello, modello_redazione: orig.modello_redazione,
      feeds: orig.feeds, cartella: orig.cartella, parent_id: orig.id, stato: 'in_corso',
    });
    agenti.eseguiMissione(nuova.id);
    s.ultimo = nuova.id;
    s.prossima = Date.now() + s.ogni_ore * 3600_000;
    cambiata = true;
    agenti.notificaMac('Segugio — Cronista al lavoro', `Nuova edizione avviata: ${orig.argomento.slice(0, 80)}`);
    console.log(`[cronista] nuova edizione ${nuova.id} per "${orig.argomento.slice(0, 60)}"`);
    break; // una alla volta
  }
  if (cambiata) scriviJsonFile(FILE_SORV, lista);
}, 10 * 60_000);

/* ---------------- feed di settore ---------------- */
app.get('/api/feeds', (_req, res) => res.json(leggiJsonFile(FILE_FEEDS, [])));

app.post('/api/feeds', (req, res) => {
  const { nome, url } = req.body || {};
  if (!/^https?:\/\//.test(url || '')) return res.status(400).json({ errore: 'URL del feed non valido' });
  const lista = leggiJsonFile(FILE_FEEDS, []);
  if (lista.some(f => f.url === url)) return res.status(409).json({ errore: 'feed già presente' });
  const voce = { id: `f-${Date.now().toString(36)}`, nome: String(nome || url).slice(0, 60), url };
  lista.push(voce);
  scriviJsonFile(FILE_FEEDS, lista.slice(0, 20));
  res.status(201).json(voce);
});

app.delete('/api/feeds/:id', (req, res) => {
  scriviJsonFile(FILE_FEEDS, leggiJsonFile(FILE_FEEDS, []).filter(f => f.id !== req.params.id));
  res.json({ ok: true });
});

/* ---------------- databook: tutti i dati numerici di tutti i dossier ---------------- */
app.get('/api/databook', (_req, res) => {
  const righe = [];
  for (const s of store.elenca()) {
    if (s.stato !== 'completata') continue;
    const m = store.carica(s.id);
    if (!m) continue;
    for (const f of m.fonti || []) {
      if (!f.analisi || f.analisi.pertinente === false) continue;
      for (const d of f.analisi.dati_numerici || []) {
        righe.push({
          missione_id: m.id,
          dossier: m.report?.titolo || m.argomento.slice(0, 60),
          data: (m.conclusa || '').slice(0, 10),
          etichetta: d.etichetta,
          valore_testo: d.valore_testo,
          valore_numerico: d.valore_numerico ?? null,
          unita: d.unita || '',
          fonte: f.dominio,
          fonte_url: f.url,
        });
      }
    }
  }
  res.json(righe);
});

/* ---------------- modalità socratica ---------------- */
app.post('/api/socratica', async (req, res) => {
  const { argomento, modello } = req.body || {};
  if (!argomento || argomento.trim().length < 5) return res.status(400).json({ errore: 'Scrivi prima l’argomento.' });
  if (mutaOccupata()) return res.status(409).json({ errore: 'La muta è a caccia: riprova quando ha finito.' });
  const salute = await ollama.salute();
  const scelto = modello && salute.modelli.includes(modello) ? modello : ollama.modelloPredefinito(salute.modelli);
  if (!salute.ok || !scelto) return res.status(503).json({ errore: 'Ollama non disponibile.' });
  try {
    const d = await agenti.domandeSocratiche(argomento.trim(), scelto);
    res.json({ domande: d.domande.slice(0, 3) });
  } catch (e) {
    res.status(502).json({ errore: `Il modello non ha risposto: ${e.message}` });
  }
});

/* ---------------- documentazione API ---------------- */
app.get('/api/docs', (_req, res) => {
  const f = path.join(__dirname, 'API.md');
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.send(fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '# API Segugio\nDocumentazione non trovata.');
});

// SPA fallback
app.get(/^\/(?!api\/|condivisi\/).*/, (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => {
  console.log(`🐾 Segugio in ascolto su http://localhost:${PORT}`);
});
