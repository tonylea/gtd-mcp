import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Client } from '@modelcontextprotocol/client';
import { callTool, connectToServer } from './support/mcpClient.ts';

let client: Client;

before(async () => {
  client = await connectToServer();
});

after(async () => {
  await client.close();
});

describe('tool catalogue', () => {
  const readOnlyTools = ['omnifocus_get_task', 'omnifocus_list_projects', 'omnifocus_list_tags', 'omnifocus_list_tasks'];
  const testFixtureTools = ['omnifocus_remove_test_fixtures'];

  test('lists exactly the known tools, each with a description', async () => {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((tool) => tool.name).sort(), [...readOnlyTools, ...testFixtureTools].sort());
    for (const tool of tools) assert.ok(tool.description && tool.description.length > 0, tool.name);
  });

  test('query tools are marked read-only and the fixture cleanup is a write that is not flagged destructive', async () => {
    const { tools } = await client.listTools();
    const annotationsOf = (name: string) => tools.find((tool) => tool.name === name)?.annotations;
    for (const name of readOnlyTools) assert.equal(annotationsOf(name)?.readOnlyHint, true, name);
    for (const name of testFixtureTools) {
      assert.equal(annotationsOf(name)?.readOnlyHint, false, name);
      assert.equal(annotationsOf(name)?.destructiveHint, false, name);
    }
  });
});

describe('schema validation names the offending field and runs before OmniFocus', () => {
  const invalidCalls: [string, string, string, Record<string, unknown>][] = [
    ['limit of zero', 'omnifocus_list_tasks', 'limit', { limit: 0 }],
    ['limit above 500', 'omnifocus_list_tasks', 'limit', { limit: 501 }],
    ['non-integer limit', 'omnifocus_list_tasks', 'limit', { limit: 1.5 }],
    ['unknown availability', 'omnifocus_list_tasks', 'availability', { availability: 'someday' }],
    ['malformed dueBefore', 'omnifocus_list_tasks', 'dueBefore', { dueBefore: 'next tuesday' }],
    ['non-boolean flagged', 'omnifocus_list_tasks', 'flagged', { flagged: 'yes' }],
    ['missing task id', 'omnifocus_get_task', 'id', {}],
    ['numeric task id', 'omnifocus_get_task', 'id', { id: 7 }],
    ['unknown project status', 'omnifocus_list_projects', 'status', { status: 'archived' }],
    ['project limit of zero', 'omnifocus_list_projects', 'limit', { limit: 0 }],
  ];

  for (const [label, tool, field, args] of invalidCalls) {
    test(label, async () => {
      const { isError, text } = await callTool(client, tool, args);
      assert.equal(isError, true, text);
      assert.match(text, new RegExp(`^Input validation error: Invalid arguments for tool ${tool}: ${field}:`));
    });
  }

  test('an unknown tool is a protocol error, not a tool result', async () => {
    await assert.rejects(callTool(client, 'omnifocus_delete_everything', {}), /not found/);
  });
});
