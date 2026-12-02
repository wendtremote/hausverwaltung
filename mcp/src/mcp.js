// MCP-Endpunkt: baut je Anfrage einen zustandslosen MCP-Server und lädt die Daten bei Bedarf aus Drive.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { erneuereGoogleToken } from './google.js';
import { ladeDaten } from './drive.js';
import { registriereWerkzeuge } from './server.js';

export const mcpHandler = {
  async fetch(request, env, ctx) {
    let props = ctx.props;
    let cache = null;
    const holeDaten = async () => {
      if (cache) return cache;
      if (!props.accessToken || Date.now() > props.ablauf) props = { ...props, ...(await erneuereGoogleToken(env, props.refreshToken)) };
      cache = await ladeDaten(props.accessToken);
      return cache;
    };
    const server = new McpServer({ name: 'hausverwaltung', version: '0.1.0' }, {
      instructions: 'Zugriff auf die Hausverwaltungs-App (Haus 1, Haus 2, Privat). Nur lesen. Beträge in Euro. '
        + 'Ergebnisse zählen wie in der App: Umbuchungen und Privatentnahmen zählen nicht, Darlehen an Personen stehen unter "verliehen". '
        + 'Mit "stand" beginnen, wenn Bereiche, Konten oder Personen unklar sind.',
    });
    registriereWerkzeuge(server, holeDaten);
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    return transport.handleRequest(request);
  },
};

