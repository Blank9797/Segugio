/* Utility e stato condivisi tra le viste */
import { esc, mdAHtml, mdInline, mdATesto } from '/condivisi/markdown.js';
import { t, linguaUI, LOCALI, LINGUE_UI, impostaLinguaUI } from './i18n.js';
export { esc, mdAHtml, mdInline, mdATesto, t, LINGUE_UI, impostaLinguaUI };
export { linguaUI } from './i18n.js';
export const localeUI = () => LOCALI[linguaUI] || 'it-IT';

export const $vista = document.getElementById('vista');
export const $toast = document.getElementById('toast');
export const $tooltip = document.getElementById('tooltip');

export const AGENTI = [
  { id: 'stratega', faccia: '🧭', nome: 'Stratega', ruolo: 'pianifica la ricerca' },
  { id: 'esploratore', faccia: '🔎', nome: 'Esploratore', ruolo: 'perlustra il web' },
  { id: 'raccoglitore', faccia: '🕸️', nome: 'Raccoglitore', ruolo: 'scarica le pagine' },
  { id: 'analista', faccia: '🔬', nome: 'Analista', ruolo: 'estrae fatti e dati' },
  { id: 'verificatore', faccia: '⚖️', nome: 'Verificatore', ruolo: 'incrocia le fonti' },
  { id: 'avvocato', faccia: '😈', nome: 'Avvocato', ruolo: 'attacca il dossier' },
  { id: 'redattore', faccia: '✍️', nome: 'Redattore', ruolo: 'scrive il dossier' },
];
export const FASE_AGENTE = {
  in_coda: -1, pianificazione: 0, ricerca: 1, raccolta: 2, analisi: 3,
  verifica: 4, contraddittorio: 5, struttura: 6, redazione: 6, finale: 6, confronto: 6, conclusa: 7,
};
export const NOMI_FASE = {
  in_coda: 'In coda', pianificazione: 'Pianificazione', ricerca: 'Ricerca web', raccolta: 'Raccolta pagine',
  analisi: 'Analisi fonti', verifica: 'Verifica incrociata', contraddittorio: 'Contraddittorio',
  struttura: 'Struttura del report', redazione: 'Redazione', finale: 'Apparati finali',
  confronto: 'Confronto edizioni', conclusa: 'Conclusa',
};
export const NOMI_PROFONDITA = { rapida: 'Rapida', standard: 'Standard', approfondita: 'Approfondita' };
export const NOMI_STILE = { divulgativo: 'Divulgativo', tecnico: 'Tecnico', executive: 'Executive', dibattito: 'Dibattito', confronto: 'Confronto A/B' };

export const stato = {
  salute: { ollama: false, modelli: [], predefinito: null, profili: {}, missione_in_corso: null, lan_url: null },
  pulizie: [],
};

export function toast(msg, errore = false) {
  $toast.textContent = msg;
  $toast.classList.toggle('errore', errore);
  $toast.hidden = false;
  clearTimeout($toast._t);
  $toast._t = setTimeout(() => { $toast.hidden = true; }, 4200);
}

export async function api(percorso, opzioni) {
  const r = await fetch(percorso, opzioni);
  const dato = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(dato.errore || `errore ${r.status}`); e.dato = dato; throw e; }
  return dato;
}

export function fmtData(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString(localeUI(), { day: 'numeric', month: 'short', year: 'numeric' });
}
export function fmtOra(iso) {
  return new Date(iso).toLocaleTimeString(localeUI(), { hour: '2-digit', minute: '2-digit' });
}
export function fmtDurata(ms) {
  if (!ms) return '—';
  const min = Math.round(ms / 60000);
  if (min < 1) return t('meno di un minuto');
  if (min < 60) return t('{n} min', { n: min });
  return t('{h} h {m} min', { h: Math.floor(min / 60), m: min % 60 });
}
export function fmtNum(v) {
  const loc = localeUI();
  if (linguaUI === 'ja') {
    // in giapponese si conta per 万 (10⁴) e 億 (10⁸)
    if (Math.abs(v) >= 1e8) return (v / 1e8).toLocaleString(loc, { maximumFractionDigits: 1 }) + '億';
    if (Math.abs(v) >= 1e4) return (v / 1e4).toLocaleString(loc, { maximumFractionDigits: 1 }) + '万';
    return v.toLocaleString(loc, { maximumFractionDigits: 2 });
  }
  if (Math.abs(v) >= 1e9) return (v / 1e9).toLocaleString(loc, { maximumFractionDigits: 1 }) + (linguaUI === 'it' ? ' mld' : 'B');
  if (Math.abs(v) >= 1e6) return (v / 1e6).toLocaleString(loc, { maximumFractionDigits: 1 }) + (linguaUI === 'it' ? ' mln' : 'M');
  if (Math.abs(v) >= 1e4) return Math.round(v / 1000).toLocaleString(loc) + (linguaUI === 'it' ? ' mila' : 'k');
  return v.toLocaleString(loc, { maximumFractionDigits: 2 });
}

export function mostraTooltip(html, x, y) {
  $tooltip.innerHTML = html;
  $tooltip.hidden = false;
  const lx = Math.min(x + 14, window.innerWidth - $tooltip.offsetWidth - 10);
  const ly = Math.min(y + 16, window.innerHeight - $tooltip.offsetHeight - 10);
  $tooltip.style.left = `${lx}px`;
  $tooltip.style.top = `${ly}px`;
}
export function nascondiTooltip() { $tooltip.hidden = true; }

export async function aggiornaSalute() {
  const chip = document.getElementById('salute-chip');
  try {
    stato.salute = await api('/api/salute');
    chip.classList.toggle('ok', stato.salute.ollama);
    chip.classList.toggle('ko', !stato.salute.ollama);
    chip.querySelector('.salute-testo').textContent = stato.salute.ollama
      ? (stato.salute.predefinito || 'Ollama') : t('Ollama spento');
  } catch {
    chip.classList.remove('ok');
    chip.classList.add('ko');
    chip.querySelector('.salute-testo').textContent = t('server offline');
  }
}

export function cardMissione(m) {
  const destinazione = m.stato === 'completata' ? `#/report/${m.id}` : `#/missione/${m.id}`;
  const badge = {
    completata: t('✓ completata'), in_corso: t('● in corso'), in_coda: t('⏸ in coda'),
    errore: t('✗ errore'), annullata: t('◌ annullata'),
  }[m.stato] || m.stato;
  return `
  <a class="card-missione" href="${destinazione}" data-id="${m.id}">
    <h3>${esc(m.titolo || m.argomento)}</h3>
    ${m.titolo ? `<span class="argomento">${esc(m.argomento.slice(0, 110))}</span>` : ''}
    <span class="meta">
      <span class="chip stato-${m.stato}">${badge}</span>
      ${m.punteggio ? `<span class="chip punteggio-mini p-${m.punteggio}" title="${t('Punteggio di solidità')}">${m.punteggio}</span>` : ''}
      <span class="chip">${t(NOMI_PROFONDITA[m.profondita] || m.profondita)}</span>
      ${m.cartella ? `<span class="chip cartella-chip">📁 ${esc(m.cartella)}</span>` : ''}
      ${m.edizione > 1 ? `<span class="chip">${t('ed. {n}', { n: m.edizione })}</span>` : ''}
      ${m.gemella_di ? `<span class="chip">${t('👯 gemello')}</span>` : ''}
      ${m.aereo ? `<span class="chip" title="${t('Analisi condotta offline')}">🛫</span>` : ''}
      ${m.sorvegliata ? `<span class="chip" title="${t('Sorvegliato dal Cronista: nuove edizioni automatiche')}">⏰</span>` : ''}
      ${m.n_fonti ? `<span class="chip">${t('{n} fonti', { n: m.n_fonti })}</span>` : ''}
      <span>${fmtData(m.creata)}</span>
    </span>
    <button class="elimina" title="${t('Elimina missione')}" data-elimina="${m.id}">🗑</button>
    <button class="assegna-cartella" title="${t('Assegna a una cartella')}" data-cartella-per="${m.id}">📁</button>
  </a>`;
}
