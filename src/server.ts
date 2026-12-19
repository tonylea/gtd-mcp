import { McpServer } from '@modelcontextprotocol/server';
import { registerOmniFocusTools } from './omnifocus/tools.ts';

const backendRegistrations: ((server: McpServer) => void)[] = [registerOmniFocusTools];

export function buildServer() {
  const server = new McpServer({ name: 'gtd', version: '0.1.0' });
  for (const register of backendRegistrations) register(server);
  return server;
}
