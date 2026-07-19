// Persistenza su file JSON: una missione = un file in data/missioni/<id>.json
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.join(__dirname, '..', 'data', 'missioni');

fs.mkdirSync(DIR, { recursive: true });

function fileDi(id) {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error('id non valido');
  return path.join(DIR, `${id}.json`);
}

export function salva(missione) {
  fs.writeFileSync(fileDi(missione.id), JSON.stringify(missione, null, 2));
}

export function carica(id) {
  const f = fileDi(id);
  if (!fs.existsSync(f)) return null;
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

export function elimina(id) {
  const f = fileDi(id);
  if (fs.existsSync(f)) fs.unlinkSync(f);
}

export function elenca() {
  return fs.readdirSync(DIR)
    .filter(f => f.endsWith('.json'))
    .map(f => {
      try {
        const m = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
        return {
          id: m.id,
          argomento: m.argomento,
          stato: m.stato,
          fase: m.fase,
          profondita: m.profondita,
          stile: m.stile,
          modello: m.modello,
          creata: m.creata,
          conclusa: m.conclusa || null,
          durata_ms: m.durata_ms || null,
          edizione: m.edizione || 1,
          parent_id: m.parent_id || null,
          gemella_di: m.gemella_di || null,
          cartella: m.cartella || null,
          punteggio: m.report?.punteggio?.lettera || null,
          aereo: Boolean(m.aereo),
          titolo: m.report?.titolo || null,
          sottotitolo: m.report?.sottotitolo || null,
          n_fonti: (m.fonti || []).filter(x => x.ok && x.analisi?.pertinente !== false).length,
          temi: m.report?.temi || [],
          errore: m.errore || null,
        };
      } catch { return null; }
    })
    .filter(Boolean)
    .sort((a, b) => (b.creata || '').localeCompare(a.creata || ''));
}
