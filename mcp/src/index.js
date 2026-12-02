// MCP-Zugang zur Hausverwaltung als Cloudflare Worker.
// /mcp       – MCP-Endpunkt (Streamable HTTP), nur mit gültiger Anmeldung erreichbar
// /authorize – Anmeldung (leitet zu Google weiter), /callback – Rückkehr von Google
// /token, /register und /.well-known/* stellt die OAuth-Bibliothek bereit.
import { OAuthProvider } from '@cloudflare/workers-oauth-provider';
import { googleHandler, erneuereGoogleToken } from './google.js';
import { mcpHandler } from './mcp.js';

const ZUGANG_TTL = 50 * 60; // kürzer als die Google-Token (60 Min.), damit beim Erneuern beide frisch werden

// Die Rückruf-Funktion zum Erneuern bekommt keine Umgebung übergeben, deshalb wird der Anbieter je Anfrage gebaut.
function anbieter(env) {
  return new OAuthProvider({
    apiRoute: '/mcp',
    apiHandler: mcpHandler,
    defaultHandler: googleHandler,
    authorizeEndpoint: '/authorize',
    tokenEndpoint: '/token',
    clientRegistrationEndpoint: '/register',
    accessTokenTTL: ZUGANG_TTL,
    async tokenExchangeCallback({ grantType, props }) {
      if (grantType !== 'refresh_token') return;
      // Beim Erneuern des Claude-Zugangs auch das Google-Token erneuern und speichern
      const neu = await erneuereGoogleToken(env, props.refreshToken);
      return { newProps: { ...props, ...neu }, accessTokenTTL: ZUGANG_TTL };
    },
  });
}

export default {
  fetch(request, env, ctx) {
    return anbieter(env).fetch(request, env, ctx);
  },
};
