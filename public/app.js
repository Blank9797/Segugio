/* SEGUGIO — router, home, archivio e plancia missione (UI trilingue) */
import {
  $vista, esc, api, toast, stato, aggiornaSalute, cardMissione, mdAHtml,
  AGENTI, FASE_AGENTE, NOMI_FASE, NOMI_PROFONDITA, NOMI_STILE, fmtData, fmtOra,
  t, LINGUE_UI, impostaLinguaUI, linguaUI,
} from './comune.js';
import { vistaReport, vistaReplay } from './report.js';

function pulisciVista() {
  for (const fn of stato.pulizie) { try { fn(); } catch { /* ignora */ } }
  stato.pulizie = [];
  document.body.classList.remove('modo-focus');
}

function aggiornaTopbar() {
  document.querySelector('.brand-sub').textContent = t('intelligence locale');
  const [aHome, aArchivio, aDatabook] = document.querySelectorAll('.nav a');
  aHome.textContent = t('Nuova missione');
  aArchivio.textContent = t('Archivio');
  aDatabook.textContent = t('Databook');
  document.getElementById('salute-chip').title = t('Stato di Ollama');
}

function rotta() {
  const h = location.hash.replace(/^#/, '') || '/';
  const [, prima, id] = h.split('/');
  document.querySelectorAll('.nav a').forEach(a => {
    a.classList.toggle('attiva', (a.dataset.rotta === 'home' && !prima) || a.dataset.rotta === prima);
  });
  pulisciVista();
  window.scrollTo(0, 0);
  if (prima === 'missione' && id) return vistaMissione(id);
  if (prima === 'report' && id) return vistaReport(id);
  if (prima === 'replay' && id) return vistaReplay(id);
  if (prima === 'archivio') return vistaArchivio();
  if (prima === 'databook') return vistaDatabook();
  return vistaHome();
}
window.addEventListener('hashchange', rotta);

/* ============================================================ HOME */
const CHIAVE_BOZZA = 'segugio-bozza';
const CHIAVE_PRESET = 'segugio-preset';

function leggiJson(chiave, fallback) {
  try { return JSON.parse(localStorage.getItem(chiave)) ?? fallback; } catch { return fallback; }
}

async function vistaHome() {
  await aggiornaSalute();
  const [missioni, feeds] = await Promise.all([
    api('/api/missioni').catch(() => []),
    api('/api/feeds').catch(() => []),
  ]);
  const recenti = missioni.filter(m => m.stato === 'completata').slice(0, 4);
  const attive = missioni.filter(m => m.stato === 'in_corso' || m.stato === 'in_coda');
  const salute = stato.salute;
  const profili = salute.profili || {};
  const preset = leggiJson(CHIAVE_PRESET, []);
  const prefill = leggiJson('segugio-prefill', null);
  localStorage.removeItem('segugio-prefill');
  const bozza = prefill || leggiJson(CHIAVE_BOZZA, {});
  const modelloScelto = bozza.modello && salute.modelli.includes(bozza.modello) ? bozza.modello
    : (localStorage.getItem('segugio-modello') && salute.modelli.includes(localStorage.getItem('segugio-modello'))
      ? localStorage.getItem('segugio-modello') : salute.predefinito);
  const opzioniModello = (selezionato, vuota = false) =>
    (vuota ? `<option value="">${t('predefinito')}</option>` : '')
    + salute.modelli.map(x => `<option value="${esc(x)}" ${x === selezionato ? 'selected' : ''}>${esc(x)}</option>`).join('');
  let fontiLocali = [];

  $vista.innerHTML = `
  <div class="contenitore">
    <div class="hero">
      <h1>${t('Libera la <span class="accento">muta</span>.')}</h1>
      <p>${t('Sette agenti su modello locale pianificano la ricerca, fiutano il web, incrociano le fonti, attaccano il dossier e lo riscrivono meglio. Report con immagini, grafici, timeline e chat integrata. Tutto sul tuo Mac, nessuna API a pagamento.')}</p>
      <div class="agenti-fila">${AGENTI.map(a => `<span class="agente-tag">${a.faccia} ${t(a.nome)}</span>`).join('')}</div>
    </div>

    ${!salute.ollama ? `<div class="avviso errore">${t('<strong>Ollama non risponde.</strong> Avvialo in un terminale con <code>ollama serve</code>, poi ricarica. Se non hai modelli: <code>ollama pull gemma3:4b</code>')}</div>` : ''}
    ${attive.map(a => `<div class="avviso">🐾 ${a.stato === 'in_coda' ? t('In coda:') : t('In corso:')} <strong>${esc(a.argomento.slice(0, 90))}</strong> — <a href="#/missione/${a.id}">${t('vai alla plancia')}</a></div>`).join('')}

    <form class="pannello form-missione" id="form-missione">
      ${preset.length ? `
      <div class="riga-preset">
        <span class="etichetta-preset">${t('Preset:')}</span>
        ${preset.map((p, i) => `<button type="button" class="chip chip-preset" data-preset="${i}" title="${esc(p.argomento || '')}">${esc(p.nome)}</button>`).join('')}
        <button type="button" class="chip chip-preset elimina-preset" data-svuota-preset title="${t('Elimina tutti i preset')}">✕</button>
      </div>` : ''}
      <div class="campo">
        <label for="campo-argomento">${t('Argomento della missione')}</label>
        <textarea id="campo-argomento" placeholder="${t('Es. Il mercato europeo delle auto elettriche nel 2026: numeri, protagonisti e prospettive')}" required>${esc(bozza.argomento || '')}</textarea>
        <span class="suggerimento">${t("Più l'argomento è preciso, più il dossier sarà affilato.")}
          <button type="button" class="chip chip-preset" id="bottone-socratica" title="${t("Un agente ti fa 3 domande per affinare l'obiettivo")}">${t('🎓 Affina con la muta')}</button>
        </span>
        <div id="area-socratica"></div>
      </div>
      <div class="campo">
        <label for="campo-note">${t('Indicazioni per gli agenti')} <em>${t('(facoltative)')}</em></label>
        <input type="text" id="campo-note" value="${esc(bozza.note || '')}" placeholder="${t('Es. concentrati sui dati economici; confronta Italia e Giappone')}">
      </div>
      <div class="campo">
        <label>${t('Profondità')}</label>
        <div class="segmenti">
          ${['rapida', 'standard', 'approfondita'].map(p => `
            <input type="radio" name="profondita" value="${p}" id="prof-${p}" ${(bozza.profondita || 'standard') === p ? 'checked' : ''}>
            <label for="prof-${p}">
              <strong>${t(NOMI_PROFONDITA[p])}</strong>
              <span>${profili[p] ? t('{f} fonti · {s} sezioni', { f: profili[p].fonti, s: profili[p].sezioni }) : ''}</span>
              <span>${t('~{m} min', { m: profili[p]?.minuti || '' })}</span>
            </label>`).join('')}
        </div>
      </div>
      <div class="griglia-opzioni">
        <div class="campo">
          <label for="campo-stile">${t('Stile del report')}</label>
          <select id="campo-stile">
            ${Object.entries(NOMI_STILE).map(([s, nome]) => `<option value="${s}" ${(bozza.stile || 'divulgativo') === s ? 'selected' : ''}>${t(nome)}</option>`).join('')}
          </select>
        </div>
        <div class="campo">
          <label for="campo-lingua">${t('Lingua del report')}</label>
          <select id="campo-lingua">
            <option value="italiano" ${(bozza.lingua || 'italiano') === 'italiano' ? 'selected' : ''}>${t('Italiano')}</option>
            <option value="english" ${bozza.lingua === 'english' ? 'selected' : ''}>${t('English')}</option>
            <option value="japanese" ${bozza.lingua === 'japanese' ? 'selected' : ''}>${t('日本語')}</option>
          </select>
        </div>
        <div class="campo">
          <label for="campo-modello">${t('Modello locale')}</label>
          <select id="campo-modello">
            ${opzioniModello(modelloScelto) || `<option value="">${t('nessun modello')}</option>`}
          </select>
        </div>
      </div>
      <div class="riga-interruttori">
        <label class="interruttore" title="${t('Dopo la raccolta delle pagine la missione non tocca più la rete: analisi e scrittura avvengono completamente offline')}">
          <input type="checkbox" id="campo-aereo" ${bozza.aereo ? 'checked' : ''}> ${t('🛫 Modalità aereo')}
        </label>
        <label class="interruttore" title="${t('Email e numeri di telefono vengono rimossi dai testi prima di passare al modello')}">
          <input type="checkbox" id="campo-pii" ${bozza.oscura_pii ? 'checked' : ''}> ${t('🕶 Oscura PII')}
        </label>
        <input type="text" id="campo-cartella" class="campo-cartella" placeholder="${t('📁 cartella (es. giappone-2027)')}" value="${esc(bozza.cartella || '')}" maxlength="40">
      </div>
      <details class="avanzate" ${bozza.urls || bozza.modello_redazione ? 'open' : ''}>
        <summary>${t('Opzioni avanzate: URL e documenti tuoi, feed, squadra di modelli')}</summary>
        <div class="campo">
          <label for="campo-urls">${t('URL da usare come fonti prioritarie (uno per riga)')}</label>
          <textarea id="campo-urls" placeholder="https://…&#10;https://…">${esc(bozza.urls || '')}</textarea>
        </div>
        <div class="campo">
          <label>${t('Documenti tuoi come fonti (txt, md, html, pdf, json)')}</label>
          <input type="file" id="campo-file" multiple accept=".txt,.md,.markdown,.html,.htm,.pdf,.json">
          <div id="lista-file" class="lista-file"></div>
          <span class="suggerimento">${t('I documenti entrano nel dossier come fonti a pieno titolo, citabili come [n]. JSON: <code>[{"nome":"…","testo":"…"}]</code> per dati già raccolti altrove.')}</span>
        </div>
        <div class="campo">
          <label>${t('Feed di settore (le voci recenti diventano fonti prioritarie)')}</label>
          <div id="lista-feeds" class="lista-feeds">
            ${feeds.map(f => `<label class="feed-voce"><input type="checkbox" class="feed-scelto" value="${esc(f.url)}"> ${esc(f.nome)} <button type="button" class="feed-rimuovi" data-del-feed="${f.id}" title="${t('Elimina feed')}">✕</button></label>`).join('') || `<span class="suggerimento">${t('Nessun feed salvato: aggiungine uno qui sotto.')}</span>`}
          </div>
          <div class="riga-feed-nuovo">
            <input type="text" id="feed-nome" placeholder="${t('nome (es. ANN)')}">
            <input type="text" id="feed-url" placeholder="https://…/rss">
            <button type="button" class="bottone secondario mini" id="feed-aggiungi">${t('+ Salva feed')}</button>
          </div>
        </div>
        <div class="campo">
          <label>${t('Squadra di modelli')} <em>${t('(un modello diverso per ruolo — vuoto = modello base)')}</em></label>
          <div class="griglia-squadra">
            <label>${t('✍️ Redazione')} <select id="campo-modello-red">${opzioniModello(bozza.modello_redazione, true)}</select></label>
            <label>${t('🔬 Analista')} <select data-squadra="analista">${opzioniModello(bozza.modelli_agenti?.analista, true)}</select></label>
            <label>${t('😈 Avvocato')} <select data-squadra="avvocato">${opzioniModello(bozza.modelli_agenti?.avvocato, true)}</select></label>
            <label>${t('⚖️ Verificatore')} <select data-squadra="verificatore">${opzioniModello(bozza.modelli_agenti?.verificatore, true)}</select></label>
          </div>
        </div>
      </details>
      <details class="avanzate">
        <summary>${t('🌙 Coda notturna: accoda più missioni in serie')}</summary>
        <div class="campo">
          <label for="campo-batch">${t('Un argomento per riga — ogni riga diventa una missione con le opzioni impostate sopra')}</label>
          <textarea id="campo-batch" placeholder="${t('Primo argomento…&#10;Secondo argomento…&#10;Terzo argomento…')}"></textarea>
          <button type="button" class="bottone secondario" id="bottone-batch">${t('🌙 Accoda tutte')}</button>
        </div>
      </details>
      <div class="riga-lancio">
        <button class="bottone" type="submit" id="bottone-lancio" ${!salute.ollama ? 'disabled' : ''}>${t('🐾 Lancia la missione')}</button>
        <button class="bottone secondario" type="button" id="bottone-preset">${t('☆ Salva preset')}</button>
        <span class="stima">${t('Se la muta è occupata, la missione entra in coda e parte da sola.')}</span>
      </div>
    </form>

    ${recenti.length ? `
      <div class="sezione-titolo">${t('Ultimi dossier')}</div>
      <div class="griglia-card">${recenti.map(cardMissione).join('')}</div>` : ''}
  </div>`;

  const leggiModulo = () => {
    const squadra = {};
    document.querySelectorAll('[data-squadra]').forEach(s => { if (s.value) squadra[s.dataset.squadra] = s.value; });
    return {
      argomento: document.getElementById('campo-argomento').value,
      note: document.getElementById('campo-note').value,
      urls: document.getElementById('campo-urls').value,
      profondita: document.querySelector('input[name="profondita"]:checked').value,
      stile: document.getElementById('campo-stile').value,
      lingua: document.getElementById('campo-lingua').value,
      modello: document.getElementById('campo-modello').value,
      modello_redazione: document.getElementById('campo-modello-red').value || null,
      modelli_agenti: Object.keys(squadra).length ? squadra : null,
      aereo: document.getElementById('campo-aereo').checked,
      oscura_pii: document.getElementById('campo-pii').checked,
      cartella: document.getElementById('campo-cartella').value,
      feeds: [...document.querySelectorAll('.feed-scelto:checked')].map(c => c.value),
    };
  };
  const scriviModulo = d => {
    if (d.argomento != null) document.getElementById('campo-argomento').value = d.argomento;
    if (d.note != null) document.getElementById('campo-note').value = d.note;
    if (d.urls != null) document.getElementById('campo-urls').value = d.urls;
    if (d.profondita) document.getElementById(`prof-${d.profondita}`)?.click();
    if (d.stile) document.getElementById('campo-stile').value = d.stile;
    if (d.lingua) document.getElementById('campo-lingua').value = d.lingua;
    if (d.cartella != null) document.getElementById('campo-cartella').value = d.cartella;
    if ('aereo' in d) document.getElementById('campo-aereo').checked = Boolean(d.aereo);
    if ('oscura_pii' in d) document.getElementById('campo-pii').checked = Boolean(d.oscura_pii);
    if (d.modello && [...document.getElementById('campo-modello').options].some(o => o.value === d.modello)) {
      document.getElementById('campo-modello').value = d.modello;
    }
  };

  // documenti locali come fonti
  const $listaFile = document.getElementById('lista-file');
  const disegnaFile = () => {
    $listaFile.innerHTML = fontiLocali.map((f, i) =>
      `<span class="chip file-chip">${f.pdf_base64 ? '📕' : '📄'} ${esc(f.nome.slice(0, 34))} <button type="button" data-del-file="${i}">✕</button></span>`).join('');
  };
  document.getElementById('campo-file').addEventListener('change', async e => {
    for (const file of e.target.files) {
      if (fontiLocali.length >= 6) { toast(t('Massimo 6 documenti'), true); break; }
      if (file.size > 15_000_000) { toast(t('{f}: troppo grande (max 15 MB)', { f: file.name }), true); continue; }
      try {
        if (/\.pdf$/i.test(file.name)) {
          const bytes = new Uint8Array(await file.arrayBuffer());
          let bin = '';
          for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
          fontiLocali.push({ nome: file.name, pdf_base64: btoa(bin) });
        } else if (/\.json$/i.test(file.name)) {
          const dati = JSON.parse(await file.text());
          if (!Array.isArray(dati)) throw new Error(t('il JSON deve essere una lista'));
          for (const v of dati.slice(0, 6 - fontiLocali.length)) {
            fontiLocali.push({ nome: String(v.nome || v.titolo || file.name).slice(0, 100), testo: String(v.testo || '') });
          }
        } else if (/\.html?$/i.test(file.name)) {
          const doc = new DOMParser().parseFromString(await file.text(), 'text/html');
          doc.querySelectorAll('script,style,nav,footer').forEach(x => x.remove());
          fontiLocali.push({ nome: file.name, testo: doc.body?.innerText || '' });
        } else {
          fontiLocali.push({ nome: file.name, testo: await file.text() });
        }
      } catch (err) { toast(`${file.name}: ${err.message}`, true); }
    }
    e.target.value = '';
    disegnaFile();
  });
  $listaFile.addEventListener('click', e => {
    const b = e.target.closest('[data-del-file]');
    if (!b) return;
    fontiLocali.splice(+b.dataset.delFile, 1);
    disegnaFile();
  });

  // gestione feed
  document.getElementById('feed-aggiungi').addEventListener('click', async () => {
    const nome = document.getElementById('feed-nome').value.trim();
    const url = document.getElementById('feed-url').value.trim();
    try {
      await api('/api/feeds', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nome, url }) });
      toast(t('Feed salvato'));
      vistaHome();
    } catch (e) { toast(e.message, true); }
  });
  document.getElementById('lista-feeds').addEventListener('click', async e => {
    const b = e.target.closest('[data-del-feed]');
    if (!b) return;
    e.preventDefault();
    try { await api(`/api/feeds/${b.dataset.delFeed}`, { method: 'DELETE' }); vistaHome(); }
    catch (err) { toast(err.message, true); }
  });

  // modalità socratica
  document.getElementById('bottone-socratica').addEventListener('click', async e => {
    const argomento = document.getElementById('campo-argomento').value.trim();
    if (argomento.length < 5) return toast(t('Scrivi prima l’argomento.'), true);
    const area = document.getElementById('area-socratica');
    e.target.disabled = true;
    area.innerHTML = `<span class="suggerimento">${t('🎓 La muta prepara le domande…')}</span>`;
    try {
      const { domande } = await api('/api/socratica', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ argomento, modello: document.getElementById('campo-modello').value }),
      });
      area.innerHTML = `
        <div class="socratica">
          ${domande.map(d => `<label>${esc(d)}<input type="text" class="risposta-socratica" data-domanda="${esc(d)}" placeholder="${t('la tua risposta (facoltativa)')}"></label>`).join('')}
          <button type="button" class="bottone secondario mini" id="socratica-applica">${t('Applica le risposte alle indicazioni')}</button>
        </div>`;
      document.getElementById('socratica-applica').addEventListener('click', () => {
        const pezzi = [...area.querySelectorAll('.risposta-socratica')]
          .filter(x => x.value.trim())
          .map(x => `${x.dataset.domanda} → ${x.value.trim()}`);
        if (pezzi.length) {
          const nota = document.getElementById('campo-note');
          nota.value = [nota.value.trim(), ...pezzi].filter(Boolean).join(' | ').slice(0, 500);
          toast(t('Indicazioni affinate 🎓'));
        }
        area.innerHTML = '';
      });
    } catch (err) {
      area.innerHTML = '';
      toast(err.message, true);
    }
    e.target.disabled = false;
  });

  // coda notturna
  document.getElementById('bottone-batch').addEventListener('click', async e => {
    const argomenti = document.getElementById('campo-batch').value.split('\n').map(x => x.trim()).filter(x => x.length >= 5);
    if (!argomenti.length) return toast(t('Scrivi almeno un argomento (una riga ciascuno).'), true);
    if (!confirm(t("Accodare {n} missioni? Partiranno una dopo l'altra.", { n: argomenti.length }))) return;
    e.target.disabled = true;
    try {
      const { argomento, ...opzioni } = leggiModulo();
      const r = await api('/api/missioni/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...opzioni, argomenti }),
      });
      toast(t('{n} missioni accodate 🌙', { n: r.missioni.length }));
      location.hash = `#/missione/${r.missioni[0].id}`;
    } catch (err) { toast(err.message, true); }
    e.target.disabled = false;
  });

  // bozza salvata automaticamente
  const form = document.getElementById('form-missione');
  form.addEventListener('input', () => localStorage.setItem(CHIAVE_BOZZA, JSON.stringify(leggiModulo())));

  form.addEventListener('click', e => {
    const p = e.target.closest('[data-preset]');
    if (p) { scriviModulo(preset[+p.dataset.preset]); return; }
    if (e.target.closest('[data-svuota-preset]')) {
      if (confirm(t('Eliminare tutti i preset salvati?'))) { localStorage.removeItem(CHIAVE_PRESET); vistaHome(); }
    }
  });

  document.getElementById('bottone-preset').addEventListener('click', () => {
    const dati = leggiModulo();
    if (dati.argomento.trim().length < 5) return toast(t('Compila prima l’argomento.'), true);
    const nome = prompt(t('Nome del preset:'), dati.argomento.slice(0, 30));
    if (!nome) return;
    const lista = leggiJson(CHIAVE_PRESET, []);
    lista.unshift({ nome: nome.slice(0, 30), ...dati });
    localStorage.setItem(CHIAVE_PRESET, JSON.stringify(lista.slice(0, 8)));
    toast(t('Preset salvato ☆'));
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const bottone = document.getElementById('bottone-lancio');
    const corpo = { ...leggiModulo(), fonti_locali: fontiLocali };
    localStorage.setItem('segugio-modello', corpo.modello);
    bottone.disabled = true;
    bottone.innerHTML = '<span class="rotella"></span> …';
    try {
      const r = await api('/api/missioni', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(corpo),
      });
      localStorage.removeItem(CHIAVE_BOZZA);
      if (r.in_coda) toast(t('Muta occupata: missione in coda (posizione {p})', { p: r.posizione }));
      location.hash = `#/missione/${r.id}`;
    } catch (err) {
      toast(err.message, true);
      if (err.dato?.id) location.hash = `#/missione/${err.dato.id}`;
      bottone.disabled = false;
      bottone.textContent = t('🐾 Lancia la missione');
    }
  });
}

/* ============================================================ ARCHIVIO */
async function vistaArchivio() {
  const [missioni, sorveglianze] = await Promise.all([
    api('/api/missioni').catch(() => []),
    api('/api/sorveglianze').catch(() => []),
  ]);
  const sorvegliate = new Set(sorveglianze.filter(s => s.attiva).map(s => s.missione_id));
  const cartelle = [...new Set(missioni.map(m => m.cartella).filter(Boolean))].sort();

  $vista.innerHTML = `
  <div class="contenitore">
    <div class="sezione-titolo" style="margin-top:6px">${t('Archivio dossier')}</div>
    <input class="barra-ricerca" id="filtro-archivio" type="search" placeholder="${t('Cerca per titolo o argomento…')}">
    ${cartelle.length ? `<div class="fila-cartelle" id="fila-cartelle">
      <button class="chip chip-preset attivo-cartella" data-filtra-cartella="">${t('tutte')}</button>
      ${cartelle.map(c => `<button class="chip chip-preset" data-filtra-cartella="${esc(c)}">📁 ${esc(c)}</button>`).join('')}
    </div>` : ''}
    <div class="griglia-card" id="griglia-archivio">
      ${missioni.length ? missioni.map(m => cardMissione({ ...m, sorvegliata: sorvegliate.has(m.id) })).join('') : `<div class="vuoto">${t('Nessuna missione ancora. Libera la muta dalla home. 🐾')}</div>`}
    </div>
  </div>`;

  const filtro = document.getElementById('filtro-archivio');
  let cartellaAttiva = '';
  const applicaFiltri = () => {
    const q = filtro.value.toLowerCase();
    document.querySelectorAll('#griglia-archivio .card-missione').forEach(c => {
      const testoOk = c.textContent.toLowerCase().includes(q);
      const cartellaOk = !cartellaAttiva || c.textContent.includes(`📁 ${cartellaAttiva}`);
      c.style.display = testoOk && cartellaOk ? '' : 'none';
    });
  };
  filtro.addEventListener('input', applicaFiltri);
  document.getElementById('fila-cartelle')?.addEventListener('click', e => {
    const b = e.target.closest('[data-filtra-cartella]');
    if (!b) return;
    cartellaAttiva = b.dataset.filtraCartella;
    document.querySelectorAll('[data-filtra-cartella]').forEach(x => x.classList.toggle('attivo-cartella', x === b));
    applicaFiltri();
  });

  document.getElementById('griglia-archivio').addEventListener('click', async e => {
    const del = e.target.closest('[data-elimina]');
    if (del) {
      e.preventDefault();
      e.stopPropagation();
      if (!confirm(t('Eliminare definitivamente questa missione e il suo report?'))) return;
      try {
        await api(`/api/missioni/${del.dataset.elimina}`, { method: 'DELETE' });
        del.closest('.card-missione').remove();
        toast(t('Missione eliminata'));
      } catch (err) { toast(err.message, true); }
      return;
    }
    const cart = e.target.closest('[data-cartella-per]');
    if (cart) {
      e.preventDefault();
      e.stopPropagation();
      const nome = prompt(t('Cartella/progetto per questo dossier (vuoto = nessuna):'), cartellaAttiva || '');
      if (nome === null) return;
      try {
        await api(`/api/missioni/${cart.dataset.cartellaPer}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cartella: nome }),
        });
        vistaArchivio();
      } catch (err) { toast(err.message, true); }
    }
  });
}

/* ============================================================ DATABOOK */
async function vistaDatabook() {
  const righe = await api('/api/databook').catch(() => []);
  $vista.innerHTML = `
  <div class="contenitore">
    <div class="sezione-titolo" style="margin-top:6px">${t('Databook — tutti i numeri estratti dalla muta')}</div>
    <p class="stima" style="margin:0 0 14px">${t('{d} dati numerici da {m} dossier. I dati sono quelli estratti dagli Analisti, con fonte verificabile.', { d: righe.length, m: new Set(righe.map(r => r.missione_id)).size })}</p>
    <div style="display:flex;gap:10px;margin-bottom:14px">
      <input class="barra-ricerca" id="filtro-databook" type="search" placeholder="${t('Filtra per etichetta, unità, dossier o fonte…')}" style="margin:0;flex:1">
      <button class="bottone secondario" id="scarica-csv">${t('↓ CSV')}</button>
    </div>
    <div class="pannello" style="padding:0;overflow-x:auto">
      <table class="tabella-databook" id="tabella-databook">
        <thead><tr><th>${t('Dato')}</th><th>${t('Valore')}</th><th>${t('Unità')}</th><th>${t('Dossier')}</th><th>${t('Data')}</th><th>${t('Fonte')}</th></tr></thead>
        <tbody>
          ${righe.map(r => `<tr>
            <td>${esc(r.etichetta)}</td>
            <td class="valore-db">${esc(r.valore_testo)}</td>
            <td>${esc(r.unita)}</td>
            <td><a href="#/report/${r.missione_id}">${esc(r.dossier.slice(0, 40))}</a></td>
            <td>${esc(r.data)}</td>
            <td>${r.fonte_url ? `<a href="${esc(r.fonte_url)}" target="_blank" rel="noopener">${esc(r.fonte)}</a>` : esc(r.fonte)}</td>
          </tr>`).join('') || `<tr><td colspan="6" class="vuoto">${t('Ancora nessun dato: completa una missione.')}</td></tr>`}
        </tbody>
      </table>
    </div>
  </div>`;

  document.getElementById('filtro-databook').addEventListener('input', e => {
    const q = e.target.value.toLowerCase();
    document.querySelectorAll('#tabella-databook tbody tr').forEach(tr => {
      tr.style.display = tr.textContent.toLowerCase().includes(q) ? '' : 'none';
    });
  });
  document.getElementById('scarica-csv').addEventListener('click', () => {
    const testo = ['etichetta;valore;unita;dossier;data;fonte',
      ...righe.map(r => [r.etichetta, r.valore_testo, r.unita, r.dossier, r.data, r.fonte_url || r.fonte]
        .map(x => `"${String(x ?? '').replace(/"/g, '""')}"`).join(';'))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + testo], { type: 'text/csv;charset=utf-8' }));
    a.download = 'segugio-databook.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
}

/* ============================================================ PLANCIA MISSIONE */
function suono() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = 740;
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
    osc.start();
    osc.stop(ctx.currentTime + 0.5);
  } catch { /* audio non disponibile */ }
}

// A UI non italiana, le etichette di fase arrivano dal server in italiano:
// usiamo la traduzione della fase + l'eventuale contatore (2/6).
function etichettaFase(fase, etichettaServer) {
  const base = NOMI_FASE[fase] ? t(NOMI_FASE[fase]) : (etichettaServer || '');
  const conta = /\((\d+\/\d+)\)/.exec(etichettaServer || '');
  return conta ? `${base} (${conta[1]})` : base;
}

async function vistaMissione(id) {
  let m;
  try { m = await api(`/api/missioni/${id}`); }
  catch { $vista.innerHTML = `<div class="contenitore"><div class="vuoto">${t('Missione non trovata.')}</div></div>`; return; }
  if (m.stato === 'completata') { location.replace(`#/report/${id}`); return; }

  $vista.innerHTML = `
  <div class="contenitore">
    <div class="plancia-testata">
      <a class="ritorno" href="#/">${t('← torna alla home')}</a>
      <h1>${esc(m.argomento.slice(0, 160))}</h1>
      <div class="meta">
        <span class="chip">${t(NOMI_PROFONDITA[m.profondita])}</span>
        <span class="chip">${t(NOMI_STILE[m.stile] || m.stile)}</span>
        <span class="chip">${esc(m.modello)}${m.modello_redazione ? ` + ${esc(m.modello_redazione)}` : ''}</span>
        ${m.edizione > 1 ? `<span class="chip">${t('edizione {n}', { n: m.edizione })}</span>` : ''}
        <span>${t('avviata alle {ora}', { ora: fmtOra(m.creata) })}</span>
        <span id="cronometro"></span>
        <span id="eta" class="eta"></span>
      </div>
    </div>

    <div class="progresso">
      <div class="traccia"><div class="riempimento" id="prog-riempimento"></div></div>
      <div class="riga-info">
        <span class="fase-etichetta" id="prog-etichetta">${m.stato === 'in_coda' ? t('In coda: partirà da sola appena la muta è libera') : t('Preparazione…')}</span>
        <span class="riga-azioni">
          <button class="bottone secondario mini" id="bottone-notifica" title="${t('Ricevi una notifica quando il dossier è pronto')}">${t('🔔 Avvisami')}</button>
          <button class="bottone pericolo mini" id="bottone-stop">${t('■ Ferma')}</button>
        </span>
      </div>
    </div>

    <div class="catena" id="catena-agenti">
      ${AGENTI.map(a => `
        <div class="agente-card" data-agente="${a.id}">
          <span class="faccia">${a.faccia}</span>
          <span class="nome">${t(a.nome)}</span>
          <span class="ruolo">${t(a.ruolo)}</span>
          <span class="stato">${t('in attesa')}</span>
        </div>`).join('')}
    </div>

    <div class="plancia-colonne">
      <div class="console">
        <header>${t('Diario di bordo')}</header>
        <div class="corpo" id="console-corpo"></div>
      </div>
      <div class="bozza-live">
        <header>${t('Bozza in scrittura')}</header>
        <div class="corpo" id="bozza-corpo"><span class="attesa">${t("Il Redattore entrerà in azione dopo l'analisi delle fonti…")}</span></div>
      </div>
    </div>

    <div id="esito"></div>
  </div>`;

  const $console = document.getElementById('console-corpo');
  const $bozza = document.getElementById('bozza-corpo');
  const $prog = document.getElementById('prog-riempimento');
  const $etichetta = document.getElementById('prog-etichetta');
  const $eta = document.getElementById('eta');
  const visti = new Set();
  let concluso = false;
  let pctCorrente = 0;
  let notificaAttiva = false;

  for (const voce of m.log || []) aggiungiLog(voce.agente, voce.msg, voce.t);
  if (m.fase) impostaFase(m.fase, null, NOMI_FASE[m.fase]);

  function aggiungiLog(agente, msg, tempo) {
    // tempo arriva come ISO (dal salvataggio) o come millisecondi (dagli eventi SSE):
    // normalizzalo, altrimenti al ricaricamento le righe compaiono due volte
    const chiave = `${new Date(tempo).getTime()}|${agente}|${msg}`;
    if (visti.has(chiave)) return;
    visti.add(chiave);
    const div = document.createElement('div');
    div.className = 'riga-log';
    div.innerHTML = `<span class="agente-tag-log ${agente === 'segugio' ? 'segugio' : ''}">${esc(agente)}</span><span class="msg">${esc(msg)}</span>`;
    $console.appendChild(div);
    $console.scrollTop = $console.scrollHeight;
  }

  function impostaFase(fase, pct, etichetta) {
    if (pct != null) { $prog.style.width = `${pct}%`; pctCorrente = pct; }
    if (etichetta || fase) $etichetta.textContent = etichettaFase(fase, etichetta);
    const indice = FASE_AGENTE[fase] ?? 0;
    document.querySelectorAll('#catena-agenti .agente-card').forEach((c, i) => {
      c.classList.toggle('attivo', i === indice && fase !== 'conclusa');
      c.classList.toggle('fatto', i < indice || fase === 'conclusa');
      c.querySelector('.stato').textContent = fase === 'conclusa' || i < indice ? t('✓ fatto') : i === indice ? t('● al lavoro') : t('in attesa');
    });
  }

  function mostraEsito(statoFinale, errore) {
    if (concluso) return;
    concluso = true;
    clearInterval(cronometro);
    const $esito = document.getElementById('esito');
    if (statoFinale === 'completata') {
      impostaFase('conclusa', 100);
      $esito.innerHTML = `<div class="pannello esito"><h2>${t('🎉 Dossier pronto')}</h2><p>${t('La muta ha finito: il report è impaginato e consultabile.')}</p><a class="bottone" href="#/report/${id}">${t('Apri il report')}</a></div>`;
      if (notificaAttiva && 'Notification' in window && Notification.permission === 'granted') {
        new Notification(t('🐾 Segugio — dossier pronto'), { body: m.argomento.slice(0, 120) });
      }
      suono();
      setTimeout(() => { if (location.hash === `#/missione/${id}`) location.hash = `#/report/${id}`; }, 1800);
    } else if (statoFinale === 'annullata') {
      $esito.innerHTML = `<div class="pannello esito"><h2>${t('Missione annullata')}</h2><p>${t('Puoi lanciarne una nuova dalla home.')}</p><a class="bottone secondario" href="#/">${t('Torna alla home')}</a></div>`;
    } else {
      $esito.innerHTML = `<div class="pannello esito"><h2>${t('Missione interrotta')}</h2><p>${esc(errore || t('Errore sconosciuto'))}</p>
        <button class="bottone" id="bottone-riprova">${t('↻ Riprova con gli stessi parametri')}</button></div>`;
      document.getElementById('bottone-riprova').addEventListener('click', async () => {
        try {
          const r = await api('/api/missioni', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              argomento: m.argomento, note: m.note, urls: (m.urls_utente || []).join('\n'),
              profondita: m.profondita, stile: m.stile, lingua: m.lingua,
              modello: m.modello, modello_redazione: m.modello_redazione,
            }),
          });
          location.hash = `#/missione/${r.id}`;
        } catch (err) { toast(err.message, true); }
      });
    }
  }

  // cronometro + stima del tempo residuo
  const $crono = document.getElementById('cronometro');
  const inizio = new Date(m.creata).getTime();
  const cronometro = setInterval(() => {
    const s = Math.floor((Date.now() - inizio) / 1000);
    $crono.textContent = `⏱ ${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    if (pctCorrente >= 10 && pctCorrente < 100) {
      const rimanenti = Math.round((s / pctCorrente) * (100 - pctCorrente) / 60);
      $eta.textContent = rimanenti > 0 ? t('~{m} min alla fine', { m: rimanenti }) : t('quasi fatto');
    }
  }, 1000);
  stato.pulizie.push(() => clearInterval(cronometro));

  // eventi live
  const sse = new EventSource(`/api/missioni/${id}/eventi`);
  sse.onmessage = ev => {
    let e;
    try { e = JSON.parse(ev.data); } catch { return; }
    if (e.tipo === 'log') aggiungiLog(e.agente, e.msg, e.t);
    else if (e.tipo === 'fase') impostaFase(e.fase, e.pct, e.etichetta);
    else if (e.tipo === 'bozza') {
      $bozza.innerHTML = `<h4>${esc(e.titolo)}</h4><div class="prosa">${mdAHtml(e.testo)}</div><span class="cursore"></span>`;
      $bozza.scrollTop = $bozza.scrollHeight;
    } else if (e.tipo === 'fine') { sse.close(); mostraEsito(e.stato, e.errore); }
  };
  stato.pulizie.push(() => sse.close());

  const sonda = setInterval(async () => {
    if (concluso) return clearInterval(sonda);
    try {
      const agg = await api(`/api/missioni/${id}`);
      if (agg.stato !== 'in_corso' && agg.stato !== 'in_coda') { sse.close(); mostraEsito(agg.stato, agg.errore); }
    } catch { /* server momentaneamente irraggiungibile */ }
  }, 12000);
  stato.pulizie.push(() => clearInterval(sonda));

  document.getElementById('bottone-notifica').addEventListener('click', async e => {
    if (!('Notification' in window)) return toast(t('Notifiche non supportate dal browser'), true);
    const permesso = await Notification.requestPermission();
    if (permesso === 'granted') {
      notificaAttiva = true;
      e.target.textContent = t('🔔 Attivo');
      e.target.disabled = true;
      toast(t('Ti avviso quando il dossier è pronto'));
    } else toast(t('Permesso per le notifiche negato'), true);
  });

  document.getElementById('bottone-stop').addEventListener('click', async () => {
    if (!confirm(t('Fermare la missione? Il lavoro fatto finora andrà perso.'))) return;
    try { await api(`/api/missioni/${id}/stop`, { method: 'POST' }); }
    catch (err) { toast(err.message, true); }
  });

  if (m.stato !== 'in_corso' && m.stato !== 'in_coda') mostraEsito(m.stato, m.errore);
}

/* ---------- avvio ---------- */
const selettoreLingua = document.getElementById('lingua-ui');
selettoreLingua.innerHTML = Object.entries(LINGUE_UI)
  .map(([codice, nome]) => `<option value="${codice}">${nome}</option>`).join('');
selettoreLingua.value = linguaUI;
selettoreLingua.addEventListener('change', () => {
  impostaLinguaUI(selettoreLingua.value);
  aggiornaTopbar();
  rotta();
});

aggiornaTopbar();
aggiornaSalute();
setInterval(aggiornaSalute, 30000);
rotta();
