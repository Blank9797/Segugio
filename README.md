# 🐾 Segugio

**Intelligence locale multiagente.** Una muta di agenti su modello locale (Ollama) pianifica una ricerca, fa scraping del web, analizza e incrocia le fonti, attacca il proprio stesso dossier e infine lo impagina in un report dettagliato, verificabile e consultabile — interamente sul tuo computer, senza API a pagamento e senza che un solo byte lasci la macchina se non lo decidi tu.

> Nessuna chiave API. Nessun abbonamento. Nessun dato che esce dal tuo Mac (modalità aereo). Solo Node, Ollama, e sette agenti che si mettono al lavoro.

---

## Indice

- [Perché esiste](#perché-esiste)
- [Come funziona: la muta](#come-funziona-la-muta)
- [Cosa produce: il report](#cosa-produce-il-report)
- [Report delle potenzialità](#report-delle-potenzialità)
- [Trilingue](#trilingue)
- [Avvio rapido](#avvio-rapido)
- [Architettura](#architettura)
- [API locale](#api-locale)
- [Roadmap / idee aperte](#roadmap--idee-aperte)
- [Limiti noti](#limiti-noti)

---

## Perché esiste

Gli strumenti di "deep research" in cloud (Perplexity, ChatGPT/Gemini Deep Research, Genspark…) sono potenti ma hanno tre vincoli strutturali che Segugio non ha:

1. **I tuoi dati e le tue query finiscono su un server di terzi.** Segugio gira 100% in locale: se attivi la modalità aereo, dopo la raccolta delle pagine la missione non tocca più la rete per l'intera analisi e scrittura.
2. **Paghi per token o per ricerca.** Segugio usa un modello locale via Ollama: costo marginale zero, quante ricerche vuoi.
3. **Sono scatole nere.** Segugio mostra ogni passaggio in diretta (diario di bordo, bozza in streaming), permette di rigiocarlo dopo (replay), di attaccarlo con un agente dedicato (Avvocato del Diavolo), di verificarlo (bibliografia live, impronta crittografica) e di confrontarlo con un altro modello sullo stesso argomento (dossier gemello).

Nato per un caso d'uso concreto — dossier di mercato per chi compra/rivende oggetti da collezione (original art anime, carte, ecc.) — è generico: funziona per qualunque argomento che richieda una sintesi informata e citabile.

## Come funziona: la muta

| Agente | Ruolo |
|---|---|
| 🧭 **Stratega** | Trasforma l'argomento in obiettivo, sotto-domande e query di ricerca mirate |
| 🔎 **Esploratore** | Interroga una catena di motori (Brave → DuckDuckGo → DuckDuckGo Lite → Wikipedia) e seleziona le fonti migliori, diversificate per dominio |
| 🕸️ **Raccoglitore** | Scarica le pagine con fallback anti-blocco (UA browser → UA crawler → versione AMP), estrae testo pulito, immagini e data di pubblicazione, salva uno snapshot in **cassaforte** |
| 🌐 **Traduttore** | Se le fonti nella lingua di partenza scarseggiano, rilancia la ricerca in inglese |
| 🔬 **Analista** | Per ogni fonte: sintesi, punti chiave, dati numerici, eventi datati, entità (persone/organizzazioni/luoghi), voto di affidabilità, sospetto di contenuto generato da AI |
| 🎯 **Cacciatore di numeri** | Se i dati quantitativi raccolti sono pochi, lancia una ricerca mirata a statistiche |
| ⚖️ **Verificatore** | Confronta le fonti tra loro: convergenze, divergenze, lacune informative |
| 😈 **Avvocato del Diavolo** | Attacca il dossier prima della pubblicazione: critiche, bias possibili, affermazioni da verificare in autonomia |
| ✍️ **Redattore** | Progetta la struttura, scrive ogni sezione in streaming (visibile in diretta nella plancia), poi conclusioni, prospettive, FAQ, glossario e missioni consigliate |
| ⏰ **Cronista** | *(su richiesta)* Sorveglia un dossier e ne genera automaticamente nuove edizioni a intervalli |
| 📚 **Bibliotecario** | *(su richiesta)* Risponde alle domande del lettore usando esclusivamente le fonti di quel dossier, con citazioni |

Tutti gli agenti girano sullo stesso modello locale per default, ma puoi assegnare **un modello diverso per ruolo** (es. un modello più preciso per l'Analista, uno più creativo per il Redattore).

## Cosa produce: il report

Non un blocco di testo: un documento consultabile, organizzato come un dossier professionale.

- **Copertina e galleria fotografica** — immagini reali raccolte dalle fonti, non generate
- **Numeri chiave** in stat-tile e **grafici a barre** — costruiti *solo* da dati che gli Analisti hanno trovato nel testo, mai inventati, ognuno citabile alla fonte
- **Linea del tempo** con gli eventi datati estratti dalle fonti
- **Protagonisti e luoghi** — entità aggregate con le fonti che le citano
- **Matrice temi × fonti** — chi copre cosa, a colpo d'occhio
- **Qualità delle fonti** — donut dei tipi di fonte (news/accademica/blog/commerciale…), età media, avviso se prevalgono fonti deboli
- **Punteggio di solidità A–E**, calcolato da diversità delle fonti, affidabilità media, copertura e confidenza per sezione — non un numero a caso, un indicatore leggibile a colpo d'occhio
- **Badge di confidenza per sezione** (alta/media/bassa, in base a quante fonti diverse cita)
- **Verifica incrociata** e **Contraddittorio** dell'Avvocato del Diavolo, prima delle conclusioni — così non ti fidi ciecamente
- **FAQ**, **glossario vivo** (i termini si sottolineano nel testo, la definizione appare al passaggio del mouse), **missioni consigliate** per approfondire
- **Schede fonte** con affidabilità, data, tipo, sospetto-AI, copia archiviata e stato di verifica

### Strumenti di lettura
Ricerca full-text nel documento, lettura ad alta voce (TTS), modalità focus, tema chiaro/scuro dedicato, **modalità doppio cieco** (nasconde tipo e affidabilità delle fonti per leggere senza pregiudizi), **annotazioni personali** persistenti, chat **"Chiedi al dossier"** che risponde solo dalle fonti citate.

---

## Report delle potenzialità

Cosa rende Segugio diverso da un semplice "riassumi questo con l'AI", in sintesi operativa:

### 1. Verificabilità, non solo velocità
La maggior parte dei tool di ricerca AI ottimizza per la risposta rapida. Segugio ottimizza per **quanto puoi fidarti** della risposta: ogni affermazione porta il numero della fonte, un agente dedicato la attacca prima che tu la legga, un altro la confronta con quello che dicono le altre fonti, e un terzo strumento verifica *dopo* la pubblicazione se le fonti sono ancora raggiungibili e identiche (`🔗 Verifica se le fonti sono ancora lì`). L'impronta SHA-256 del report permette di provare che non è stato alterato dopo la generazione.

### 2. Zero lock-in sui dati
Tutto vive in file JSON leggibili in `data/missioni/`. Nessun database proprietario, nessun account. Esporti in Markdown, HTML autonomo (apribile ovunque, anche senza Segugio), JSON di audit completo ("registro di caccia"), slide PNG, podcast audio. Il dossier ti appartiene.

### 3. Un secondo parere gratuito
La funzione **dossier gemello** rilancia la stessa ricerca con un modello diverso e genera un confronto automatico: dove i due modelli concordano è più probabile che sia corretto; dove divergono, sai dove guardare con più attenzione. In cloud, questo costerebbe due volte la query a due provider diversi.

### 4. Ricerca che si aggiorna da sola
Con **sorveglianza** attiva, il Cronista rigenera un dossier a intervalli regolari (ogni giorno, ogni settimana…) e produce automaticamente un riassunto "cosa è cambiato" rispetto all'edizione precedente, con **diff visivo** parola per parola. Utile per mercati che si muovono (prezzi, trend, notizie di settore).

### 5. Composabile con le tue altre app
L'intera funzionalità è esposta via API locale documentata (`API.md`, anche su `/api/docs`): un'altra tua applicazione può lanciare una missione, leggerne il report, o interrogare il Bibliotecario, senza passare dall'interfaccia web.

### 6. Pensato per chi deve *decidere*, non solo leggere
Stili di report dedicati: **executive** (numeri e implicazioni), **dibattito** (una sezione dedicata contrappone esplicitamente le due letture di un tema controverso), **confronto A/B** (struttura comparativa per due soggetti, es. "mercato Italia vs Giappone"). La modalità **socratica** fa 2-3 domande di chiarimento prima di partire, così il dossier è mirato dal primo giro.

### Confronto rapido

| | Segugio | Deep Research in cloud |
|---|---|---|
| Costo per ricerca | zero (hardware tuo) | a consumo / abbonamento |
| Dati inviati a terzi | zero (modalità aereo) | l'intera query e i risultati |
| Trasparenza del processo | diario in diretta + replay | in gran parte nascosto |
| Verifica post-pubblicazione | bibliografia live + impronta | assente |
| Secondo modello sullo stesso tema | dossier gemello, un clic | due abbonamenti diversi |
| Aggiornamento automatico nel tempo | sorveglianza + diff | assente |
| Fonti tue (PDF, note) come input | sì | limitato o assente |
| Squadra di modelli per ruolo | sì | no |

---

## Trilingue

Interfaccia in **italiano / English / 日本語**, selettore in alto a destra. I report possono essere generati in tutte e tre le lingue: prompt di redazione, export (Markdown/HTML), sintesi vocale e podcast si adattano (voci macOS: Luca/Alice per l'italiano, Samantha/Alex per l'inglese, Kyoko/O-Ren per il giapponese). Il diario di bordo degli agenti resta sempre in italiano — è la "voce" della muta.

---

## Avvio rapido

```bash
ollama serve                    # se non è già attivo
ollama pull gemma3:4b           # se non hai ancora un modello

git clone https://github.com/Blank9797/Segugio.git
cd Segugio
npm install
npm start                       # → http://localhost:4870
```

Da telefono sulla stessa rete Wi-Fi: l'indirizzo LAN è mostrato in `/api/salute` e riportato nel report (`📱 Copia link per il telefono`).

**Requisiti**: Node ≥ 18, Ollama con almeno un modello installato. La generazione podcast (`say` / `afconvert`) e le notifiche di sistema richiedono macOS; il resto è multipiattaforma.

---

## Architettura

```
segugio/
├── server.js            Express: API REST + SSE + export
├── lib/
│   ├── agents.js         Orchestratore: la pipeline dei 7+ agenti
│   ├── ollama.js          Client Ollama (coda seriale, streaming, JSON forzato)
│   ├── search.js          Catena di motori di ricerca + cache
│   ├── scraper.js         Estrazione testo/immagini con fallback anti-blocco
│   ├── store.js            Persistenza missioni (JSON su disco)
│   ├── events.js            Hub SSE per gli eventi live
│   ├── markdown.js           Renderer Markdown condiviso client/server
│   └── etichette.js           Etichette export nella lingua del report
├── public/
│   ├── app.js            Router, home, archivio, plancia missione
│   ├── report.js          Vista del report + replay
│   ├── comune.js           Utility e stato condivisi
│   ├── i18n.js              Dizionari it/en/ja dell'interfaccia
│   └── style.css             Sala operativa (scuro) + dossier (carta)
├── data/                 Missioni, cassaforte, cache (generato a runtime, non versionato)
└── API.md                Documentazione API locale
```

Una missione alla volta (il modello locale è la risorsa condivisa); le altre entrano in coda automaticamente. Porta `4870` (override `PORT`), Ollama su `11434` (override `OLLAMA_URL`).

## API locale

Ogni funzione dell'interfaccia è raggiungibile via REST, documentata in **[API.md](API.md)** (anche su `/api/docs` a server acceso): avvio missioni, coda notturna, chat sul dossier, note, verifica bibliografia, impronta, cassaforte, slide, podcast, sorveglianze, feed, databook, modalità socratica.

## Roadmap / idee aperte

Alcune direzioni non ancora esplorate: trigger di missione da webhook esterni, indicizzazione vettoriale locale per ricerca semantica nell'archivio, supporto a più lingue di redazione oltre a it/en/ja, esportazione diretta verso Notion/Obsidian.

## Limiti noti

- Pagine rese solo via JavaScript pesante (SPA senza server-side rendering) spesso non vengono raccolte: la fonte viene scartata e sostituita da un'altra
- I motori di ricerca gratuiti (Brave, DuckDuckGo) impongono rate limit: Segugio li rispetta con pause automatiche e cache, ma su uso molto intenso la ricerca può rallentare
- La qualità del report dipende dal modello locale scelto: modelli più piccoli (es. 4B) sono più veloci ma meno accurati di modelli più grandi
- Podcast e notifiche di sistema richiedono macOS

---

🐾 *Generato e mantenuto in locale. Nessun tuo dato lascia questa macchina, a meno che tu non lo decida.*
