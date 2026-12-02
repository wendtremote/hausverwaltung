// Anmeldung mit Google: Claude meldet sich beim Worker an, der Worker schickt zur Google-Anmeldung weiter
// und merkt sich das Google-Token (verschlüsselt in den Zugangsdaten der OAuth-Bibliothek).
//
// Einstellungen im Cloudflare-Dashboard (Variablen und Geheimnisse):
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET  – zweite OAuth-Client-ID im Google-Projekt der App
//   ERLAUBTE_EMAIL                          – nur dieses Google-Konto darf sich anmelden
// Es stehen keine Schlüssel oder E-Mail-Adressen im Code.

const SCOPES = 'openid email https://www.googleapis.com/auth/drive.file';
const STATE_TTL = 600; // Sekunden

function seite(titel, text, status = 200) {
  const html = `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${titel}</title><body style="font-family:system-ui;max-width:32rem;margin:3rem auto;padding:0 1rem;line-height:1.5">
<h1 style="font-size:1.3rem">${titel}</h1><p>${text}</p></body></html>`;
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

/** Steht dieses Google-Konto in ERLAUBTE_EMAIL? (Anmeldung und jedes Schreiben) */
export function emailErlaubt(erlaubteEmail, email) {
  const liste = String(erlaubteEmail || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
  return !!email && liste.includes(String(email).toLowerCase());
}

function konfigFehlt(env) {
  return !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.ERLAUBTE_EMAIL;
}

/** Google-Token mit dem Refresh-Token erneuern */
export async function erneuereGoogleToken(env, refreshToken) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: refreshToken, grant_type: 'refresh_token' }),
  });
  if (!r.ok) throw new Error(`Google-Anmeldung abgelaufen (${r.status}). Bitte den Connector in Claude neu verbinden.`);
  const t = await r.json();
  return { accessToken: t.access_token, ablauf: Date.now() + (t.expires_in - 60) * 1000, refreshToken: t.refresh_token || refreshToken };
}

/** Behandelt alle Anfragen außerhalb von /mcp: Startseite, /authorize, /callback */
export const googleHandler = {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/') {
      return seite('Hausverwaltung MCP', 'Dieser Dienst verbindet Claude mit den Daten der Hausverwaltungs-App. Lesen jederzeit; Änderungen nur nach Vorschau und Bestätigung, mit Sicherung vorher. In Claude als Connector mit der Adresse <code>' + url.origin + '/mcp</code> hinzufügen.');
    }

    if (url.pathname === '/authorize') {
      if (konfigFehlt(env)) return seite('Noch nicht eingerichtet', 'GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET und ERLAUBTE_EMAIL fehlen in den Cloudflare-Einstellungen.', 500);
      const oauthReq = await env.OAUTH_PROVIDER.parseAuthRequest(request);
      if (!oauthReq.clientId) return seite('Ungültige Anfrage', 'Es fehlt die Client-Kennung.', 400);
      const state = crypto.randomUUID();
      await env.OAUTH_KV.put(`state:${state}`, JSON.stringify(oauthReq), { expirationTtl: STATE_TTL });
      const ziel = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      ziel.search = new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        redirect_uri: `${url.origin}/callback`,
        response_type: 'code',
        scope: SCOPES,
        access_type: 'offline',
        prompt: 'select_account consent', // immer Kontoauswahl zeigen (Browser oft mit anderem Google-Konto angemeldet)
        include_granted_scopes: 'true',
        state,
      }).toString();
      return Response.redirect(ziel.toString(), 302);
    }

    if (url.pathname === '/callback') {
      const state = url.searchParams.get('state');
      const code = url.searchParams.get('code');
      if (url.searchParams.get('error')) return seite('Anmeldung abgebrochen', 'Google hat die Anmeldung nicht bestätigt.', 400);
      const gespeichert = state && await env.OAUTH_KV.get(`state:${state}`);
      if (!gespeichert || !code) return seite('Anmeldung abgelaufen', 'Bitte die Verbindung in Claude noch einmal starten.', 400);
      await env.OAUTH_KV.delete(`state:${state}`);
      const oauthReq = JSON.parse(gespeichert);

      const r = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, code, redirect_uri: `${url.origin}/callback`, grant_type: 'authorization_code' }),
      });
      if (!r.ok) return seite('Anmeldung fehlgeschlagen', `Google hat den Code nicht angenommen (${r.status}).`, 502);
      const t = await r.json();

      const info = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${t.access_token}` } }).then(x => x.json());
      if (!info.email_verified || !emailErlaubt(env.ERLAUBTE_EMAIL, info.email)) {
        return seite('Kein Zugriff', 'Dieses Google-Konto ist für die Hausverwaltung nicht freigegeben. Bitte mit dem Konto anmelden, mit dem auch die App verbunden ist.', 403);
      }
      if (!t.refresh_token) return seite('Anmeldung unvollständig', 'Google hat kein Dauer-Token geliefert. Bitte unter myaccount.google.com → Sicherheit → Drittanbieter-Zugriff den Zugriff für „Hausverwaltung MCP“ entfernen und neu verbinden.', 400);

      const { redirectTo } = await env.OAUTH_PROVIDER.completeAuthorization({
        request: oauthReq,
        userId: info.email,
        metadata: { label: info.email },
        scope: oauthReq.scope,
        props: { email: info.email, accessToken: t.access_token, refreshToken: t.refresh_token, ablauf: Date.now() + (t.expires_in - 60) * 1000 },
      });
      return Response.redirect(redirectTo, 302);
    }

    return new Response('Nicht gefunden', { status: 404 });
  },
};
