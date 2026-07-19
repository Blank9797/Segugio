/* SEGUGIO — vista report: dossier consultabile con immagini, grafici, chat e strumenti di lettura */
import {
  $vista, esc, api, toast, stato, mdAHtml, mdATesto, fmtData, fmtDurata, fmtNum,
  mostraTooltip, nascondiTooltip, NOMI_PROFONDITA, NOMI_STILE, t,
} from './comune.js';

const TIPO_ICONA = { persona: '👤', organizzazione: '🏛', luogo: '📍', prodotto: '📦' };

export async function vistaReport(id) {
  let m;
  try { m = await api(`/api/missioni/${id}`); }
  catch { $vista.innerHTML = `<div class="contenitore"><div class="vuoto">${t('Report non trovato.')}</div></div>`; return; }
  if (!m.report) { location.replace(`#/missione/${id}`); return; }
  const r = m.report;
  const fonti = (m.fonti || []).filter(f => f.analisi && f.analisi.pertinente !== false);
  const perN = new Map(fonti.map(f => [f.n, f]));
  const temaScuro = localStorage.getItem('segugio-tema-report') === 'scuro';

  const vociIndice = [
    ...r.abstract ? [{ id: 'abstract', titolo: t('Abstract') }] : [],
    ...r.timeline?.length ? [{ id: 'timeline', titolo: t('Linea del tempo') }] : [],
    ...r.novita_md ? [{ id: 'novita', titolo: t('Novità di questa edizione') }] : [],
    ...r.sezioni.map((s, i) => ({ id: s.id, titolo: `${i + 1}. ${s.titolo}` })),
    ...r.conclusioni_md ? [{ id: 'conclusioni', titolo: t('Conclusioni') }] : [],
    ...m.contraddittorio ? [{ id: 'contraddittorio', titolo: t('Contraddittorio') }] : [],
    ...m.verifica ? [{ id: 'verifica', titolo: t('Verifica incrociata') }] : [],
    { id: 'qualita', titolo: t('Qualità delle fonti') },
    ...r.protagonisti?.length ? [{ id: 'protagonisti', titolo: t('Protagonisti') }] : [],
    ...r.galleria?.length > 1 ? [{ id: 'galleria', titolo: t('Galleria') }] : [],
    ...r.faq?.length ? [{ id: 'faq', titolo: t('Domande frequenti') }] : [],
    ...r.glossario?.length ? [{ id: 'glossario', titolo: t('Glossario') }] : [],
    ...r.prossime_missioni?.length ? [{ id: 'prossime', titolo: t('Prossime missioni') }] : [],
    { id: 'fonti', titolo: t('Fonti ({n})', { n: fonti.length }) },
  ];

  $vista.innerHTML = `
  <div class="report-sfondo ${temaScuro ? 'scuro' : ''}" id="sfondo-report">
    <div class="lettura-progresso" id="lettura-progresso"></div>
    <div class="report-shell">
    <aside class="indice">
      <div class="blocco">
        <div class="titolo-indice">${t('Indice')}</div>
        ${vociIndice.map(v => `<a href="#${v.id}" data-voce="${v.id}">${esc(v.titolo)}</a>`).join('')}
      </div>
      <div class="blocco">
        <div class="titolo-indice">${t('Missione')}</div>
        <div class="meta-indice">
          ${fmtData(m.conclusa)} · ${t('ed. {n}', { n: m.edizione || 1 })}<br>
          ${t('modello {m}', { m: esc(m.modello) })}${m.modello_redazione ? ` + ${esc(m.modello_redazione)}` : ''}<br>
          ${t('profondità {p}', { p: t(NOMI_PROFONDITA[m.profondita] || m.profondita) })}<br>
          ${t('{f} fonti · {d}', { f: fonti.length, d: fmtDurata(m.durata_ms) })}
        </div>
      </div>
      <div class="blocco">
        <div class="titolo-indice">${t('Azioni')}</div>
        <div class="meta-indice azioni-indice">
          <button class="azione-mini" id="bottone-aggiorna">${t('↻ Aggiorna dossier (nuova edizione)')}</button>
          <button class="azione-mini" id="bottone-sorveglia">${t('⏰ Sorveglia (edizioni automatiche)')}</button>
          <button class="azione-mini" id="bottone-gemella">${t('👯 Gemella con altro modello')}</button>
          <button class="azione-mini" id="bottone-bibliografia">${t('🔗 Verifica se le fonti sono ancora lì')}</button>
          ${m.parent_id ? `<a class="azione-mini" href="#/report/${m.parent_id}">${t('↩ Edizione precedente')}</a>` : ''}
          ${m.parent_id ? `<button class="azione-mini" id="bottone-diff">${t("🔀 Diff con l'edizione precedente")}</button>` : ''}
          ${m.gemella_di ? `<a class="azione-mini" href="#/report/${m.gemella_di}">${t('👯 Apri il dossier gemello')}</a>` : ''}
          <a class="azione-mini" href="#/replay/${id}">${t('🎬 Replay della missione')}</a>
          ${stato.salute.lan_url ? `<button class="azione-mini" id="bottone-lan">${t('📱 Copia link per il telefono')}</button>` : ''}
        </div>
      </div>
      ${(m.note_lettura || []).length ? `
      <div class="blocco">
        <div class="titolo-indice">${t('Le tue note ({n})', { n: m.note_lettura.length })}</div>
        <div class="meta-indice" id="lista-note">
          ${m.note_lettura.map(n => `<div class="nota-voce" data-nota="${n.id}"><a href="#${esc(n.sezione_id || 'abstract')}">${esc(n.nota.slice(0, 60))}</a> <button class="nota-elimina" data-elimina-nota="${n.id}" title="${t('Elimina nota')}">✕</button></div>`).join('')}
        </div>
      </div>` : `<div class="blocco" id="blocco-note-vuoto"><div class="titolo-indice">${t('Le tue note')}</div><div class="meta-indice">${t('Seleziona del testo nel report per annotarlo.')}</div></div>`}
    </aside>

    <article class="documento">
      <div class="doc-strumenti">
        <input class="cerca-report" id="cerca-report" type="search" placeholder="${t('Cerca nel report…')}">
        <span class="conta-ricerca" id="conta-ricerca"></span>
        <button class="bottone carta" id="bottone-ascolta" title="${t('Lettura ad alta voce')}">${t('▶ Ascolta')}</button>
        <button class="bottone carta" id="bottone-focus" title="${t('Modalità lettura senza distrazioni')}">${t('☉ Focus')}</button>
        <button class="bottone carta" id="bottone-cieco" title="${t('Doppio cieco: nasconde tipo e affidabilità delle fonti per una lettura senza pregiudizi')}">🙈</button>
        <button class="bottone carta" id="bottone-tema" title="${t('Tema chiaro/scuro del dossier')}">${temaScuro ? '☀' : '🌙'}</button>
        <span class="menu-esporta">
          <button class="bottone carta" id="bottone-esporta">${t('↓ Esporta')}</button>
          <span class="tendina" id="tendina-esporta" hidden>
            <a href="/api/missioni/${id}/markdown" download>${t('Markdown (.md)')}</a>
            <a href="/api/missioni/${id}/html" download>${t('Pagina HTML autonoma')}</a>
            <a href="/api/missioni/${id}/registro" download>${t('Registro di caccia (JSON)')}</a>
            <button id="bottone-slide">${t('Slide riassuntiva (PNG)')}</button>
            <button id="bottone-podcast">${t('Podcast audio (.m4a)')}</button>
            <button id="bottone-stampa">${t('Stampa / PDF')}</button>
          </span>
        </span>
      </div>

      <header class="doc-testata">
        <div class="doc-kicker">${t('Dossier Segugio')} · ${t(NOMI_STILE[m.stile] || m.stile)}${m.edizione > 1 ? ` · ${t('ed. {n}', { n: m.edizione })}` : ''}</div>
        ${r.punteggio ? `<div class="punteggio punteggio-${r.punteggio.lettera}" title="${esc((r.punteggio.motivi || []).join(' · ') || t('Punteggio di solidità'))}"><span class="lettera">${r.punteggio.lettera}</span><span class="punteggio-info">${t('solidità')}<br>${r.punteggio.cento}/100</span></div>` : ''}
        <h1>${esc(r.titolo)}</h1>
        ${r.sottotitolo ? `<p class="sottotitolo">${esc(r.sottotitolo)}</p>` : ''}
        <div class="meta-doc">
          <span><strong>${fmtData(m.conclusa)}</strong></span>
          <span>${t('{f} fonti verificate', { f: fonti.length })}</span>
          ${r.bilancio_fonti?.eta_media_mesi != null ? `<span>${t('età media fonti:')} <strong>${t('{m} mesi', { m: r.bilancio_fonti.eta_media_mesi })}</strong></span>` : ''}
          <span>${t('generato in {d} con {mod}', { d: fmtDurata(m.durata_ms), mod: esc(m.modello) })}</span>
          ${r.aereo ? `<span class="badge-doc" title="${t('Dopo la raccolta delle pagine, la missione non ha più toccato la rete')}">${t('🛫 analisi offline')}</span>` : ''}
          ${r.pii_oscurata ? `<span class="badge-doc" title="${t('Email e numeri di telefono rimossi dai testi prima dell’analisi')}">${t('🕶 PII oscurata')}</span>` : ''}
          ${m.impronta ? `<span class="badge-doc" id="badge-impronta" title="${esc(t('Impronta SHA-256 del report: {h}', { h: m.impronta.hash }))}">🔏 ${esc(m.impronta.hash.slice(0, 10))}…</span>` : ''}
        </div>
        ${r.temi?.length ? `<div class="temi-fila">${r.temi.map(x => `<button class="tema-chip" data-tema="${esc(x)}" title="${t('Evidenzia nel report')}">${esc(x)}</button>`).join('')}</div>` : ''}
      </header>

      ${r.copertina ? `
      <figure class="copertina">
        <img src="${esc(r.copertina.src)}" alt="${esc(r.copertina.alt)}" loading="lazy">
        <figcaption>${esc(r.copertina.alt || '')} <a class="cit" href="#fonte-${r.copertina.fonte}">${r.copertina.fonte}</a></figcaption>
      </figure>` : ''}

      ${r.abstract ? `
      <section class="abstract" id="abstract">
        <div class="etichetta-blocco">${t('Abstract')}</div>
        ${mdAHtml(r.abstract)}
      </section>` : ''}

      ${r.statistiche?.length ? `
      <div class="statistiche">
        ${r.statistiche.map(s => `
          <div class="stat-tile">
            <span class="etichetta">${esc(s.etichetta)}</span>
            <span class="valore">${esc(s.valore)}</span>
            <span class="dettaglio">${esc(s.dettaglio || '')}${s.fonte ? ` <a class="cit" href="#fonte-${esc(String(s.fonte))}">${esc(String(s.fonte))}</a>` : ''}</span>
          </div>`).join('')}
      </div>` : ''}

      ${(r.grafici || []).map((g, i) => disegnaGrafico(g, i)).join('')}

      ${r.timeline?.length ? `
      <section class="sezione-report blocco-report" id="timeline">
        <h2>${t('Linea del tempo')}</h2>
        <div class="timeline">
          ${r.timeline.map(x => `
          <div class="tappa">
            <span class="anno">${esc(x.data)}</span>
            <span class="evento">${esc(x.evento)} <a class="cit" href="#fonte-${x.fonte}">${x.fonte}</a></span>
          </div>`).join('')}
        </div>
      </section>` : ''}

      ${r.novita_md ? `
      <section class="novita" id="novita">
        <div class="etichetta-blocco">${r.tipo_confronto === 'modello' ? t('👯 Confronto con il dossier gemello (altro modello)') : t("↻ Novità rispetto all'edizione precedente")}</div>
        <div class="prosa">${mdAHtml(r.novita_md)}</div>
      </section>` : ''}

      ${r.sezioni.map((s, i) => `
      <section class="sezione-report" id="${s.id}">
        <h2>
          <span class="riga-testa-sezione">
            <span class="numero-sezione">${t('SEZIONE {nn}', { nn: String(i + 1).padStart(2, '0') })}</span>
            ${badgeConfidenza(s.confidenza)}
          </span><br>${esc(s.titolo)}
        </h2>
        <div class="prosa">${mdAHtml(pulisciContenuto(s.contenuto_md, s.titolo))}</div>
      </section>`).join('')}

      ${r.conclusioni_md ? `
      <section class="sezione-report blocco-report" id="conclusioni">
        <h2>${t('Conclusioni')}</h2>
        <div class="prosa">${mdAHtml(r.conclusioni_md)}</div>
        ${r.prospettive_md ? `<h3 class="sottotesta">${t('Prospettive')}</h3><div class="prosa">${mdAHtml(r.prospettive_md)}</div>` : ''}
      </section>` : ''}

      ${m.contraddittorio ? `
      <section class="sezione-report blocco-report" id="contraddittorio">
        <h2>${t('Contraddittorio')} <span class="firma-agente">${t("— l'Avvocato del Diavolo")}</span></h2>
        <p class="nota-sezione">${t("Prima della pubblicazione, un agente ha attaccato il dossier per esporne i punti deboli. Leggilo come antidoto all'eccesso di fiducia.")}</p>
        <div class="verifica-griglia">
          ${(m.contraddittorio.critiche || []).map(c => `<div class="callout diavolo"><span class="segno">😈</span><span><strong>${esc(c.punto)}</strong>${c.spiegazione ? ` — ${esc(c.spiegazione)}` : ''}</span></div>`).join('')}
          ${(m.contraddittorio.bias_possibili || []).map(b => `<div class="callout div"><span class="segno">⚖</span><span>${t('Possibile bias: {b}', { b: esc(b) })}</span></div>`).join('')}
          ${(m.contraddittorio.da_verificare || []).map(v => `<div class="callout lac"><span class="segno">🔍</span><span>${t('Da verificare in autonomia: {v}', { v: esc(v) })}</span></div>`).join('')}
        </div>
      </section>` : ''}

      ${m.verifica ? `
      <section class="sezione-report blocco-report" id="verifica">
        <h2>${t('Verifica incrociata')}</h2>
        <p class="nota-sezione">${t('Copertura complessiva {v}/5.', { v: m.verifica.voto_copertura ?? '—' })} ${esc(m.verifica.commento || '')}</p>
        <div class="verifica-griglia">
          ${(m.verifica.convergenze || []).map(c => `<div class="callout conv"><span class="segno">✔</span><span>${esc(c.affermazione)} <span class="fonti-rif">${(c.fonti || []).map(n => `<a class="cit" href="#fonte-${n}">${n}</a>`).join('')}</span></span></div>`).join('')}
          ${(m.verifica.divergenze || []).map(d => `<div class="callout div"><span class="segno">⚠</span><span><strong>${esc(d.tema)}</strong>${d.dettaglio ? ` — ${esc(d.dettaglio)}` : ''}</span></div>`).join('')}
          ${(m.verifica.lacune || []).map(l => `<div class="callout lac"><span class="segno">？</span><span>${t('Lacuna informativa: {l}', { l: esc(l) })}</span></div>`).join('')}
        </div>
      </section>` : ''}

      <section class="sezione-report blocco-report" id="qualita">
        <h2>${t('Qualità delle fonti')}</h2>
        <div class="qualita-griglia">
          ${disegnaBilancio(r.bilancio_fonti, fonti.length)}
          ${r.matrice_temi?.length ? disegnaMatrice(r.matrice_temi, fonti) : ''}
        </div>
        ${r.bilancio_fonti?.avviso_qualita ? `<div class="callout div" style="margin-top:10px"><span class="segno">⚠</span><span>${t('Più di metà delle fonti sono blog o pagine commerciali: tratta i numeri con prudenza.')}</span></div>` : ''}
      </section>

      ${r.protagonisti?.length ? `
      <section class="sezione-report blocco-report" id="protagonisti">
        <h2>${t('Protagonisti e luoghi')}</h2>
        <div class="protagonisti-griglia">
          ${r.protagonisti.map(p => `
          <button class="protagonista" data-tema="${esc(p.nome)}" title="${t('Evidenzia nel report')}">
            <span class="icona-p">${TIPO_ICONA[p.tipo] || '🔹'}</span>
            <span class="nome-p">${esc(p.nome)}</span>
            <span class="fonti-p">${p.fonti.map(n => `<a class="cit" href="#fonte-${n}">${n}</a>`).join('')}</span>
          </button>`).join('')}
        </div>
      </section>` : ''}

      ${r.galleria?.length > 1 ? `
      <section class="sezione-report blocco-report" id="galleria">
        <h2>${t('Galleria dalle fonti')}</h2>
        <p class="nota-sezione">${t('Immagini raccolte dalle pagine analizzate; il numero rimanda alla fonte. Se una non appare, il sito la protegge.')}</p>
        <div class="galleria-griglia">
          ${r.galleria.map(g => `
          <figure class="foto-card">
            <img src="${esc(g.src)}" alt="${esc(g.alt)}" loading="lazy">
            <figcaption>${esc((g.alt || '').slice(0, 90))} <a class="cit" href="#fonte-${g.fonte}">${g.fonte}</a></figcaption>
          </figure>`).join('')}
        </div>
      </section>` : ''}

      ${r.faq?.length ? `
      <section class="sezione-report blocco-report" id="faq">
        <h2>${t('Domande frequenti')}</h2>
        <div class="faq-lista">
          ${r.faq.map(f => `<details><summary>${esc(f.domanda)}</summary><div class="risposta prosa">${mdAHtml(f.risposta)}</div></details>`).join('')}
        </div>
      </section>` : ''}

      ${r.glossario?.length ? `
      <section class="sezione-report blocco-report" id="glossario">
        <h2>${t('Glossario')}</h2>
        <p class="nota-sezione">${t('I termini del glossario sono sottolineati nel testo: passaci sopra per la definizione.')}</p>
        <div class="glossario-griglia">
          ${r.glossario.map(g => `<dl class="voce-glossario"><dt>${esc(g.termine)}</dt><dd>${esc(g.definizione)}</dd></dl>`).join('')}
        </div>
      </section>` : ''}

      ${r.prossime_missioni?.length ? `
      <section class="sezione-report blocco-report" id="prossime">
        <h2>${t('Prossime missioni consigliate')}</h2>
        <div class="prossime-griglia">
          ${r.prossime_missioni.map(p => `
          <div class="prossima-card">
            <div class="argomento-p">${esc(p.argomento)}</div>
            <div class="perche-p">${esc(p.perche || '')}</div>
            <button class="bottone carta lancia-prossima" data-argomento="${esc(p.argomento)}">${t('🐾 Prepara missione')}</button>
          </div>`).join('')}
        </div>
      </section>` : ''}

      <section class="sezione-report blocco-report" id="fonti">
        <h2>${t('Fonti ({n})', { n: fonti.length })}</h2>
        <div class="fonti-lista">
          ${fonti.map(f => `
          <div class="fonte-card" id="fonte-${f.n}">
            <div class="fonte-numero">${f.n}</div>
            <div class="fonte-corpo">
              <div class="titolo-fonte">${f.url
                ? `<a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.titolo || f.dominio)} ↗</a>`
                : `📄 ${esc(f.titolo || t('Documento locale'))}`}</div>
              <div class="riga-fonte">
                <span>${f.locale ? t('documento locale') : esc(f.dominio)}</span>
                ${f.data_pub ? `<span class="tipo-chip">${esc(f.data_pub)}</span>` : ''}
                ${f.analisi?.tipo_fonte ? `<span class="tipo-chip fonte-tipo">${esc(f.analisi.tipo_fonte)}</span>` : ''}
                <span class="affidabilita" title="${t('Affidabilità stimata {a}/5', { a: f.analisi?.affidabilita ?? '—' })}">${stelle(f.analisi?.affidabilita)}</span>
                ${f.analisi?.sospetto_ai ? `<span class="tipo-chip sospetto-ai" title="${t('L’Analista sospetta che questo testo sia stato generato da un’AI: valuta con prudenza')}">${t('🤖 possibile testo AI')}</span>` : ''}
                ${f.snapshot ? `<a class="tipo-chip" href="/api/missioni/${id}/cassaforte/${f.n}" target="_blank" rel="noopener" title="${t('Copia della pagina salvata al momento della raccolta: sopravvive anche se la fonte sparisce')}">${t('📦 copia archiviata')}</a>` : ''}
                <span class="stato-bibliografia" data-fonte-stato="${f.n}">${badgeBibliografia(m.bibliografia, f.n)}</span>
              </div>
              ${f.analisi?.sintesi ? `<div class="sintesi-fonte">${esc(f.analisi.sintesi)}</div>` : ''}
              ${f.analisi?.punti_chiave?.length ? `
              <details><summary>${t('Punti chiave estratti ({n})', { n: f.analisi.punti_chiave.length })}</summary>
                <ul>${f.analisi.punti_chiave.map(p => `<li>${esc(p)}</li>`).join('')}</ul>
              </details>` : ''}
            </div>
            ${f.immagini?.[0] ? `<img class="anteprima-fonte" src="${esc(f.immagini[0].src)}" alt="" loading="lazy">` : ''}
          </div>`).join('')}
        </div>
      </section>

      <footer class="doc-piede">
        <span>${t('🐾 Dossier generato in locale da Segugio — verifica sempre le informazioni critiche sulle fonti originali.')}</span>
        <span>${fmtData(m.conclusa)} · ${esc(m.modello)}</span>
      </footer>
    </article>
  </div>

  <button class="chat-apri" id="chat-apri" title="${t('Fai una domanda al dossier')}">💬</button>
  <div class="chat-pannello" id="chat-pannello" hidden>
    <header>
      <span>${t('💬 Chiedi al dossier')}</span>
      <button id="chat-chiudi" title="${t('Chiudi')}">✕</button>
    </header>
    <div class="chat-corpo" id="chat-corpo">
      <div class="chat-nota">${t('Il Bibliotecario risponde usando solo le {n} fonti di questo dossier, con citazioni. Le domande restano salvate nel report.', { n: fonti.length })}</div>
      ${(m.domande || []).map(d => `
        <div class="chat-msg utente">${esc(d.domanda)}</div>
        <div class="chat-msg bot prosa">${mdAHtml(d.risposta)}</div>`).join('')}
    </div>
    <form class="chat-input" id="chat-form">
      <input type="text" id="chat-domanda" placeholder="${t('Es. quale fonte parla dei prezzi?')}" maxlength="400" autocomplete="off">
      <button class="bottone mini" type="submit" id="chat-invia">➤</button>
    </form>
  </div>
  </div>`;

  /* ---------- comportamenti ---------- */
  document.getElementById('bottone-stampa').addEventListener('click', () => window.print());
  gestisciEsporta();
  gestisciTema();
  gestisciFocus();
  gestisciDoppioCieco();
  gestisciAscolta(m, r);
  gestisciAggiorna(id);
  gestisciSorveglianza(id);
  gestisciGemella(id, m);
  gestisciBibliografia(id);
  gestisciDiff(id, m);
  gestisciSlide(id, r);
  gestisciPodcast(id);
  gestisciLan(id);
  gestisciChat(id);
  gestisciNote(id, m);
  gestisciImmaginiRotte();
  gestisciTemi();
  gestisciProssime(m);
  attivaIndice();
  attivaRicercaReport();
  attivaTooltipGrafici();
  attivaTabelleGrafici();
  attivaAnteprimaCitazioni(perN);
  attivaGlossarioVivo(r.glossario || []);
  attivaProgressoLettura();
  evidenziaNoteEsistenti(m);
}

/* Il Redattore a volte ripete il titolo come prima riga: toglilo. */
function pulisciContenuto(md, titolo) {
  const righe = String(md || '').split('\n');
  const prima = (righe[0] || '').replace(/^#+\s*|\*\*/g, '').trim().toLowerCase();
  const x = String(titolo || '').trim().toLowerCase();
  if (x && prima && (prima === x || (prima.startsWith(x.slice(0, 30)) && prima.length < x.length + 15))) {
    return righe.slice(1).join('\n').trim();
  }
  return md;
}

function badgeBibliografia(bib, n) {
  const e = bib?.esiti?.find(v => v.n === n);
  if (!e) return '';
  const mappa = {
    ok: [t('✔ ancora identica'), 'bib-ok'],
    raggiungibile: [t('✔ raggiungibile'), 'bib-ok'],
    cambiata: [t('✎ pagina cambiata'), 'bib-warn'],
    irraggiungibile: [t('✗ irraggiungibile'), 'bib-ko'],
    locale: [t('📄 locale'), 'bib-ok'],
  };
  const [testo, classe] = mappa[e.stato] || [e.stato, 'bib-warn'];
  return `<span class="tipo-chip ${classe}" title="${t('Verifica bibliografia del {d}', { d: bib.verificata?.slice(0, 10) || '' })}">${testo}</span>`;
}

/* ================= componenti ================= */

function stelle(v) {
  const n = Math.max(0, Math.min(5, Math.round(v || 0)));
  return '<span class="pieno">' + '●'.repeat(n) + '</span><span class="vuoto">' + '●'.repeat(5 - n) + '</span>';
}

function badgeConfidenza(c) {
  if (!c) return '';
  const nome = { alta: t('confidenza alta'), media: t('confidenza media'), bassa: t('confidenza bassa') }[c.livello] || '';
  const spiega = t('{u} fonti diverse citate · {c} citazioni · affidabilità media {a}/5', { u: c.fonti_uniche, c: c.citazioni, a: c.affidabilita_media });
  return `<span class="badge-conf conf-${c.livello}" data-tip="${esc(spiega)}">${nome}</span>`;
}

function disegnaGrafico(g, i) {
  const max = Math.max(...g.voci.map(v => v.valore));
  return `
  <figure class="grafico" id="grafico-${i}">
    <figcaption>
      <span>${esc(g.titolo)} ${g.unita && g.unita !== '(numero)' ? `<span class="unita">${t('· valori in {u}', { u: esc(g.unita) })}</span>` : ''}</span>
      <button class="toggle-tabella" data-grafico="${i}" title="${t('Alterna barre e tabella')}">${t('⊞ tabella')}</button>
    </figcaption>
    <div class="barre">
      ${g.voci.map(v => `
      <div class="riga-barra" data-tip="${esc(`${v.etichetta}: ${v.valore_testo}${v.unita ? ' ' + v.unita : ''} — [${v.fonte}]`)}">
        <span class="etich" title="${esc(v.etichetta)}">${esc(v.etichetta)}</span>
        <span class="traccia-b"><span class="barra" style="width:${Math.max(2, (v.valore / max) * 100)}%"></span></span>
        <span class="val">${fmtNum(v.valore)} <a class="cit" href="#fonte-${v.fonte}">${v.fonte}</a></span>
      </div>`).join('')}
    </div>
    <div class="tabella-scroll tabella-grafico" hidden>
      <table>
        <thead><tr><th>${t('Voce')}</th><th>${t('Valore')}</th><th>${t('Fonte')}</th></tr></thead>
        <tbody>${g.voci.map(v => `<tr><td>${esc(v.etichetta)}</td><td>${esc(v.valore_testo)}${v.unita ? ' ' + esc(v.unita) : ''}</td><td><a class="cit" href="#fonte-${v.fonte}">${v.fonte}</a></td></tr>`).join('')}</tbody>
      </table>
    </div>
    <div class="nota-fonti">${t('Dati estratti dalle fonti dagli agenti Analisti; il numero accanto al valore rimanda alla fonte.')}</div>
  </figure>`;
}

function disegnaBilancio(b, totale) {
  if (!b?.tipi?.length) return '';
  const C = 2 * Math.PI * 40;
  let offset = 0;
  const fette = b.tipi.slice(0, 5).map((x, i) => {
    const frac = x.conta / totale;
    const lung = Math.max(0, frac * C - 2);
    const s = `<circle r="40" cx="50" cy="50" class="fetta serie-${Math.min(i + 1, 5)}"
      stroke-dasharray="${lung} ${C}" stroke-dashoffset="${-offset * C}"></circle>`;
    offset += frac;
    return s;
  }).join('');
  return `
  <div class="bilancio">
    <div class="titolo-mini">${t('Tipi di fonte')}</div>
    <div class="bilancio-corpo">
      <svg viewBox="0 0 100 100" class="donut" role="img" aria-label="${t('Tipi di fonte')}">
        ${fette}
        <text x="50" y="54" text-anchor="middle" class="donut-centro">${totale}</text>
      </svg>
      <div class="legenda">
        ${b.tipi.slice(0, 5).map((x, i) => `<span class="voce-legenda"><span class="dot serie-${Math.min(i + 1, 5)}"></span>${esc(x.tipo)} <b>${x.conta}</b></span>`).join('')}
      </div>
    </div>
    ${b.eta_media_mesi != null
    ? `<div class="nota-fonti">${b.fonti_datate === 1
      ? t("Età media dell'unica fonte datata: {m} mesi.", { m: b.eta_media_mesi })
      : t('Età media delle {n} fonti datate: {m} mesi.', { n: b.fonti_datate, m: b.eta_media_mesi })}</div>`
    : `<div class="nota-fonti">${t('Data di pubblicazione non rilevata sulle fonti.')}</div>`}
  </div>`;
}

function disegnaMatrice(matrice, fonti) {
  return `
  <div class="matrice">
    <div class="titolo-mini">${t('Chi copre cosa')}</div>
    <div class="tabella-scroll">
      <table class="tabella-matrice">
        <thead><tr><th>${t('Tema')}</th>${fonti.map(f => `<th><a class="cit" href="#fonte-${f.n}" title="${esc(f.dominio)}">${f.n}</a></th>`).join('')}</tr></thead>
        <tbody>
          ${matrice.map(x => `<tr><td>${esc(x.tema)}</td>${fonti.map(f => `<td class="cella-punto">${x.fonti.includes(f.n) ? '<span class="punto-si"></span>' : ''}</td>`).join('')}</tr>`).join('')}
        </tbody>
      </table>
    </div>
  </div>`;
}

/* ================= comportamenti ================= */

function gestisciEsporta() {
  const bottone = document.getElementById('bottone-esporta');
  const tendina = document.getElementById('tendina-esporta');
  bottone.addEventListener('click', e => {
    e.stopPropagation();
    tendina.hidden = !tendina.hidden;
  });
  const chiudi = () => { tendina.hidden = true; };
  document.addEventListener('click', chiudi);
  stato.pulizie.push(() => document.removeEventListener('click', chiudi));
}

function gestisciTema() {
  document.getElementById('bottone-tema').addEventListener('click', e => {
    const sfondo = document.getElementById('sfondo-report');
    const scuro = sfondo.classList.toggle('scuro');
    localStorage.setItem('segugio-tema-report', scuro ? 'scuro' : 'chiaro');
    e.target.textContent = scuro ? '☀' : '🌙';
  });
}

function gestisciFocus() {
  document.getElementById('bottone-focus').addEventListener('click', () => {
    document.body.classList.toggle('modo-focus');
  });
}

function gestisciDoppioCieco() {
  document.getElementById('bottone-cieco').addEventListener('click', e => {
    const attivo = document.getElementById('sfondo-report').classList.toggle('doppio-cieco');
    e.target.textContent = attivo ? '👁' : '🙈';
    toast(attivo ? t('Doppio cieco: tipo e affidabilità delle fonti nascosti') : t('Doppio cieco disattivato'));
  });
}

function gestisciAscolta(m, r) {
  const bottone = document.getElementById('bottone-ascolta');
  if (!('speechSynthesis' in window)) { bottone.style.display = 'none'; return; }
  let attivo = false;
  const lingua = m.lingua === 'english' ? 'en-US' : m.lingua === 'japanese' ? 'ja-JP' : 'it-IT';

  const brani = [
    r.titolo,
    r.abstract ? `${t('Abstract')}. ${mdATesto(r.abstract)}` : '',
    ...r.sezioni.map((s, i) => `${t('SEZIONE {nn}', { nn: i + 1 })}. ${s.titolo}. ${mdATesto(s.contenuto_md)}`),
    r.conclusioni_md ? `${t('Conclusioni')}. ${mdATesto(r.conclusioni_md)}` : '',
  ].filter(Boolean);

  bottone.addEventListener('click', () => {
    if (attivo) {
      speechSynthesis.cancel();
      attivo = false;
      bottone.textContent = t('▶ Ascolta');
      return;
    }
    speechSynthesis.cancel();
    for (const b of brani) {
      // spezza i brani lunghi: alcuni motori TTS troncano oltre ~1500 caratteri
      for (let i = 0; i < b.length; i += 1400) {
        const u = new SpeechSynthesisUtterance(b.slice(i, i + 1400));
        u.lang = lingua;
        u.rate = 1.02;
        speechSynthesis.speak(u);
      }
    }
    attivo = true;
    bottone.textContent = t('⏹ Ferma');
    const controllo = setInterval(() => {
      if (!speechSynthesis.speaking && attivo) {
        attivo = false;
        bottone.textContent = t('▶ Ascolta');
        clearInterval(controllo);
      }
    }, 800);
    stato.pulizie.push(() => clearInterval(controllo));
  });
  stato.pulizie.push(() => speechSynthesis.cancel());
}

function gestisciAggiorna(id) {
  document.getElementById('bottone-aggiorna').addEventListener('click', async () => {
    if (!confirm(t('Lanciare una nuova edizione di questo dossier? La muta rifarà la ricerca da capo e riassumerà cosa è cambiato.'))) return;
    try {
      const r = await api('/api/missioni', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ da: id }),
      });
      if (r.in_coda) toast(t('Nuova edizione in coda (posizione {p})', { p: r.posizione }));
      location.hash = `#/missione/${r.id}`;
    } catch (e) { toast(e.message, true); }
  });
}

function gestisciSorveglianza(id) {
  const bottone = document.getElementById('bottone-sorveglia');
  let attiva = false;
  api('/api/sorveglianze').then(lista => {
    attiva = lista.some(s => s.missione_id === id && s.attiva);
    if (attiva) bottone.textContent = t('⏰ Sorvegliato — tocca per rimuovere');
  }).catch(() => {});
  bottone.addEventListener('click', async () => {
    try {
      if (attiva) {
        await api(`/api/sorveglianze/${id}`, { method: 'DELETE' });
        attiva = false;
        bottone.textContent = t('⏰ Sorveglia (edizioni automatiche)');
        toast(t('Sorveglianza rimossa'));
        return;
      }
      const ore = prompt(t('Ogni quante ore il Cronista deve rigenerare il dossier?\n(es. 24 = ogni giorno, 168 = ogni settimana — serve che Segugio sia in esecuzione)'), '24');
      if (!ore) return;
      await api('/api/sorveglianze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ missione_id: id, ogni_ore: parseInt(ore, 10) }),
      });
      attiva = true;
      bottone.textContent = t('⏰ Sorvegliato — tocca per rimuovere');
      toast(t('Il Cronista rigenererà il dossier ogni {h} ore 🐾', { h: ore }));
    } catch (e) { toast(e.message, true); }
  });
}

function gestisciGemella(id, m) {
  document.getElementById('bottone-gemella').addEventListener('click', async () => {
    const altro = (stato.salute.modelli || []).find(x => x !== m.modello);
    if (!altro) return toast(t('Serve un secondo modello installato (es. ollama pull llama3.2)'), true);
    if (!confirm(t('Rifare lo stesso dossier con {m}?\nAlla fine un agente confronterà i due risultati: dove concordano è più affidabile.', { m: altro }))) return;
    try {
      const r = await api('/api/missioni', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ da: id, gemella: true, modello: altro }),
      });
      if (r.in_coda) toast(t('Dossier gemello in coda (posizione {p})', { p: r.posizione }));
      location.hash = `#/missione/${r.id}`;
    } catch (e) { toast(e.message, true); }
  });
}

function gestisciBibliografia(id) {
  const bottone = document.getElementById('bottone-bibliografia');
  bottone.addEventListener('click', async () => {
    bottone.textContent = t('🔗 Verifico le fonti…');
    bottone.disabled = true;
    try {
      const bib = await api(`/api/missioni/${id}/bibliografia`, { method: 'POST' });
      for (const posto of document.querySelectorAll('[data-fonte-stato]')) {
        posto.innerHTML = badgeBibliografia(bib, parseInt(posto.dataset.fonteStato, 10));
      }
      const problemi = bib.esiti.filter(e => e.stato === 'cambiata' || e.stato === 'irraggiungibile').length;
      toast(problemi ? t('Verifica completata: {n} fonti cambiate o sparite (vedi sezione Fonti)', { n: problemi }) : t('Verifica completata: tutte le fonti sono ancora al loro posto ✔'));
    } catch (e) { toast(e.message, true); }
    bottone.textContent = t('🔗 Verifica se le fonti sono ancora lì');
    bottone.disabled = false;
  });
}

/* --- diff tra edizioni --- */
function diffParole(vecchio, nuovo) {
  const a = String(vecchio).split(/\s+/).slice(0, 600);
  const b = String(nuovo).split(/\s+/).slice(0, 600);
  const dp = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { out.push(esc(a[i])); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push(`<del>${esc(a[i])}</del>`); i++; }
    else { out.push(`<ins>${esc(b[j])}</ins>`); j++; }
  }
  while (i < a.length) { out.push(`<del>${esc(a[i])}</del>`); i++; }
  while (j < b.length) { out.push(`<ins>${esc(b[j])}</ins>`); j++; }
  return out.join(' ');
}

function gestisciDiff(id, m) {
  const bottone = document.getElementById('bottone-diff');
  if (!bottone) return;
  bottone.addEventListener('click', async () => {
    try {
      const vecchia = await api(`/api/missioni/${m.parent_id}`);
      if (!vecchia.report) return toast(t('Edizione precedente senza report'), true);
      const coppie = m.report.sezioni.map((s, i) => {
        const vs = vecchia.report.sezioni.find(x => x.titolo === s.titolo) || vecchia.report.sezioni[i];
        return { titolo: s.titolo, vecchio: vs?.contenuto_md || '', nuovo: s.contenuto_md };
      });
      const pannello = document.createElement('div');
      pannello.className = 'diff-pannello';
      pannello.innerHTML = `
        <div class="diff-scatola">
          <header><span>${t("🔀 Differenze con l'edizione {e} ({d})", { e: vecchia.edizione || 1, d: esc((vecchia.conclusa || '').slice(0, 10)) })}</span>
          <button class="diff-chiudi">${t('✕ Chiudi')}</button></header>
          <div class="diff-corpo">
            <p class="nota-sezione">${t('<del>barrato</del> = rimosso · <ins>evidenziato</ins> = aggiunto in questa edizione')}</p>
            ${coppie.map(c => `<h3>${esc(c.titolo)}</h3><div class="diff-testo">${diffParole(c.vecchio, c.nuovo)}</div>`).join('')}
          </div>
        </div>`;
      document.body.appendChild(pannello);
      pannello.querySelector('.diff-chiudi').addEventListener('click', () => pannello.remove());
      pannello.addEventListener('click', e => { if (e.target === pannello) pannello.remove(); });
      stato.pulizie.push(() => pannello.remove());
    } catch (e) { toast(e.message, true); }
  });
}

function gestisciSlide(id, r) {
  document.getElementById('bottone-slide').addEventListener('click', async () => {
    try {
      const svgTesto = await (await fetch(`/api/missioni/${id}/slide.svg`)).text();
      const blob = new Blob([svgTesto], { type: 'image/svg+xml' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = 2400;
        canvas.height = 1350;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, 2400, 1350);
        URL.revokeObjectURL(url);
        canvas.toBlob(png => {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(png);
          a.download = `segugio-slide-${(r.titolo || 'report').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}.png`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        }, 'image/png');
      };
      img.onerror = () => toast(t('Slide non generabile'), true);
      img.src = url;
    } catch (e) { toast(e.message, true); }
  });
}

function gestisciPodcast(id) {
  const bottone = document.getElementById('bottone-podcast');
  let attesa = null;
  bottone.addEventListener('click', async e => {
    e.stopPropagation();
    try {
      const r = await api(`/api/missioni/${id}/podcast`);
      if (r.pronto) {
        window.location.href = `/api/missioni/${id}/podcast/file`;
        return;
      }
      bottone.textContent = t('🎙 Podcast in preparazione…');
      toast(t('Il podcast è in preparazione: parte il download appena pronto'));
      clearInterval(attesa);
      attesa = setInterval(async () => {
        try {
          const s = await api(`/api/missioni/${id}/podcast`);
          if (s.pronto) {
            clearInterval(attesa);
            bottone.textContent = t('Podcast audio (.m4a)');
            window.location.href = `/api/missioni/${id}/podcast/file`;
          }
        } catch (err) {
          clearInterval(attesa);
          bottone.textContent = t('Podcast audio (.m4a)');
          toast(err.message, true);
        }
      }, 4000);
      stato.pulizie.push(() => clearInterval(attesa));
    } catch (err) { toast(err.message, true); }
  });
}

function gestisciLan(id) {
  const bottone = document.getElementById('bottone-lan');
  if (!bottone) return;
  bottone.addEventListener('click', async () => {
    const url = `${stato.salute.lan_url}/#/report/${id}`;
    try {
      await navigator.clipboard.writeText(url);
      toast(t('Link copiato: {u} (stessa rete Wi-Fi)', { u: url }));
    } catch {
      prompt(t('Copia questo link e aprilo dal telefono (stessa rete Wi-Fi):'), url);
    }
  });
}

function gestisciChat(id) {
  const pannello = document.getElementById('chat-pannello');
  const apri = document.getElementById('chat-apri');
  const corpo = document.getElementById('chat-corpo');
  const form = document.getElementById('chat-form');
  const campo = document.getElementById('chat-domanda');
  const invia = document.getElementById('chat-invia');

  apri.addEventListener('click', () => {
    pannello.hidden = !pannello.hidden;
    if (!pannello.hidden) { campo.focus(); corpo.scrollTop = corpo.scrollHeight; }
  });
  document.getElementById('chat-chiudi').addEventListener('click', () => { pannello.hidden = true; });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const domanda = campo.value.trim();
    if (domanda.length < 3) return;
    campo.value = '';
    invia.disabled = true;
    corpo.insertAdjacentHTML('beforeend', `<div class="chat-msg utente">${esc(domanda)}</div><div class="chat-msg bot attesa-msg">${t('Il Bibliotecario sfoglia il dossier…')}</div>`);
    corpo.scrollTop = corpo.scrollHeight;
    const attesa = corpo.querySelector('.attesa-msg');
    try {
      const { risposta } = await api(`/api/missioni/${id}/chiedi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domanda }),
      });
      attesa.classList.remove('attesa-msg');
      attesa.classList.add('prosa');
      attesa.innerHTML = mdAHtml(risposta);
    } catch (err) {
      attesa.classList.remove('attesa-msg');
      attesa.innerHTML = `<em>${esc(err.message)}</em>`;
    }
    corpo.scrollTop = corpo.scrollHeight;
    invia.disabled = false;
  });
}

function gestisciImmaginiRotte() {
  document.querySelectorAll('.documento img, .copertina img').forEach(img => {
    img.addEventListener('error', () => {
      const figura = img.closest('figure, .foto-card');
      if (figura) figura.remove();
      else img.remove();
    }, { once: true });
  });
}

function gestisciTemi() {
  document.querySelectorAll('[data-tema]').forEach(b => {
    b.addEventListener('click', () => {
      const input = document.getElementById('cerca-report');
      input.value = b.dataset.tema;
      input.dispatchEvent(new Event('input'));
      input.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  });
}

function gestisciProssime(m) {
  document.querySelectorAll('.lancia-prossima').forEach(b => {
    b.addEventListener('click', () => {
      localStorage.setItem('segugio-prefill', JSON.stringify({
        argomento: b.dataset.argomento,
        profondita: m.profondita,
        stile: m.stile,
        lingua: m.lingua,
        modello: m.modello,
      }));
      location.hash = '#/';
      toast(t('Modulo precompilato: rivedi e lancia 🐾'));
    });
  });
}

/* --- annotazioni personali --- */
function gestisciNote(id, m) {
  const radice = document.querySelector('.documento');
  const bottone = document.createElement('button');
  bottone.className = 'bottone-annota';
  bottone.textContent = t('🖍 Annota');
  bottone.hidden = true;
  document.body.appendChild(bottone);
  stato.pulizie.push(() => bottone.remove());

  let selezione = null;
  radice.addEventListener('mouseup', () => {
    setTimeout(() => {
      const sel = window.getSelection();
      const testo = sel?.toString().trim() || '';
      if (testo.length < 3 || testo.length > 300 || sel.isCollapsed) { bottone.hidden = true; return; }
      const nodo = sel.anchorNode?.parentElement;
      const sezione = nodo?.closest('.sezione-report, .abstract');
      if (!sezione) { bottone.hidden = true; return; }
      const r = sel.getRangeAt(0).getBoundingClientRect();
      selezione = { testo: testo.slice(0, 200), sezione_id: sezione.id || 'abstract' };
      bottone.style.left = `${Math.min(r.left + r.width / 2, window.innerWidth - 90)}px`;
      bottone.style.top = `${r.top - 40 + window.scrollY}px`;
      bottone.hidden = false;
    }, 10);
  });
  document.addEventListener('mousedown', e => { if (e.target !== bottone) bottone.hidden = true; }, true);

  bottone.addEventListener('click', async () => {
    if (!selezione) return;
    const nota = prompt(t('La tua nota su:\n«{t}…»', { t: selezione.testo.slice(0, 80) }));
    if (!nota) return;
    try {
      await api(`/api/missioni/${id}/note`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sezione_id: selezione.sezione_id, testo_selezionato: selezione.testo, nota }),
      });
      toast(t('Nota salvata 🖍'));
      const y = window.scrollY;
      await vistaReport(id);
      window.scrollTo(0, y);
    } catch (e) { toast(e.message, true); }
  });

  document.querySelectorAll('[data-elimina-nota]').forEach(b => {
    b.addEventListener('click', async e => {
      e.preventDefault();
      try {
        await api(`/api/missioni/${id}/note/${b.dataset.eliminaNota}`, { method: 'DELETE' });
        const y = window.scrollY;
        await vistaReport(id);
        window.scrollTo(0, y);
      } catch (err) { toast(err.message, true); }
    });
  });
}

function evidenziaNoteEsistenti(m) {
  for (const n of m.note_lettura || []) {
    if (!n.testo_selezionato || n.testo_selezionato.length < 3) continue;
    const sezione = document.getElementById(n.sezione_id) || document.querySelector('.abstract');
    if (!sezione) continue;
    const cammino = document.createTreeWalker(sezione, NodeFilter.SHOW_TEXT, {
      acceptNode: x => x.parentElement?.closest('mark, a, code') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    while (cammino.nextNode()) {
      const nodo = cammino.currentNode;
      const idx = nodo.textContent.indexOf(n.testo_selezionato.slice(0, 80));
      if (idx === -1) continue;
      const lunghezza = Math.min(n.testo_selezionato.length, nodo.textContent.length - idx);
      const mk = document.createElement('mark');
      mk.className = 'nota-mark';
      mk.title = `🖍 ${n.nota}`;
      const resto = nodo.splitText(idx);
      resto.textContent = resto.textContent.slice(lunghezza);
      mk.textContent = n.testo_selezionato.slice(0, lunghezza);
      resto.parentNode.insertBefore(mk, resto);
      break;
    }
  }
}

function attivaTooltipGrafici() {
  document.querySelectorAll('[data-tip]').forEach(el => {
    el.addEventListener('mousemove', e => mostraTooltip(esc(el.dataset.tip), e.clientX, e.clientY));
    el.addEventListener('mouseleave', nascondiTooltip);
  });
  stato.pulizie.push(nascondiTooltip);
}

function attivaTabelleGrafici() {
  document.querySelectorAll('.toggle-tabella').forEach(b => {
    b.addEventListener('click', () => {
      const fig = document.getElementById(`grafico-${b.dataset.grafico}`);
      const barre = fig.querySelector('.barre');
      const tabella = fig.querySelector('.tabella-grafico');
      const aTabella = tabella.hidden;
      tabella.hidden = !aTabella;
      barre.style.display = aTabella ? 'none' : '';
      b.textContent = aTabella ? t('▤ barre') : t('⊞ tabella');
    });
  });
}

function attivaAnteprimaCitazioni(perN) {
  const radice = document.querySelector('.documento');
  const sopra = e => {
    const cit = e.target.closest('a.cit');
    if (!cit) return;
    const n = parseInt(cit.textContent, 10);
    const f = perN.get(n);
    if (!f) return;
    mostraTooltip(
      `<strong>[${n}] ${esc(f.titolo || f.dominio)}</strong><br>${esc(f.dominio)}${f.data_pub ? ` · ${esc(f.data_pub)}` : ''} · ${t('Affidabilità stimata {a}/5', { a: f.analisi?.affidabilita ?? '—' })}`,
      e.clientX, e.clientY,
    );
  };
  const fuori = e => { if (e.target.closest?.('a.cit')) nascondiTooltip(); };
  radice.addEventListener('mouseover', sopra);
  radice.addEventListener('mouseout', fuori);
  stato.pulizie.push(() => { radice.removeEventListener('mouseover', sopra); radice.removeEventListener('mouseout', fuori); });
}

function attivaGlossarioVivo(glossario) {
  if (!glossario.length) return;
  const definizioni = new Map(glossario
    .filter(g => g.termine && g.termine.length >= 4)
    .map(g => [g.termine.toLowerCase(), { termine: g.termine, def: g.definizione }]));
  if (!definizioni.size) return;
  let avvolti = 0;
  for (const prosa of document.querySelectorAll('.sezione-report .prosa')) {
    const usatiQui = new Set();
    const cammino = document.createTreeWalker(prosa, NodeFilter.SHOW_TEXT, {
      acceptNode: n => n.parentElement?.closest('a, code, .termine-vivo') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    const nodi = [];
    while (cammino.nextNode()) nodi.push(cammino.currentNode);
    for (const nodo of nodi) {
      if (avvolti > 60) return;
      const testo = nodo.textContent;
      const basso = testo.toLowerCase();
      for (const [chiave, voce] of definizioni) {
        if (usatiQui.has(chiave)) continue;
        const idx = basso.indexOf(chiave);
        if (idx === -1) continue;
        const prima = idx === 0 || /[\s('"«「]/.test(basso[idx - 1]);
        const dopo = idx + chiave.length >= basso.length || /[\s).,;:!?'"»」、。]/.test(basso[idx + chiave.length]);
        if (!prima || !dopo) continue;
        const span = document.createElement('span');
        span.className = 'termine-vivo';
        span.dataset.def = voce.def;
        span.textContent = testo.slice(idx, idx + chiave.length);
        const resto = nodo.splitText(idx);
        resto.textContent = resto.textContent.slice(chiave.length);
        resto.parentNode.insertBefore(span, resto);
        usatiQui.add(chiave);
        avvolti++;
        break; // il nodo è cambiato: passa al prossimo
      }
    }
  }
  document.querySelectorAll('.termine-vivo').forEach(el => {
    el.addEventListener('mousemove', e => mostraTooltip(`<strong>${esc(el.textContent)}</strong><br>${esc(el.dataset.def)}`, e.clientX, e.clientY));
    el.addEventListener('mouseleave', nascondiTooltip);
  });
}

function attivaProgressoLettura() {
  const barra = document.getElementById('lettura-progresso');
  const su = () => {
    const h = document.documentElement;
    const max = h.scrollHeight - h.clientHeight;
    barra.style.width = max > 0 ? `${(h.scrollTop / max) * 100}%` : '0%';
  };
  window.addEventListener('scroll', su, { passive: true });
  su();
  stato.pulizie.push(() => window.removeEventListener('scroll', su));
}

function attivaIndice() {
  const voci = document.querySelectorAll('.indice a[data-voce]');
  if (!voci.length || !('IntersectionObserver' in window)) return;
  const oss = new IntersectionObserver(entries => {
    for (const en of entries) {
      if (en.isIntersecting) {
        voci.forEach(v => v.classList.toggle('corrente', v.dataset.voce === en.target.id));
        break;
      }
    }
  }, { rootMargin: '-15% 0px -70% 0px' });
  document.querySelectorAll('[id]').forEach(el => {
    if ([...voci].some(v => v.dataset.voce === el.id)) oss.observe(el);
  });
  stato.pulizie.push(() => oss.disconnect());
}

function attivaRicercaReport() {
  const input = document.getElementById('cerca-report');
  const conta = document.getElementById('conta-ricerca');
  const radice = document.querySelector('.documento');
  if (!input) return;
  let timer;

  function rimuoviEvidenze() {
    radice.querySelectorAll('mark[data-ric]').forEach(mk => {
      mk.replaceWith(document.createTextNode(mk.textContent));
    });
    radice.normalize();
  }

  function evidenzia(q) {
    rimuoviEvidenze();
    conta.textContent = '';
    if (q.length < 3) return;
    const norma = q.toLowerCase();
    const cammino = document.createTreeWalker(radice, NodeFilter.SHOW_TEXT, {
      acceptNode: n => {
        if (!n.textContent.toLowerCase().includes(norma)) return NodeFilter.FILTER_REJECT;
        const p = n.parentElement;
        if (!p || p.closest('.doc-strumenti, script, style, mark')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const nodi = [];
    while (cammino.nextNode()) nodi.push(cammino.currentNode);
    let totale = 0;
    for (const nodo of nodi) {
      const testo = nodo.textContent;
      const frammenti = document.createDocumentFragment();
      let pos = 0;
      let idx;
      while ((idx = testo.toLowerCase().indexOf(norma, pos)) !== -1) {
        frammenti.appendChild(document.createTextNode(testo.slice(pos, idx)));
        const mk = document.createElement('mark');
        mk.dataset.ric = '1';
        mk.textContent = testo.slice(idx, idx + q.length);
        frammenti.appendChild(mk);
        pos = idx + q.length;
        totale++;
      }
      frammenti.appendChild(document.createTextNode(testo.slice(pos)));
      nodo.replaceWith(frammenti);
    }
    conta.textContent = totale ? t('{n} risultati', { n: totale }) : t('nessun risultato');
    radice.querySelectorAll('details').forEach(d => { if (d.querySelector('mark[data-ric]')) d.open = true; });
    const primo = radice.querySelector('mark[data-ric]');
    if (primo) primo.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => evidenzia(input.value.trim()), 260);
  });
}

/* ================= replay della missione ================= */
export async function vistaReplay(id) {
  let m;
  try { m = await api(`/api/missioni/${id}`); }
  catch { $vista.innerHTML = `<div class="contenitore"><div class="vuoto">${t('Missione non trovata.')}</div></div>`; return; }
  const log = (m.log || []).filter(v => v.t);
  if (log.length < 2) { $vista.innerHTML = `<div class="contenitore"><div class="vuoto">${t('Diario troppo corto per il replay.')}</div></div>`; return; }

  const AGENTI_REPLAY = ['stratega', 'esploratore', 'traduttore', 'raccoglitore', 'analista', 'cacciatore', 'verificatore', 'avvocato', 'confronto', 'redattore', 'segugio'];
  $vista.innerHTML = `
  <div class="contenitore">
    <div class="plancia-testata">
      <a class="ritorno" href="#/report/${id}">${t('← torna al report')}</a>
      <h1>${t('🎬 Replay — {t}', { t: esc((m.report?.titolo || m.argomento).slice(0, 90)) })}</h1>
      <div class="meta">
        <span class="chip">${fmtData(m.creata)}</span>
        <span class="chip">${t('durata reale: {d}', { d: fmtDurata(m.durata_ms) })}</span>
        <span class="chip" id="replay-orologio"></span>
      </div>
    </div>
    <div class="progresso">
      <div class="traccia"><div class="riempimento" id="replay-riempimento"></div></div>
      <div class="riga-info">
        <span class="riga-azioni">
          <button class="bottone mini" id="replay-play">${t('⏸ Pausa')}</button>
          <button class="bottone secondario mini" data-vel="1">1×</button>
          <button class="bottone secondario mini" data-vel="2">2×</button>
          <button class="bottone secondario mini" data-vel="4">4×</button>
        </span>
        <span class="fase-etichetta" id="replay-agente"></span>
      </div>
    </div>
    <div class="console" style="max-height:60vh">
      <header>${t('Diario di bordo — replay')}</header>
      <div class="corpo" id="replay-corpo"></div>
    </div>
  </div>`;

  const $corpo = document.getElementById('replay-corpo');
  const $riemp = document.getElementById('replay-riempimento');
  const $orologio = document.getElementById('replay-orologio');
  const $agente = document.getElementById('replay-agente');
  const t0 = new Date(log[0].t).getTime();
  const tN = new Date(log[log.length - 1].t).getTime();
  const durataReale = Math.max(1000, tN - t0);
  const BASE_MS = 30000; // 30 s a velocità 1×
  let velocita = 2;
  let inPausa = false;
  let indice = 0;
  let orologioVirtuale = t0;

  const tick = setInterval(() => {
    if (inPausa) return;
    orologioVirtuale += (durataReale / BASE_MS) * 100 * velocita;
    const pct = Math.min(100, ((orologioVirtuale - t0) / durataReale) * 100);
    $riemp.style.width = `${pct}%`;
    const trascorsi = Math.floor((orologioVirtuale - t0) / 1000);
    $orologio.textContent = `⏱ ${String(Math.floor(trascorsi / 60)).padStart(2, '0')}:${String(trascorsi % 60).padStart(2, '0')}`;
    while (indice < log.length && new Date(log[indice].t).getTime() <= orologioVirtuale) {
      const v = log[indice];
      const div = document.createElement('div');
      div.className = 'riga-log';
      div.innerHTML = `<span class="agente-tag-log ${v.agente === 'segugio' ? 'segugio' : ''}">${esc(v.agente)}</span><span class="msg">${esc(v.msg)}</span>`;
      $corpo.appendChild(div);
      $corpo.scrollTop = $corpo.scrollHeight;
      if (AGENTI_REPLAY.includes(v.agente)) $agente.textContent = t('● {a} al lavoro', { a: v.agente });
      indice++;
    }
    if (indice >= log.length) {
      clearInterval(tick);
      $agente.textContent = t('✓ replay concluso');
      document.getElementById('replay-play').textContent = t('↻ Rivedi');
      document.getElementById('replay-play').onclick = () => vistaReplay(id);
    }
  }, 100);
  stato.pulizie.push(() => clearInterval(tick));

  document.getElementById('replay-play').addEventListener('click', e => {
    if (indice >= log.length) return;
    inPausa = !inPausa;
    e.target.textContent = inPausa ? t('▶ Riprendi') : t('⏸ Pausa');
  });
  document.querySelectorAll('[data-vel]').forEach(b => {
    b.addEventListener('click', () => { velocita = parseInt(b.dataset.vel, 10); toast(t('Velocità {v}×', { v: velocita })); });
  });
}
