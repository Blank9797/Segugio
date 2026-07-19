# API locale di Segugio

Base: `http://localhost:4870` (LAN: vedi `lan_url` in `/api/salute`). Tutte le risposte sono JSON salvo dove indicato. Nessuna autenticazione: l'API è pensata per uso locale (es. integrazione con altre app sul Mac).

## Stato

| Metodo | Rotta | Descrizione |
|---|---|---|
| GET | `/api/salute` | Stato Ollama, modelli, profili, missione in corso, coda, `lan_url` |

## Missioni

| Metodo | Rotta | Descrizione |
|---|---|---|
| GET | `/api/missioni` | Elenco riassuntivo (stato, titolo, cartella, punteggio, edizione) |
| GET | `/api/missioni/:id` | Missione completa (piano, fonti, analisi, verifica, contraddittorio, report, log) |
| POST | `/api/missioni` | Avvia (o accoda) una missione — corpo sotto |
| POST | `/api/missioni/batch` | `{argomenti: ["…", …], …opzioni}` — accoda più missioni (coda notturna) |
| PATCH | `/api/missioni/:id` | `{cartella}` — assegna cartella/progetto |
| POST | `/api/missioni/:id/stop` | Ferma (o rimuove dalla coda) |
| DELETE | `/api/missioni/:id` | Elimina |
| GET | `/api/missioni/:id/eventi` | SSE: `fase`, `log`, `bozza`, `conteggi`, `fine` |

Corpo di `POST /api/missioni`:

```json
{
  "argomento": "…",                 // obbligatorio
  "note": "…",
  "urls": "https://…\nhttps://…",   // fonti prioritarie
  "profondita": "rapida|standard|approfondita",
  "stile": "divulgativo|tecnico|executive|dibattito|confronto",
  "lingua": "italiano|english",
  "modello": "gemma3:4b",
  "modello_redazione": "…",          // squadra mista (facoltativo)
  "modelli_agenti": {"analista": "…", "avvocato": "…"},  // modello per singolo agente
  "aereo": false,                    // dopo la raccolta, nessun accesso alla rete
  "oscura_pii": false,               // email/telefoni rimossi dai testi
  "fonti_locali": [{"nome": "…", "testo": "…"}, {"nome": "x.pdf", "pdf_base64": "…"}],
  "feeds": ["https://…/rss"],       // voci recenti come candidati prioritari
  "cartella": "progetto-x",
  "da": "<id>",                      // nuova edizione di un dossier esistente
  "gemella": true                    // con "da": dossier gemello con altro modello
}
```

## Consultazione e strumenti sul report

| Metodo | Rotta | Descrizione |
|---|---|---|
| POST | `/api/missioni/:id/chiedi` | `{domanda}` → risposta del Bibliotecario basata solo sul dossier |
| POST | `/api/missioni/:id/note` | `{sezione_id, testo_selezionato, nota}` — annotazione personale |
| DELETE | `/api/missioni/:id/note/:nid` | Elimina annotazione |
| POST | `/api/missioni/:id/bibliografia` | Riverifica live le fonti: `ok / cambiata / irraggiungibile` |
| GET | `/api/missioni/:id/impronta` | Verifica integrità SHA-256 del report |
| GET | `/api/missioni/:id/cassaforte/:n` | Copia HTML archiviata della fonte n |

## Export

| Metodo | Rotta | Descrizione |
|---|---|---|
| GET | `/api/missioni/:id/markdown` | Dossier in Markdown |
| GET | `/api/missioni/:id/html` | Pagina HTML autonoma |
| GET | `/api/missioni/:id/registro` | Registro di caccia (audit JSON completo) |
| GET | `/api/missioni/:id/slide.svg` | Slide riassuntiva 1200×675 |
| GET | `/api/missioni/:id/podcast` | Avvia/interroga la sintesi vocale (solo macOS) |
| GET | `/api/missioni/:id/podcast/file` | Scarica il podcast `.m4a` |

## Automazione

| Metodo | Rotta | Descrizione |
|---|---|---|
| GET/POST | `/api/sorveglianze` | Il Cronista rigenera il dossier ogni `ogni_ore` ore (`{missione_id, ogni_ore}`) |
| DELETE | `/api/sorveglianze/:missioneId` | Rimuove la sorveglianza |
| GET/POST | `/api/feeds` | Feed RSS/Atom di settore (`{nome, url}`) |
| DELETE | `/api/feeds/:id` | Rimuove un feed |
| GET | `/api/databook` | Tutti i dati numerici estratti da tutti i dossier |
| POST | `/api/socratica` | `{argomento, modello?}` → 3 domande di chiarimento |
| GET | `/api/docs` | Questo documento |

Note: una sola missione alla volta (le altre entrano in coda); il Cronista salta il giro se la muta è occupata. Il podcast usa `say`/`afconvert` di macOS.
