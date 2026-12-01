// Leichter PIN-Schutz (keine Hochsicherheit): gespeichert wird nur ein SHA-256-Hash.
export async function pinHash(pin) {
  const daten = new TextEncoder().encode('hausverwaltung:' + String(pin));
  const h = await crypto.subtle.digest('SHA-256', daten);
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}
export async function pinGueltig(pin, hash) {
  if (!hash) return true;
  return (await pinHash(pin)) === hash;
}
export const pinFormat = pin => /^\d{4}$/.test(String(pin));
