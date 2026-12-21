import { readFileSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/server';
import { registerOmniFocusTools } from './omnifocus/tools.ts';

const packageManifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };

const backendRegistrations: ((server: McpServer) => void)[] = [registerOmniFocusTools];

export function buildServer() {
  const server = new McpServer({ name: 'gtd', version: packageManifest.version });
  for (const register of backendRegistrations) register(server);
  return server;
}
