// Client Ollama: coda seriale (un modello locale alla volta), generazione
// normale o streaming, richieste JSON con format:"json" e retry sul parse.
const BASE = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';

let coda = Promise.resolve();
function inCoda(fn) {
  const p = coda.then(fn, fn);
  coda = p.catch(() => {});
  return p;
}

export async function salute() {
  try {
    const r = await fetch(`${BASE}/api/tags`, { signal: AbortSignal.timeout(4000) });
    if (!r.ok) return { ok: false, modelli: [] };
    const d = await r.json();
    const modelli = (d.models || [])
      .map(m => m.name)
      .filter(n => !/embed/i.test(n));
    return { ok: true, modelli };
  } catch {
    return { ok: false, modelli: [] };
  }
}

export function modelloPredefinito(modelli) {
  const preferenze = [/^gemma3:4b/, /^gemma3/, /^qwen3/, /^llama3/, /^qwen2\.5(?!-coder)/, /^mistral/, /./];
  for (const p of preferenze) {
    const hit = modelli.find(m => p.test(m));
    if (hit) return hit;
  }
  return null;
}

async function chiamata({ modello, sistema, prompt, json = false, temperatura = 0.4, maxToken = 1400, signal, onChunk }) {
  const corpo = {
    model: modello,
    prompt,
    system: sistema,
    stream: Boolean(onChunk),
    options: { temperature: temperatura, num_ctx: 8192, num_predict: maxToken },
  };
  if (json) corpo.format = 'json';

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error('timeout LLM')), 300000);
  const onAbort = () => controller.abort(signal?.reason || new Error('annullata'));
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const r = await fetch(`${BASE}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo),
      signal: controller.signal,
    });
    if (!r.ok) throw new Error(`Ollama HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);

    if (!onChunk) {
      const d = await r.json();
      return d.response || '';
    }

    // streaming NDJSON
    let testo = '';
    let resto = '';
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      resto += dec.decode(value, { stream: true });
      const righe = resto.split('\n');
      resto = righe.pop();
      for (const riga of righe) {
        if (!riga.trim()) continue;
        try {
          const d = JSON.parse(riga);
          if (d.response) {
            testo += d.response;
            onChunk(testo);
          }
        } catch { /* riga parziale */ }
      }
    }
    return testo;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', onAbort);
  }
}

export function genera(opzioni) {
  return inCoda(() => chiamata(opzioni));
}

export function estraiJson(testo) {
  let t = testo.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const inizio = t.search(/[[{]/);
  if (inizio === -1) throw new Error('nessun JSON nella risposta');
  t = t.slice(inizio);
  // trova la chiusura bilanciata
  const apre = t[0];
  const chiude = apre === '{' ? '}' : ']';
  let prof = 0;
  let inStr = false;
  let esc = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (esc) { esc = false; continue; }
    if (c === '\\') { esc = true; continue; }
    if (c === '"') inStr = !inStr;
    if (inStr) continue;
    if (c === apre) prof++;
    if (c === chiude) {
      prof--;
      if (prof === 0) return JSON.parse(t.slice(0, i + 1));
    }
  }
  return JSON.parse(t); // ultimo tentativo
}

// Chiede una risposta JSON con 2 tentativi; valida() può lanciare per rifiutare.
export async function chiediJson({ valida, ...opzioni }) {
  let ultimoErrore;
  for (let tentativo = 0; tentativo < 2; tentativo++) {
    const extra = tentativo === 0 ? '' :
      '\n\nATTENZIONE: il tentativo precedente non era JSON valido o completo. Rispondi ESCLUSIVAMENTE con un unico oggetto JSON valido, senza testo prima o dopo.';
    try {
      const testo = await genera({ ...opzioni, json: true, prompt: opzioni.prompt + extra });
      const dato = estraiJson(testo);
      if (valida) valida(dato);
      return dato;
    } catch (e) {
      ultimoErrore = e;
      if (opzioni.signal?.aborted) throw e;
    }
  }
  throw new Error(`risposta JSON non valida dal modello: ${ultimoErrore?.message || 'sconosciuto'}`);
}
