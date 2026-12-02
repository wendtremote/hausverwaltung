// MCP-Endpunkt: baut je Anfrage einen zustandslosen MCP-Server und lädt die Daten bei Bedarf aus Drive.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { erneuereGoogleToken } from './google.js';
import { ladeDaten } from './drive.js';
import { registriereWerkzeuge } from './server.js';
import { registriereSchreibWerkzeuge } from './schreibwerkzeuge.js';

export const mcpHandler = {
  async fetch(request, env, ctx) {
    let props = ctx.props;
    let cache = null;
    const holeToken = async () => {
      if (!props.accessToken || Date.now() > props.ablauf) props = { ...props, ...(await erneuereGoogleToken(env, props.refreshToken)) };
      return props.accessToken;
    };
    const holeDaten = async () => {
      if (cache) return cache;
      cache = await ladeDaten(await holeToken());
      return cache;
    };
    const server = new McpServer({ name: 'hausverwaltung', version: '0.2.0' }, {
      instructions: 'Zugriff auf die Hausverwaltungs-App (Haus 1, Haus 2, Privat). Beträge in Euro. '
        + 'Ergebnisse zählen wie in der App: Umbuchungen und Privatentnahmen zählen nicht, Darlehen an Personen stehen unter "verliehen". '
        + 'Mit "stand" beginnen, wenn Bereiche, Konten oder Personen unklar sind. '
        + 'Ändern geht nur in zwei Schritten: erst ein "…_vorschau"-Werkzeug (schreibt nichts), die Vorschau dem Nutzer zeigen, '
        + 'und erst nach seinem ausdrücklichen Ja "aenderung_bestaetigen" mit der vorschauId aufrufen. Nie ohne Zustimmung bestätigen.',
    });
    registriereWerkzeuge(server, holeDaten);
    registriereSchreibWerkzeuge(server, { holeDaten, holeToken, kv: env.OAUTH_KV, email: props.email, erlaubteEmail: env.ERLAUBTE_EMAIL });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    return transport.handleRequest(request);
  },
};

