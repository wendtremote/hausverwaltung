// Testdaten-Helfer
import { leereDaten, neueKostenart, neueBuchung } from '../core/model.js';

export function testDaten() {
  const d = leereDaten();
  const ka = (id, bereichId, gruppeId, extra = {}) => d.kostenarten.push(neueKostenart({ id, name: id, bereichId, gruppeId, ...extra }));
  ka('miete1', 'haus1', 'miete');
  ka('grundsteuer1', 'haus1', 'kosten');
  ka('zins1', 'haus1', 'darlehen_zins');
  ka('umb1', 'haus1', 'umbuchung');
  ka('umb2', 'haus2', 'umbuchung');
  ka('miete2', 'haus2', 'miete');
  ka('rente', 'privat', 'einnahmen');
  ka('lebensmittel', 'privat', 'kosten');
  d.personen.push({ id: 'anna', name: 'Anna' });
  ka('darlAnna', 'privat', 'darlehen_personen', { personId: 'anna' });
  const b = (kostenartId, datum, betrag, status = 'bezahlt', extra = {}) => {
    const k = d.kostenarten.find(x => x.id === kostenartId);
    d.buchungen.push(neueBuchung({ kostenartId, bereichId: k.bereichId, datum, betrag, status, ...extra }));
  };
  b('miete1', '2026-01-01', 900);
  b('miete1', '2026-02-01', 900);
  b('miete1', '2026-03-01', 900, 'geplant');
  b('grundsteuer1', '2026-02-15', 1099.82);
  b('zins1', '2026-01-30', 74.5);
  b('umb1', '2026-01-10', 2000);
  b('umb2', '2026-02-10', -2000);
  b('miete2', '2026-01-01', 650);
  b('rente', '2026-01-31', 2150.37);
  b('lebensmittel', '2026-01-20', 417.05);
  b('lebensmittel', '2026-01-25', 0.1);
  b('lebensmittel', '2026-01-26', 0.2);
  b('darlAnna', '2026-04-01', 1213.33);
  b('darlAnna', '2026-05-01', 500);
  b('darlAnna', '2026-06-01', -200);
  return d;
}

export class SpeicherAttrappe {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}
