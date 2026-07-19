// Hub eventi SSE per missione: i client ricevono il backlog alla connessione,
// poi gli eventi live. Le bozze di sezione sostituiscono la versione precedente
// nel backlog per tenerlo leggero.
const canali = new Map(); // id -> { client:Set<res>, backlog:[] }

const MAX_BACKLOG = 500;

function canale(id) {
  if (!canali.has(id)) canali.set(id, { client: new Set(), backlog: [] });
  return canali.get(id);
}

export function emetti(id, dato) {
  const c = canale(id);
  const evento = { ...dato, t: Date.now() };
  if (evento.tipo === 'bozza') {
    // tieni solo l'ultima bozza per sezione
    c.backlog = c.backlog.filter(e => !(e.tipo === 'bozza' && e.sezione === evento.sezione));
  }
  c.backlog.push(evento);
  if (c.backlog.length > MAX_BACKLOG) c.backlog.splice(0, c.backlog.length - MAX_BACKLOG);
  const riga = `data: ${JSON.stringify(evento)}\n\n`;
  for (const res of c.client) {
    try { res.write(riga); } catch { c.client.delete(res); }
  }
}

export function iscrivi(id, res) {
  const c = canale(id);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connesso\n\n');
  for (const e of c.backlog) res.write(`data: ${JSON.stringify(e)}\n\n`);
  c.client.add(res);
  const ping = setInterval(() => {
    try { res.write(': ping\n\n'); } catch { /* chiuso */ }
  }, 20000);
  res.on('close', () => {
    clearInterval(ping);
    c.client.delete(res);
  });
}

export function pulisci(id) {
  canali.delete(id);
}
