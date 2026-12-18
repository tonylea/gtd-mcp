import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const serverEntry = process.env.MCP_SERVER_ENTRY ?? 'src/stdio.ts';

export async function connectToServer() {
  const client = new Client({ name: 'omnifocus-mcp-test', version: '0.0.0' });
  await client.connect(new StdioClientTransport({ command: 'node', args: [serverEntry] }));
  return client;
}

export async function callTool(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as { type: string; text: string }[]).map((part) => part.text).join('');
  return { isError: result.isError === true, text };
}
