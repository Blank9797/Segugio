// Orchestratore della missione: pipeline di 7 agenti su modello locale.
// Stratega → Esploratore → Raccoglitore → Analista → Verificatore →
// Avvocato del Diavolo → Redattore (+ Confronto tra edizioni)
import fs from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import { execFile } from 'child_process';
import { fileURLToPath } from 'url';
import * as store from './store.js';
import * as hub from './events.js';
import * as ollama from './ollama.js';
import { cerca, OSTICI } from './search.js';
import { raccogli } from './scraper.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR_CASSAFORTE = path.join(__dirname, '..', 'data', 'cassaforte');

export const inCorso = new Map(); // id -> AbortController
export const coda = [];           // id di missioni in attesa

const PROFILI = {
  rapida:       { query: 3, fonti: 4, sezioni: 4, maxCharFonte: 6000, minuti: '5-10' },
  standard:     { query: 4, fonti: 6, sezioni: 6, maxCharFonte: 7000, minuti: '10-20' },
  approfondita: { query: 6, fonti: 9, sezioni: 8, maxCharFonte: 8000, minuti: '20-40' },
};

const STILI = {
  divulgativo: 'chiaro e accessibile, adatto a un lettore curioso ma non esperto; spiega i termini tecnici',
  tecnico: 'preciso e tecnico, adatto a un lettore esperto del settore; usa terminologia specialistica',
  executive: 'sintetico e orientato alle decisioni, adatto a un dirigente; evidenzia implicazioni e numeri',
  dibattito: 'equilibrato e dialettico: su ogni questione controversa presenta esplicitamente le posizioni contrapposte, chi le sostiene e con quali argomenti',
  confronto: 'comparativo: struttura ogni sezione come confronto diretto tra i soggetti indicati nell\'argomento (tabelle di confronto, differenze, punti in comune)',
};

// Notifica di sistema su macOS (funziona anche a browser chiuso).
export function notificaMac(titolo, corpo) {
  if (process.platform !== 'darwin') return;
  const pulisci = s => String(s).replace(/["\\]/g, ' ').slice(0, 140);
  execFile('osascript', ['-e', `display notification "${pulisci(corpo)}" with title "${pulisci(titolo)}" sound name "Glass"`], () => {});
}

// Oscura email e numeri di telefono internazionali prima dell'analisi.
function oscuraPii(testo) {
  return String(testo)
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email oscurata]')
    .replace(/\+\d{1,3}[\s./-]?\d{2,4}([\s./-]?\d{2,4}){2,4}/g, '[telefono oscurato]');
}

// Modello per un agente specifico: mappa per-agente → modello redazione → base.
function modelloPer(m, agente) {
  const dedicato = m.modelli_agenti?.[agente];
  if (dedicato) return dedicato;
  if (agente === 'redattore' && m.modello_redazione) return m.modello_redazione;
  return m.modello;
}

class Annullata extends Error {}

function slug() {
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function creaMissione({ argomento, note, urls, profondita, stile, lingua, modello, modello_redazione, modelli_agenti, parent_id, gemella_di, stato, aereo, oscura_pii, fonti_locali, feeds, cartella }) {
  let edizione = 1;
  if (parent_id) {
    const genitore = store.carica(parent_id);
    if (genitore) edizione = (genitore.edizione || 1) + 1;
  }
  const m = {
    id: slug(),
    argomento: argomento.trim(),
    note: (note || '').trim(),
    urls_utente: (urls || []).filter(u => /^https?:\/\//i.test(u)).slice(0, 10),
    profondita: PROFILI[profondita] ? profondita : 'standard',
    stile: STILI[stile] ? stile : 'divulgativo',
    lingua: ['english', 'japanese'].includes(lingua) ? lingua : 'italiano',
    modello,
    modello_redazione: modello_redazione || null,
    modelli_agenti: modelli_agenti && typeof modelli_agenti === 'object' ? modelli_agenti : null,
    parent_id: parent_id || null,
    gemella_di: gemella_di || null,
    cartella: (cartella || '').trim().slice(0, 40) || null,
    aereo: Boolean(aereo),
    oscura_pii: Boolean(oscura_pii),
    fonti_locali: (fonti_locali || []).slice(0, 6).map(f => ({
      nome: String(f.nome || 'documento').slice(0, 120),
      testo: String(f.testo || '').slice(0, 60000),
    })).filter(f => f.testo.length >= 200),
    feeds: (feeds || []).filter(u => /^https?:\/\//i.test(u)).slice(0, 6),
    edizione,
    stato: stato || 'in_corso',
    fase: stato === 'in_coda' ? 'in_coda' : 'pianificazione',
    creata: new Date().toISOString(),
    log: [],
    fonti: [],
    domande: [],
    note_lettura: [],
  };
  store.salva(m);
  return m;
}

export function accoda(id) {
  coda.push(id);
  hub.emetti(id, { tipo: 'fase', fase: 'in_coda', pct: 0, etichetta: `In coda — posizione ${coda.length}` });
}

export function rimuoviDaCoda(id) {
  const i = coda.indexOf(id);
  if (i === -1) return false;
  coda.splice(i, 1);
  return true;
}

function avviaProssima() {
  while (coda.length > 0) {
    const id = coda.shift();
    const m = store.carica(id);
    if (m && m.stato === 'in_coda') {
      m.stato = 'in_corso';
      m.fase = 'pianificazione';
      store.salva(m);
      hub.emetti(id, { tipo: 'log', agente: 'segugio', msg: 'La muta è libera: la missione parte ora.' });
      eseguiMissione(id);
      return;
    }
  }
}

function registro(m, agente, msg) {
  const voce = { t: new Date().toISOString(), agente, msg };
  m.log.push(voce);
  if (m.log.length > 400) m.log.splice(0, m.log.length - 400);
  hub.emetti(m.id, { tipo: 'log', agente, msg });
}

function fase(m, nome, pct, etichetta) {
  m.fase = nome;
  store.salva(m);
  hub.emetti(m.id, { tipo: 'fase', fase: nome, pct, etichetta });
}

function controlla(signal) {
  if (signal.aborted) throw new Annullata();
}

function dominio(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

const NOMI_LINGUA = { italiano: 'italiano', english: 'English', japanese: '日本語 (giapponese)' };

/* ================= AGENTI (chiamate al modello) ================= */

async function stratega(m, cfg, signal) {
  const sys = 'Sei lo STRATEGA di Segugio, un sistema di ricerca multiagente. Pianifichi ricerche web efficaci. Rispondi solo con JSON valido.';
  const prompt = `ARGOMENTO DELLA MISSIONE: ${m.argomento}
INDICAZIONI DELL'UTENTE: ${m.note || 'nessuna'}

Prepara il piano di ricerca. Rispondi con questo JSON:
{
  "obiettivo": "una frase che riformula con precisione cosa deve scoprire la ricerca",
  "sotto_domande": ["4-6 domande specifiche a cui il report dovrà rispondere"],
  "query_ricerca": [${cfg.query} stringhe di ricerca web, brevi (2-6 parole), diverse tra loro; usa la lingua più adatta a trovare buone fonti (italiano e/o inglese)],
  "angolazioni": ["3-5 prospettive da coprire, es. storica, economica, tecnica, sociale"]
}`;
  return ollama.chiediJson({
    modello: modelloPer(m, 'stratega'), sistema: sys, prompt, temperatura: 0.3, maxToken: 700, signal,
    valida: d => {
      if (!Array.isArray(d.query_ricerca) || d.query_ricerca.length === 0) throw new Error('query mancanti');
      if (!Array.isArray(d.sotto_domande) || d.sotto_domande.length === 0) throw new Error('sotto_domande mancanti');
    },
  });
}

async function esploratore(m, cfg, candidati, signal) {
  const lista = candidati.slice(0, 28).map((c, i) =>
    `${i + 1}. ${c.titolo.slice(0, 90)} — ${dominio(c.url)} — ${(c.snippet || '').slice(0, 110)}`).join('\n');
  const sys = "Sei l'ESPLORATORE di Segugio. Selezioni le fonti web migliori per una ricerca. Rispondi solo con JSON valido.";
  const prompt = `ARGOMENTO: ${m.argomento}
OBIETTIVO: ${m.piano.obiettivo}

RISULTATI DI RICERCA CANDIDATI:
${lista}

Scegli le ${cfg.fonti} fonti migliori: autorevoli, pertinenti e complementari tra loro (coprono aspetti diversi). Massimo 2 per stesso dominio. Evita pagine palesemente commerciali o duplicate.
Rispondi con: {"selezione": [numeri delle fonti scelte, in ordine di importanza], "criterio": "una frase sul criterio usato"}`;
  const d = await ollama.chiediJson({
    modello: modelloPer(m, 'esploratore'), sistema: sys, prompt, temperatura: 0.2, maxToken: 300, signal,
    valida: x => { if (!Array.isArray(x.selezione) || x.selezione.length === 0) throw new Error('selezione vuota'); },
  });
  const indici = d.selezione.map(n => parseInt(n, 10) - 1).filter(i => i >= 0 && i < candidati.length);
  return { indici: [...new Set(indici)], criterio: d.criterio || '' };
}

async function analista(m, cfg, fonte, signal) {
  const sys = "Sei l'ANALISTA di Segugio. Estrai informazioni dettagliate ESCLUSIVAMENTE dal testo fornito, senza inventare nulla. Rispondi solo con JSON valido.";
  const prompt = `ARGOMENTO DELLA RICERCA: ${m.argomento}

FONTE [${fonte.n}] — ${fonte.titolo}
URL: ${fonte.url}
TESTO ESTRATTO:
<<<
${fonte.testo}
>>>

Analizza la fonte rispetto all'argomento. Rispondi con questo JSON:
{
  "pertinente": true oppure false (false se il testo non parla dell'argomento),
  "sintesi": "riassunto denso di 4-6 frasi con le informazioni più importanti",
  "punti_chiave": ["6-10 fatti specifici e dettagliati (nomi, date, luoghi, meccanismi), uno per voce"],
  "dati_numerici": [{"etichetta": "cosa misura", "valore_testo": "es. 3,5 milioni", "valore_numerico": 3500000, "unita": "es. €, %, tonnellate, anni"}],
  "eventi": [{"data": "anno o data dell'evento, es. 1889 oppure marzo 2024", "evento": "cosa è successo, in una frase"}],
  "entita": [{"nome": "nome proprio citato", "tipo": "persona" | "organizzazione" | "luogo" | "prodotto"}],
  "citazioni": ["0-2 frasi testuali brevi e significative tratte dal testo"],
  "temi": ["2-4 parole chiave"],
  "affidabilita": voto da 1 a 5 (5 = fonte molto autorevole),
  "tipo_fonte": "news" | "accademica" | "istituzionale" | "enciclopedia" | "blog" | "commerciale" | "altro",
  "sospetto_ai": true oppure false (true se il testo ha i tratti tipici di un contenuto generato da AI: generico, ripetitivo, senza dettagli verificabili, elenchi vuoti di sostanza)
}
dati_numerici, eventi ed entita devono comparire davvero nel testo; se non ce ne sono usa [].`;
  return ollama.chiediJson({
    modello: modelloPer(m, 'analista'), sistema: sys, prompt, temperatura: 0.3, maxToken: 1700, signal,
    valida: d => {
      if (d.pertinente === false) return;
      if (!d.sintesi || !Array.isArray(d.punti_chiave)) throw new Error('analisi incompleta');
    },
  });
}

function dossierCompatto(fonti) {
  return fonti.map(f => {
    const a = f.analisi;
    const punti = (a.punti_chiave || []).slice(0, 8).map(p => `  - ${p}`).join('\n');
    const dati = (a.dati_numerici || []).slice(0, 5).map(d => `${d.etichetta}: ${d.valore_testo}${d.unita ? ' ' + d.unita : ''}`).join('; ');
    const data = f.data_pub ? `, ${f.data_pub.slice(0, 7)}` : '';
    return `[${f.n}] ${f.titolo.slice(0, 80)} (${dominio(f.url)}${data}, affidabilità ${a.affidabilita}/5)
Sintesi: ${(a.sintesi || '').slice(0, 350)}
Punti:
${punti}${dati ? `\nDati: ${dati}` : ''}`;
  }).join('\n\n');
}

async function verificatore(m, fonti, signal) {
  const sys = 'Sei il VERIFICATORE di Segugio. Confronti criticamente le fonti tra loro. Rispondi solo con JSON valido.';
  const prompt = `ARGOMENTO: ${m.argomento}

DOSSIER DELLE FONTI ANALIZZATE:
${dossierCompatto(fonti)}

Confronta le fonti. Rispondi con questo JSON:
{
  "convergenze": [{"affermazione": "fatto confermato da più fonti", "fonti": [numeri]}],
  "divergenze": [{"tema": "su cosa le fonti differiscono", "dettaglio": "chi dice cosa"}],
  "lacune": ["2-4 aspetti dell'argomento che le fonti raccolte non coprono bene"],
  "voto_copertura": voto da 1 a 5 su quanto le fonti coprono l'argomento,
  "commento": "2 frasi di valutazione complessiva dell'insieme delle fonti"
}`;
  return ollama.chiediJson({
    modello: modelloPer(m, 'verificatore'), sistema: sys, prompt, temperatura: 0.3, maxToken: 900, signal,
    valida: d => { if (!Array.isArray(d.convergenze)) throw new Error('convergenze mancanti'); },
  });
}

async function avvocatoDelDiavolo(m, fonti, signal) {
  const sys = "Sei l'AVVOCATO DEL DIAVOLO di Segugio. Il tuo mestiere è attaccare il dossier prima della pubblicazione: trovi punti deboli, bias e affermazioni fragili. Sei severo ma onesto. Rispondi solo con JSON valido.";
  const prompt = `ARGOMENTO: ${m.argomento}

DOSSIER DELLE FONTI:
${dossierCompatto(fonti)}

CONVERGENZE GIÀ VERIFICATE: ${(m.verifica?.convergenze || []).map(c => c.affermazione).join(' | ') || 'nessuna'}

Attacca il dossier. Rispondi con questo JSON:
{
  "critiche": [2-4 oggetti {"punto": "critica in una frase", "spiegazione": "perché è un punto debole, 1-2 frasi"}],
  "bias_possibili": ["1-3 possibili distorsioni dell'insieme delle fonti (es. tutte dello stesso paese, interessi commerciali, stessa epoca)"],
  "da_verificare": ["2-4 affermazioni del dossier che un lettore prudente dovrebbe verificare in modo indipendente"]
}`;
  return ollama.chiediJson({
    modello: modelloPer(m, 'avvocato'), sistema: sys, prompt, temperatura: 0.5, maxToken: 900, signal,
    valida: d => { if (!Array.isArray(d.critiche)) throw new Error('critiche mancanti'); },
  });
}

function modelloRedazione(m) {
  return modelloPer(m, 'redattore');
}

async function architetto(m, cfg, fonti, signal) {
  const lingua = NOMI_LINGUA[m.lingua];
  const sys = `Sei il REDATTORE CAPO di Segugio. Progetti la struttura di report approfonditi. Scrivi in ${lingua}. Rispondi solo con JSON valido.`;
  const prompt = `ARGOMENTO: ${m.argomento}
OBIETTIVO: ${m.piano.obiettivo}
SOTTO-DOMANDE A CUI RISPONDERE: ${m.piano.sotto_domande.join(' | ')}
STILE RICHIESTO: ${STILI[m.stile]}

DOSSIER DELLE FONTI (citale come [n]):
${dossierCompatto(fonti)}

VALUTAZIONE DEL VERIFICATORE: ${m.verifica?.commento || '-'}

Progetta il report definitivo. Rispondi con questo JSON:
{
  "titolo": "titolo efficace del report (max 70 caratteri, senza virgolette interne)",
  "sottotitolo": "sottotitolo che precisa il taglio (max 120 caratteri)",
  "abstract": "sommario esecutivo di 120-170 parole che anticipa i risultati principali",
  "temi": ["3-5 parole chiave del report"],
  "statistiche": [3-5 oggetti {"valore": "es. 3,5 mln", "etichetta": "cosa rappresenta (max 6 parole)", "dettaglio": "precisazione breve", "fonte": numero fonte}; usa SOLO numeri presenti nel dossier],
  "sezioni": [esattamente ${cfg.sezioni} oggetti {"id": "s1", "titolo": "titolo sezione", "obiettivo": "cosa deve coprire in dettaglio questa sezione", "fonti": [numeri delle fonti più utili]}]
}
Le sezioni devono seguire un filo logico (inquadramento → aspetti principali → implicazioni) e coprire tutte le sotto-domande.${m.stile === 'dibattito' ? '\nUna delle sezioni deve intitolarsi "Le due letture" e contrapporre esplicitamente le interpretazioni divergenti emerse dalle fonti, con i rispettivi sostenitori e argomenti.' : ''}`;
  return ollama.chiediJson({
    modello: modelloRedazione(m), sistema: sys, prompt, temperatura: 0.5, maxToken: 1400, signal,
    valida: d => {
      if (!d.titolo || !Array.isArray(d.sezioni) || d.sezioni.length < 3) throw new Error('struttura incompleta');
    },
  });
}

async function redattoreSezione(m, cfg, sezione, indice, totale, fonti, signal) {
  const lingua = NOMI_LINGUA[m.lingua];
  const sys = `Sei il REDATTORE di Segugio. Scrivi sezioni di report approfonditi, dense di fatti. Stile: ${STILI[m.stile]}. Scrivi in ${lingua}. Rispondi solo con il testo della sezione in Markdown semplice, senza preamboli.`;
  const prompt = `REPORT: ${m.report_bozza.titolo}
ARGOMENTO: ${m.argomento}

DOSSIER DELLE FONTI:
${dossierCompatto(fonti)}

SEZIONE ${indice + 1} DI ${totale}: "${sezione.titolo}"
OBIETTIVO DELLA SEZIONE: ${sezione.obiettivo}

Scrivi ORA il contenuto completo della sezione:
- 3-5 paragrafi ricchi di dettagli concreti (nomi, date, numeri, meccanismi) presi dal dossier;
- cita le fonti con [n] dopo le affermazioni, es. "…nel 2023 [2].";
- puoi usare un elenco puntato o una piccola tabella Markdown se aiuta la consultazione;
- non ripetere il titolo della sezione, non aggiungere conclusioni generali del report;
- non inventare fatti assenti dal dossier.`;
  return ollama.genera({
    modello: modelloRedazione(m), sistema: sys, prompt, temperatura: 0.65, maxToken: 1600, signal,
    onChunk: testo => hub.emetti(m.id, { tipo: 'bozza', sezione: sezione.id, titolo: sezione.titolo, testo }),
  });
}

async function redattoreFinale(m, fonti, signal) {
  const lingua = NOMI_LINGUA[m.lingua];
  const sys = `Sei il REDATTORE di Segugio. Completi il report con conclusioni e apparati consultabili. Scrivi in ${lingua}. Rispondi solo con JSON valido.`;
  const prompt = `REPORT: ${m.report_bozza.titolo}
ARGOMENTO: ${m.argomento}
SOTTO-DOMANDE INIZIALI: ${m.piano.sotto_domande.join(' | ')}

DOSSIER DELLE FONTI:
${dossierCompatto(fonti)}

LACUNE SEGNALATE DAL VERIFICATORE: ${(m.verifica?.lacune || []).join('; ') || 'nessuna'}

Completa il report. Rispondi con questo JSON:
{
  "conclusioni_md": "3-4 paragrafi in Markdown che rispondono alle sotto-domande e tirano le fila, con citazioni [n]",
  "prospettive_md": "1-2 paragrafi in Markdown su scenari futuri e questioni aperte (segnala le lacune informative)",
  "faq": [4-5 oggetti {"domanda": "...", "risposta": "risposta di 2-4 frasi con eventuali [n]"}],
  "glossario": [5-8 oggetti {"termine": "...", "definizione": "definizione di 1-2 frasi"}],
  "prossime_missioni": [3 oggetti {"argomento": "argomento di una prossima ricerca che approfondirebbe ciò che qui resta aperto", "perche": "una frase sul perché vale la pena"}]
}`;
  return ollama.chiediJson({
    modello: modelloRedazione(m), sistema: sys, prompt, temperatura: 0.5, maxToken: 1900, signal,
    valida: d => { if (!d.conclusioni_md || !Array.isArray(d.faq)) throw new Error('finale incompleto'); },
  });
}

async function confrontoEdizioni(m, riferimento, signal, tipo = 'edizione') {
  const compatta = r => [
    `Titolo: ${r.titolo}`,
    `Numeri chiave: ${(r.statistiche || []).map(s => `${s.valore} ${s.etichetta}`).join('; ')}`,
    `Conclusioni: ${String(r.conclusioni_md || '').slice(0, 900)}`,
  ].join('\n');
  const sys = "Sei l'agente CONFRONTO di Segugio. Confronti due dossier e riassumi differenze e conferme. Rispondi solo con JSON valido.";
  const prompt = tipo === 'modello'
    ? `ARGOMENTO: ${m.argomento}

DOSSIER GEMELLO (generato dal modello ${riferimento.modello}):
${compatta(riferimento.report)}

QUESTO DOSSIER (generato dal modello ${m.modello}):
${compatta(m.report)}

I due dossier sono stati generati da due modelli diversi sullo stesso argomento. Rispondi con: {"novita_md": "2-3 paragrafi in Markdown: su cosa i due modelli concordano (più affidabile), su cosa divergono (da verificare) e quale copre meglio l'argomento"}`
    : `ARGOMENTO: ${m.argomento}

EDIZIONE PRECEDENTE (${riferimento.conclusa?.slice(0, 10)}):
${compatta(riferimento.report)}

EDIZIONE NUOVA (oggi):
${compatta(m.report)}

Rispondi con: {"novita_md": "2-3 paragrafi in Markdown: cosa è nuovo, cosa è cambiato, cosa resta confermato rispetto all'edizione precedente"}`;
  return ollama.chiediJson({
    modello: modelloRedazione(m), sistema: sys, prompt, temperatura: 0.4, maxToken: 700, signal,
    valida: d => { if (!d.novita_md) throw new Error('novita mancanti'); },
  });
}

/* ================= COSTRUTTORI DETERMINISTICI ================= */

// Grafici: raggruppa i dati numerici degli analisti per unità.
function costruisciGrafici(fonti) {
  const punti = [];
  for (const f of fonti) {
    for (const d of f.analisi?.dati_numerici || []) {
      const v = Number(d.valore_numerico);
      if (!Number.isFinite(v) || v <= 0 || !d.etichetta) continue;
      punti.push({ etichetta: String(d.etichetta).slice(0, 60), valore: v, valore_testo: d.valore_testo || String(v), unita: (d.unita || '').slice(0, 20), fonte: f.n });
    }
  }
  const gruppi = new Map();
  for (const p of punti) {
    const k = p.unita.toLowerCase() || '(numero)';
    if (!gruppi.has(k)) gruppi.set(k, []);
    gruppi.get(k).push(p);
  }
  const grafici = [];
  for (const [unita, voci] of gruppi) {
    const viste = new Set();
    const pulite = voci.filter(v => {
      const k = v.etichetta.toLowerCase();
      if (viste.has(k)) return false;
      viste.add(k);
      return true;
    }).sort((a, b) => b.valore - a.valore).slice(0, 8);
    if (pulite.length >= 3) {
      const max = Math.max(...pulite.map(v => v.valore));
      const min = Math.min(...pulite.map(v => v.valore));
      if (max / Math.max(min, 1e-9) > 100000) continue;
      grafici.push({ titolo: `Dati a confronto${unita !== '(numero)' ? ` (${unita})` : ''}`, unita, voci: pulite });
    }
  }
  return grafici.slice(0, 2);
}

// Linea del tempo dagli eventi estratti dagli Analisti.
function costruisciTimeline(fonti) {
  const voci = [];
  const visti = new Set();
  for (const f of fonti) {
    for (const e of f.analisi?.eventi || []) {
      if (!e?.evento || !e?.data) continue;
      const match = /(\d{3,4})/.exec(String(e.data));
      const anno = match ? parseInt(match[1], 10) : null;
      if (anno !== null && (anno < 500 || anno > 2100)) continue;
      const chiave = `${anno}|${String(e.evento).toLowerCase().slice(0, 36)}`;
      if (visti.has(chiave)) continue;
      visti.add(chiave);
      voci.push({ data: String(e.data).slice(0, 24), anno, evento: String(e.evento).slice(0, 200), fonte: f.n });
    }
  }
  const datate = voci.filter(v => v.anno !== null).sort((a, b) => a.anno - b.anno);
  const senzaData = voci.filter(v => v.anno === null).slice(0, 3);
  const tutte = [...datate, ...senzaData].slice(0, 14);
  return tutte.length >= 4 ? tutte : [];
}

// Protagonisti: entità aggregate tra le fonti.
function costruisciEntita(fonti) {
  const mappa = new Map();
  for (const f of fonti) {
    for (const e of f.analisi?.entita || []) {
      const nome = String(e?.nome || '').trim();
      if (nome.length < 2 || nome.length > 60) continue;
      const k = nome.toLowerCase();
      if (!mappa.has(k)) mappa.set(k, { nome, tipo: e.tipo || 'altro', fonti: new Set(), conta: 0 });
      const voce = mappa.get(k);
      voce.fonti.add(f.n);
      voce.conta++;
    }
  }
  const lista = [...mappa.values()]
    .sort((a, b) => b.fonti.size - a.fonti.size || b.conta - a.conta)
    .slice(0, 12)
    .map(v => ({ nome: v.nome, tipo: v.tipo, fonti: [...v.fonti].sort((a, b) => a - b) }));
  return lista.length >= 3 ? lista : [];
}

// Matrice temi × fonti.
function costruisciMatrice(fonti) {
  const mappa = new Map();
  for (const f of fonti) {
    for (const t of f.analisi?.temi || []) {
      const k = String(t).trim().toLowerCase();
      if (k.length < 3 || k.length > 40) continue;
      if (!mappa.has(k)) mappa.set(k, new Set());
      mappa.get(k).add(f.n);
    }
  }
  const temi = [...mappa.entries()]
    .filter(([, s]) => s.size >= 2)
    .sort((a, b) => b[1].size - a[1].size)
    .slice(0, 6)
    .map(([tema, s]) => ({ tema, fonti: [...s].sort((a, b) => a - b) }));
  return temi.length >= 2 ? temi : [];
}

// Bilancio dei tipi di fonte + freschezza.
function costruisciBilancio(fonti) {
  const tipi = new Map();
  let mesiTot = 0;
  let datate = 0;
  const oggi = Date.now();
  for (const f of fonti) {
    const t = f.analisi?.tipo_fonte || 'altro';
    tipi.set(t, (tipi.get(t) || 0) + 1);
    if (f.data_pub) {
      datate++;
      mesiTot += Math.max(0, (oggi - new Date(f.data_pub).getTime()) / (30.44 * 86400000));
    }
  }
  const lista = [...tipi.entries()].sort((a, b) => b[1] - a[1]).map(([tipo, conta]) => ({ tipo, conta }));
  const deboli = (tipi.get('blog') || 0) + (tipi.get('commerciale') || 0);
  return {
    tipi: lista,
    avviso_qualita: deboli > fonti.length / 2,
    eta_media_mesi: datate ? Math.round(mesiTot / datate) : null,
    fonti_datate: datate,
  };
}

// Confidenza di una sezione: quante fonti diverse cita e quanto sono affidabili.
function confidenzaSezione(md, fonti) {
  const perN = new Map(fonti.map(f => [f.n, f]));
  const citate = new Set();
  let citazioni = 0;
  for (const match of String(md).matchAll(/\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\]/g)) {
    for (const n of match[1].split(/\s*,\s*/).map(x => parseInt(x, 10))) {
      if (perN.has(n)) { citate.add(n); citazioni++; }
    }
  }
  const aff = [...citate].map(n => perN.get(n).analisi?.affidabilita || 3);
  const media = aff.length ? aff.reduce((a, b) => a + b, 0) / aff.length : 0;
  const livello = citate.size >= 3 && media >= 3.5 ? 'alta' : citate.size >= 2 ? 'media' : 'bassa';
  return { livello, fonti_uniche: citate.size, citazioni, affidabilita_media: Math.round(media * 10) / 10 };
}

// Lettura di un feed RSS/Atom: le voci recenti diventano candidati prioritari.
async function leggiFeed(url, signal) {
  const r = await fetch(url, {
    headers: { 'User-Agent': 'Segugio/1.0 (lettore feed personale)' },
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const { load } = await import('cheerio');
  const $ = load(await r.text(), { xmlMode: true });
  const voci = [];
  $('item').each((_, el) => {
    const $el = $(el);
    voci.push({ titolo: $el.find('title').first().text().trim(), url: $el.find('link').first().text().trim(), snippet: $el.find('description').first().text().replace(/<[^>]+>/g, '').trim().slice(0, 200) });
  });
  if (voci.length === 0) {
    $('entry').each((_, el) => {
      const $el = $(el);
      voci.push({ titolo: $el.find('title').first().text().trim(), url: $el.find('link').attr('href') || '', snippet: $el.find('summary').first().text().trim().slice(0, 200) });
    });
  }
  return voci.filter(v => v.titolo && /^https?:\/\//.test(v.url)).slice(0, 5);
}

// Punteggio di solidità A-E: diversità, affidabilità, copertura, confidenza.
function calcolaPunteggio(m, valide, sezioni) {
  const domini = new Set(valide.map(f => f.dominio)).size;
  const diversita = Math.min(1, domini / Math.max(3, valide.length * 0.8));
  const aff = valide.reduce((a, f) => a + (f.analisi?.affidabilita || 3), 0) / valide.length;
  const copertura = (m.verifica?.voto_copertura || 3) / 5;
  const pesoConf = { alta: 1, media: 0.6, bassa: 0.25 };
  const conf = sezioni.reduce((a, s) => a + (pesoConf[s.confidenza?.livello] ?? 0.5), 0) / Math.max(1, sezioni.length);

  let cento = diversita * 20 + (aff / 5) * 25 + copertura * 25 + conf * 30;
  const motivi = [];
  if (m.report?.bilancio_fonti?.avviso_qualita) { cento -= 10; motivi.push('prevalenza di fonti blog o commerciali'); }
  if (valide.length < PROFILI[m.profondita].fonti) { cento -= 8; motivi.push(`raccolte ${valide.length} fonti su ${PROFILI[m.profondita].fonti} previste`); }
  if ((m.contraddittorio?.critiche || []).length >= 3) motivi.push('il contraddittorio ha sollevato diverse critiche: leggilo');
  if (domini >= valide.length - 1 && valide.length >= 4) motivi.push('buona diversità di domini');
  if (aff >= 4) motivi.push('affidabilità media delle fonti elevata');

  cento = Math.max(0, Math.min(100, Math.round(cento)));
  const lettera = cento >= 80 ? 'A' : cento >= 65 ? 'B' : cento >= 50 ? 'C' : cento >= 35 ? 'D' : 'E';
  return { lettera, cento, motivi: motivi.slice(0, 4) };
}

// Copertina e galleria dalle immagini raccolte.
function costruisciImmagini(fonti) {
  const galleria = [];
  for (const f of [...fonti].sort((a, b) => (b.analisi?.affidabilita || 0) - (a.analisi?.affidabilita || 0))) {
    for (const img of (f.immagini || []).slice(0, 3)) {
      galleria.push({ src: img.src, alt: img.alt || f.titolo, fonte: f.n });
      if (galleria.length >= 12) break;
    }
    if (galleria.length >= 12) break;
  }
  return { copertina: galleria[0] || null, galleria };
}

/* ================= PIPELINE ================= */

export async function eseguiMissione(id) {
  const m = store.carica(id);
  const cfg = PROFILI[m.profondita];
  const ac = new AbortController();
  inCorso.set(id, ac);
  const signal = ac.signal;
  const inizio = Date.now();

  try {
    // 1. PIANIFICAZIONE
    fase(m, 'pianificazione', 4, 'Lo Stratega prepara il piano di ricerca');
    registro(m, 'stratega', `Studio l'argomento: “${m.argomento.slice(0, 120)}”`);
    m.piano = await stratega(m, cfg, signal);
    registro(m, 'stratega', `Piano pronto: ${m.piano.query_ricerca.length} query, ${m.piano.sotto_domande.length} sotto-domande`);
    for (const q of m.piano.query_ricerca) registro(m, 'stratega', `→ query: “${q}”`);
    store.salva(m);
    controlla(signal);

    // 2. RICERCA
    fase(m, 'ricerca', 12, "L'Esploratore perlustra il web");
    let candidati = [];
    for (const q of m.piano.query_ricerca.slice(0, cfg.query + 2)) {
      controlla(signal);
      if (candidati.length >= cfg.fonti * 3) {
        registro(m, 'esploratore', 'Candidati sufficienti: risparmio le query rimanenti.');
        break;
      }
      registro(m, 'esploratore', `Cerco: “${q}”`);
      try {
        const r = await cerca(q, signal);
        registro(m, 'esploratore', `${r.length} risultati per “${q}”${r.motore ? ` (via ${r.motore})` : ''}`);
        candidati.push(...r);
      } catch (e) {
        registro(m, 'esploratore', `Ricerca fallita per “${q}”: ${e.message}`);
      }
      await new Promise(r => setTimeout(r, 700 + Math.random() * 800));
    }
    const visti = new Set();
    candidati = candidati.filter(c => {
      const k = c.url.replace(/[#?].*$/, '').replace(/\/$/, '');
      if (visti.has(k)) return false;
      visti.add(k);
      return true;
    });

    // feed di settore selezionati dall'utente: voci recenti come candidati prioritari
    const daFeed = [];
    for (const fu of m.feeds || []) {
      controlla(signal);
      try {
        const voci = await leggiFeed(fu, signal);
        daFeed.push(...voci);
        registro(m, 'esploratore', `Feed ${dominio(fu)}: ${voci.length} voci recenti`);
      } catch (e) {
        registro(m, 'esploratore', `Feed ${dominio(fu)} non leggibile: ${e.message}`);
      }
    }

    const forzate = [
      ...m.urls_utente.map(u => ({ titolo: dominio(u), url: u, snippet: 'URL indicato dall’utente' })),
      ...daFeed,
    ];
    if (candidati.length === 0 && forzate.length === 0 && m.fonti_locali.length === 0) {
      throw new Error('Nessun risultato di ricerca: verifica la connessione a internet o riformula l’argomento.');
    }

    let ordinati = candidati;
    if (candidati.length > cfg.fonti) {
      registro(m, 'esploratore', `Seleziono le ${cfg.fonti} fonti migliori tra ${candidati.length} candidate…`);
      try {
        const { indici, criterio } = await esploratore(m, cfg, candidati, signal);
        const scelti = indici.map(i => candidati[i]);
        const resto = candidati.filter((_, i) => !indici.includes(i));
        ordinati = [...scelti, ...resto];
        if (criterio) registro(m, 'esploratore', `Criterio: ${criterio}`);
      } catch (e) {
        registro(m, 'esploratore', `Selezione automatica non riuscita (${e.message}), uso l'ordine di ricerca`);
      }
    }
    // retrocedi i domini notoriamente ostici allo scraping, max 2 per dominio
    ordinati = [...ordinati.filter(c => !OSTICI.test(c.url)), ...ordinati.filter(c => OSTICI.test(c.url))];
    const perDominio = new Map();
    ordinati = ordinati.filter(c => {
      const d = dominio(c.url);
      const n = perDominio.get(d) || 0;
      if (n >= 2) return false;
      perDominio.set(d, n + 1);
      return true;
    });
    const codaFonti = [...forzate, ...ordinati];

    // 3. RACCOLTA
    fase(m, 'raccolta', 22, 'Il Raccoglitore scarica le pagine');
    const fonti = [];
    const dirCassaforte = path.join(DIR_CASSAFORTE, m.id);

    // documenti locali forniti dall'utente: entrano subito, senza scraping
    for (const fl of m.fonti_locali) {
      fonti.push({
        n: fonti.length + 1, url: null, dominio: 'documento locale', titolo: fl.nome,
        descrizione: '', testo: (m.oscura_pii ? oscuraPii(fl.testo) : fl.testo).slice(0, cfg.maxCharFonte),
        immagini: [], data_pub: null, ok: true, locale: true,
      });
      registro(m, 'raccoglitore', `📄 Documento locale acquisito: ${fl.nome}`);
    }

    const raccogliUno = async c => {
      registro(m, 'raccoglitore', `Scarico ${dominio(c.url)}…`);
      try {
        const p = await raccogli(c.url, signal, cfg.maxCharFonte);
        const n = fonti.length + 1;
        try {
          // cassaforte: copia integrale della pagina, sopravvive al link rot
          fs.mkdirSync(dirCassaforte, { recursive: true });
          fs.writeFileSync(path.join(dirCassaforte, `f${n}.html`), p.html || '');
        } catch { /* la cassaforte è un extra, non un requisito */ }
        fonti.push({
          n,
          url: c.url,
          dominio: dominio(c.url),
          titolo: p.titolo || c.titolo,
          descrizione: p.descrizione,
          testo: m.oscura_pii ? oscuraPii(p.testo) : p.testo,
          immagini: p.immagini || [],
          data_pub: p.data_pub || null,
          hash_testo: createHash('sha256').update(p.testo).digest('hex'),
          snapshot: true,
          ok: true,
        });
        const extra = [
          p.strategia !== 'diretta' ? `via ${p.strategia}` : '',
          p.immagini?.length ? `${p.immagini.length} immagini` : '',
          p.data_pub ? `del ${p.data_pub}` : '',
        ].filter(Boolean).join(', ');
        registro(m, 'raccoglitore', `✓ ${dominio(c.url)} — ${p.testo.length.toLocaleString('it-IT')} caratteri${extra ? ` (${extra})` : ''}`);
        hub.emetti(m.id, { tipo: 'conteggi', fonti_ok: fonti.length, fonti_obiettivo: cfg.fonti });
        return true;
      } catch (e) {
        registro(m, 'raccoglitore', `✗ ${dominio(c.url)}: ${e.message}`);
        return false;
      }
    };

    let tentate = 0;
    for (const c of codaFonti) {
      if (fonti.length >= cfg.fonti || tentate >= cfg.fonti * 3 + 4) break;
      controlla(signal);
      tentate++;
      await raccogliUno(c);
    }

    // AGENTE TRADUTTORE: se il bottino è magro, riprova con query in inglese
    if (!m.aereo && fonti.length < Math.ceil(cfg.fonti / 2)) {
      registro(m, 'traduttore', 'Poche fonti raccolte: traduco la ricerca in inglese…');
      try {
        const t = await ollama.chiediJson({
          modello: modelloPer(m, 'stratega'),
          sistema: 'Sei il TRADUTTORE di Segugio. Rispondi solo con JSON valido.',
          prompt: `Trasforma questo argomento di ricerca in 2 query di ricerca web in inglese, brevi (3-6 parole), diverse tra loro:\nARGOMENTO: ${m.argomento}\nRispondi con: {"query": ["...", "..."]}`,
          temperatura: 0.3, maxToken: 150, signal,
          valida: d => { if (!Array.isArray(d.query) || d.query.length === 0) throw new Error('query mancanti'); },
        });
        for (const q of t.query.slice(0, 2)) {
          if (fonti.length >= cfg.fonti) break;
          controlla(signal);
          registro(m, 'traduttore', `Cerco (EN): “${q}”`);
          const ris = await cerca(q, signal).catch(() => []);
          for (const c of ris.slice(0, 5)) {
            if (fonti.length >= cfg.fonti) break;
            if (fonti.some(f => f.url === c.url)) continue;
            controlla(signal);
            await raccogliUno(c);
          }
        }
      } catch (e) {
        if (signal.aborted) throw new Annullata();
        registro(m, 'traduttore', `Recupero in inglese non riuscito: ${e.message}`);
      }
    }

    if (fonti.length === 0) throw new Error('Nessuna pagina scaricabile tra le fonti trovate. Riprova o aggiungi URL manualmente.');
    if (m.aereo) registro(m, 'segugio', '🛫 Modalità aereo: da qui in poi la missione non tocca più la rete.');
    if (m.oscura_pii) registro(m, 'segugio', '🕶 Oscuramento PII attivo: email e telefoni rimossi dai testi.');
    m.fonti = fonti.map(f => ({ ...f }));
    store.salva(m);

    // 4. ANALISI
    fase(m, 'analisi', 32, "L'Analista studia le fonti");
    let fatte = 0;
    for (const f of m.fonti) {
      controlla(signal);
      registro(m, 'analista', `Analizzo fonte [${f.n}] ${f.dominio}…`);
      try {
        f.analisi = await analista(m, cfg, f, signal);
        if (f.analisi.pertinente === false) {
          registro(m, 'analista', `Fonte [${f.n}] scartata: non pertinente`);
        } else {
          registro(m, 'analista', `✓ Fonte [${f.n}]: ${(f.analisi.punti_chiave || []).length} punti, ${(f.analisi.dati_numerici || []).length} dati, ${(f.analisi.eventi || []).length} eventi, ${(f.analisi.entita || []).length} entità`);
        }
      } catch (e) {
        if (signal.aborted) throw new Annullata();
        f.analisi = { pertinente: false, errore: e.message };
        registro(m, 'analista', `✗ Fonte [${f.n}]: ${e.message}`);
      }
      fatte++;
      fase(m, 'analisi', 32 + Math.round((fatte / m.fonti.length) * 22), `L'Analista studia le fonti (${fatte}/${m.fonti.length})`);
    }
    const valide = m.fonti.filter(f => f.analisi && f.analisi.pertinente !== false);
    if (valide.length === 0) throw new Error('Nessuna fonte è risultata pertinente. Prova a riformulare l’argomento.');

    // CACCIATORE DI NUMERI: se i dati quantitativi scarseggiano, caccia mirata
    const totDati = valide.reduce((a, f) => a + (f.analisi?.dati_numerici || []).length, 0);
    if (!m.aereo && totDati < 5) {
      fase(m, 'analisi', 56, 'Il Cacciatore di numeri cerca dati quantitativi');
      registro(m, 'cacciatore', `Solo ${totDati} dati numerici nel dossier: caccia mirata a statistiche…`);
      try {
        const ris = await cerca(`${m.argomento.slice(0, 70)} statistiche dati`, signal);
        let aggiunte = 0;
        for (const c of ris) {
          if (aggiunte >= 2) break;
          if (m.fonti.some(f => f.url === c.url)) continue;
          controlla(signal);
          try {
            const p = await raccogli(c.url, signal, cfg.maxCharFonte);
            const f = {
              n: m.fonti.length + 1, url: c.url, dominio: dominio(c.url), titolo: p.titolo || c.titolo,
              descrizione: p.descrizione, testo: m.oscura_pii ? oscuraPii(p.testo) : p.testo,
              immagini: p.immagini || [], data_pub: p.data_pub || null,
              hash_testo: createHash('sha256').update(p.testo).digest('hex'), ok: true,
            };
            f.analisi = await analista(m, cfg, f, signal);
            if (f.analisi.pertinente !== false && (f.analisi.dati_numerici || []).length > 0) {
              m.fonti.push(f);
              valide.push(f);
              aggiunte++;
              registro(m, 'cacciatore', `✓ ${f.dominio}: +${f.analisi.dati_numerici.length} dati numerici`);
            } else {
              registro(m, 'cacciatore', `✗ ${f.dominio}: niente dati utili`);
            }
          } catch (e) {
            if (signal.aborted) throw new Annullata();
            registro(m, 'cacciatore', `✗ ${dominio(c.url)}: ${e.message}`);
          }
        }
      } catch (e) {
        if (e instanceof Annullata) throw e;
        registro(m, 'cacciatore', `Caccia non riuscita: ${e.message}`);
      }
    }

    valide.forEach((f, i) => { f.n = i + 1; });
    store.salva(m);

    // 5. VERIFICA
    fase(m, 'verifica', 58, 'Il Verificatore incrocia le fonti');
    registro(m, 'verificatore', `Confronto ${valide.length} fonti…`);
    try {
      m.verifica = await verificatore(m, valide, signal);
      registro(m, 'verificatore', `✓ ${m.verifica.convergenze.length} convergenze, ${(m.verifica.divergenze || []).length} divergenze, copertura ${m.verifica.voto_copertura}/5`);
    } catch (e) {
      if (signal.aborted) throw new Annullata();
      m.verifica = null;
      registro(m, 'verificatore', `Verifica non riuscita: ${e.message} (proseguo comunque)`);
    }
    store.salva(m);

    // 6. CONTRADDITTORIO
    fase(m, 'contraddittorio', 62, "L'Avvocato del Diavolo attacca il dossier");
    registro(m, 'avvocato', 'Cerco punti deboli, bias e affermazioni fragili…');
    try {
      m.contraddittorio = await avvocatoDelDiavolo(m, valide, signal);
      registro(m, 'avvocato', `✓ ${m.contraddittorio.critiche.length} critiche, ${(m.contraddittorio.bias_possibili || []).length} bias possibili, ${(m.contraddittorio.da_verificare || []).length} affermazioni da verificare`);
    } catch (e) {
      if (signal.aborted) throw new Annullata();
      m.contraddittorio = null;
      registro(m, 'avvocato', `Contraddittorio non riuscito: ${e.message} (proseguo comunque)`);
    }
    store.salva(m);

    // 7. STRUTTURA
    fase(m, 'struttura', 66, 'Il Redattore progetta il report');
    registro(m, 'redattore', 'Progetto titolo, abstract e scaletta…');
    try {
      m.report_bozza = await architetto(m, cfg, valide, signal);
    } catch (e) {
      if (signal.aborted) throw new Annullata();
      registro(m, 'redattore', `Struttura automatica non riuscita (${e.message}), uso le sotto-domande come scaletta`);
      m.report_bozza = {
        titolo: m.argomento.slice(0, 80),
        sottotitolo: 'Dossier di ricerca',
        abstract: m.piano.obiettivo,
        temi: [],
        statistiche: [],
        sezioni: m.piano.sotto_domande.slice(0, cfg.sezioni).map((d, i) => ({ id: `s${i + 1}`, titolo: d, obiettivo: d, fonti: [] })),
      };
    }
    m.report_bozza.sezioni = (m.report_bozza.sezioni || []).slice(0, cfg.sezioni + 2).map((s, i) => ({ ...s, id: `s${i + 1}` }));
    registro(m, 'redattore', `Scaletta: ${m.report_bozza.sezioni.map(s => s.titolo).join(' · ')}`);
    store.salva(m);

    // 8. REDAZIONE
    const sezioni = [];
    const tot = m.report_bozza.sezioni.length;
    for (let i = 0; i < tot; i++) {
      controlla(signal);
      const s = m.report_bozza.sezioni[i];
      fase(m, 'redazione', 68 + Math.round((i / tot) * 24), `Il Redattore scrive: ${s.titolo} (${i + 1}/${tot})`);
      registro(m, 'redattore', `Scrivo la sezione ${i + 1}/${tot}: “${s.titolo}”`);
      try {
        const testo = await redattoreSezione(m, cfg, s, i, tot, valide, signal);
        const md = testo.trim();
        sezioni.push({ id: s.id, titolo: s.titolo, contenuto_md: md, confidenza: confidenzaSezione(md, valide) });
      } catch (e) {
        if (signal.aborted) throw new Annullata();
        registro(m, 'redattore', `✗ Sezione “${s.titolo}”: ${e.message}`);
        sezioni.push({ id: s.id, titolo: s.titolo, contenuto_md: '_Sezione non generata per un errore del modello._', confidenza: { livello: 'bassa', fonti_uniche: 0, citazioni: 0, affidabilita_media: 0 } });
      }
    }

    // 9. FINALE
    fase(m, 'finale', 94, 'Il Redattore completa conclusioni e apparati');
    registro(m, 'redattore', 'Scrivo conclusioni, FAQ, glossario e missioni consigliate…');
    let finale = { conclusioni_md: '', prospettive_md: '', faq: [], glossario: [], prossime_missioni: [] };
    try {
      finale = await redattoreFinale(m, valide, signal);
    } catch (e) {
      if (signal.aborted) throw new Annullata();
      registro(m, 'redattore', `Apparati finali non riusciti: ${e.message}`);
    }

    const statistiche = (m.report_bozza.statistiche || [])
      .filter(s => s && s.valore && s.etichetta).slice(0, 6);
    const { copertina, galleria } = costruisciImmagini(valide);

    m.report = {
      titolo: m.report_bozza.titolo,
      sottotitolo: m.report_bozza.sottotitolo || '',
      abstract: m.report_bozza.abstract || '',
      temi: (m.report_bozza.temi || []).slice(0, 6),
      statistiche,
      grafici: costruisciGrafici(valide),
      timeline: costruisciTimeline(valide),
      protagonisti: costruisciEntita(valide),
      matrice_temi: costruisciMatrice(valide),
      bilancio_fonti: costruisciBilancio(valide),
      copertina,
      galleria,
      sezioni,
      conclusioni_md: finale.conclusioni_md || '',
      prospettive_md: finale.prospettive_md || '',
      faq: (finale.faq || []).slice(0, 6),
      glossario: (finale.glossario || []).slice(0, 10),
      prossime_missioni: (finale.prossime_missioni || []).filter(p => p?.argomento).slice(0, 3),
    };
    m.report.aereo = m.aereo;
    m.report.pii_oscurata = m.oscura_pii;
    m.report.punteggio = calcolaPunteggio(m, valide, sezioni);
    registro(m, 'segugio', `Punteggio di solidità: ${m.report.punteggio.lettera} (${m.report.punteggio.cento}/100)`);

    // 10. CONFRONTO: edizione precedente oppure dossier gemello (altro modello)
    const rif = m.parent_id ? { miss: store.carica(m.parent_id), tipo: 'edizione' }
      : m.gemella_di ? { miss: store.carica(m.gemella_di), tipo: 'modello' } : null;
    if (rif?.miss?.report) {
      fase(m, 'confronto', 97, rif.tipo === 'modello' ? 'Confronto tra i due modelli' : "Confronto con l'edizione precedente");
      registro(m, 'confronto', rif.tipo === 'modello'
        ? `Confronto con il dossier gemello generato da ${rif.miss.modello}…`
        : `Confronto con l'edizione ${rif.miss.edizione || 1} del ${rif.miss.conclusa?.slice(0, 10)}…`);
      try {
        const c = await confrontoEdizioni(m, rif.miss, signal, rif.tipo);
        m.report.novita_md = c.novita_md;
        m.report.tipo_confronto = rif.tipo;
        registro(m, 'confronto', '✓ Confronto riassunto nel report');
      } catch (e) {
        if (signal.aborted) throw new Annullata();
        registro(m, 'confronto', `Confronto non riuscito: ${e.message}`);
      }
    }

    for (const f of m.fonti) f.testo = (f.testo || '').slice(0, 1500);
    delete m.candidati;

    m.stato = 'completata';
    m.fase = 'conclusa';
    m.conclusa = new Date().toISOString();
    m.durata_ms = Date.now() - inizio;
    // impronta di integrità: prova che il report non è stato alterato dopo la generazione
    m.impronta = {
      algoritmo: 'SHA-256',
      hash: createHash('sha256').update(JSON.stringify(m.report)).digest('hex'),
      calcolata: m.conclusa,
    };
    store.salva(m);
    registro(m, 'segugio', `Missione completata in ${Math.max(1, Math.round(m.durata_ms / 60000))} minuti. Report pronto.`);
    fase(m, 'conclusa', 100, 'Report pronto');
    hub.emetti(m.id, { tipo: 'fine', stato: 'completata' });
    notificaMac('Segugio — dossier pronto 🐾', m.report.titolo || m.argomento);
  } catch (e) {
    m.durata_ms = Date.now() - inizio;
    m.conclusa = new Date().toISOString();
    if (e instanceof Annullata || signal.aborted) {
      m.stato = 'annullata';
      registro(m, 'segugio', 'Missione annullata dall’utente.');
    } else {
      m.stato = 'errore';
      m.errore = e.message;
      registro(m, 'segugio', `Missione interrotta: ${e.message}`);
      notificaMac('Segugio — missione interrotta', e.message);
    }
    store.salva(m);
    hub.emetti(m.id, { tipo: 'fine', stato: m.stato, errore: m.errore || null });
  } finally {
    inCorso.delete(id);
    avviaProssima();
  }
}

/* ================= CHIEDI AL DOSSIER ================= */

export async function chiediAlDossier(m, domanda) {
  const fonti = (m.fonti || []).filter(f => f.analisi && f.analisi.pertinente !== false);
  const contesto = [
    `TITOLO: ${m.report.titolo}`,
    `ABSTRACT: ${m.report.abstract}`,
    `DOSSIER DELLE FONTI:\n${dossierCompatto(fonti)}`,
    `CONCLUSIONI: ${String(m.report.conclusioni_md || '').slice(0, 1200)}`,
  ].join('\n\n');
  const lingua = NOMI_LINGUA[m.lingua] || 'italiano';
  const sys = `Sei il BIBLIOTECARIO di Segugio. Rispondi alle domande usando ESCLUSIVAMENTE il dossier fornito, citando le fonti con [n]. Se il dossier non contiene la risposta, dillo chiaramente e suggerisci cosa cercare. Rispondi in ${lingua}, in modo diretto (3-6 frasi).`;
  const prompt = `${contesto}\n\nDOMANDA DEL LETTORE: ${domanda}\n\nRisposta:`;
  return ollama.genera({ modello: m.modello, sistema: sys, prompt, temperatura: 0.3, maxToken: 420 });
}

// Modalità Socratica: domande di chiarimento prima di lanciare la missione.
export async function domandeSocratiche(argomento, modello) {
  return ollama.chiediJson({
    modello,
    sistema: "Sei un ricercatore esperto: prima di iniziare una ricerca fai le domande giuste per affinare l'obiettivo. Rispondi solo con JSON valido.",
    prompt: `Un utente vuole un dossier di ricerca su:\n"${argomento}"\n\nFai 3 domande di chiarimento brevi e concrete che, se risposte, renderebbero il dossier molto più mirato (es. scopo della ricerca, ambito geografico o temporale, taglio desiderato). Rispondi con: {"domande": ["...", "...", "..."]}`,
    temperatura: 0.5,
    maxToken: 300,
    valida: d => { if (!Array.isArray(d.domande) || d.domande.length === 0) throw new Error('domande mancanti'); },
  });
}

export function profili() {
  return Object.fromEntries(Object.entries(PROFILI).map(([k, v]) => [k, { fonti: v.fonti, sezioni: v.sezioni, minuti: v.minuti }]));
}
