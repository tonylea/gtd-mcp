import { dirname } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const serverEntry = process.env.MCP_SERVER_ENTRY ?? 'src/stdio.ts';
const pathHoldingOnlyNode = dirname(process.execPath);

async function connect(environment?: Record<string, string>) {
  const client = new Client({ name: 'omnifocus-mcp-test', version: '0.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [serverEntry], env: environment }));
  return client;
}

export const connectToServer = () => connect();

export const connectToServerCutOffFromOmniFocus = () => connect({ PATH: pathHoldingOnlyNode });

export async function callTool(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as { type: string; text: string }[]).map((part) => part.text).join('');
  return { isError: result.isError === true, text };
}
