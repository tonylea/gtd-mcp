import assert from 'node:assert/strict';
import { access, constants, readFile } from 'node:fs/promises';
import { after, before, describe, test } from 'node:test';
import type { Client } from '@modelcontextprotocol/client';
import { TEST_FIXTURE_MARKER } from '../src/omnifocus/testFixtures.ts';
import { callTool, connectToServerCutOffFromOmniFocus } from './support/mcpClient.ts';

const MARKED_NAME = `${TEST_FIXTURE_MARKER}-contract`;

let client: Client;

before(async () => {
  client = await connectToServerCutOffFromOmniFocus();
});

after(async () => {
  await client.close();
});

describe('server identity', () => {
  test('the server names itself gtd at the package version, and the package installs a gtd command', async () => {
    assert.equal(client.getServerVersion()?.name, 'gtd');
    const manifest = JSON.parse(await readFile('package.json', 'utf8')) as { name: string; version: string; bin: Record<string, string> };
    assert.equal(manifest.name, 'gtd');
    assert.equal(client.getServerVersion()?.version, manifest.version, 'a release bumps package.json only, so the server reads its version from there');
    assert.deepEqual(Object.keys(manifest.bin), ['gtd']);
  });
});

describe('the built server', () => {
  test('its entry file is executable, so the installed command still starts after a rebuild', async (t) => {
    const builtEntry = process.env.MCP_SERVER_ENTRY;
    if (builtEntry === undefined) return t.skip('only the built server is installed as a command');
    await access(builtEntry, constants.X_OK);
  });
});

describe('tool catalogue', () => {
  const readOnlyTools = [
    'omnifocus_get_folder',
    'omnifocus_get_tag',
    'omnifocus_get_project',
    'omnifocus_get_task',
    'omnifocus_list_folders',
    'omnifocus_list_projects',
    'omnifocus_list_tags',
    'omnifocus_list_tasks',
  ];
  const idempotentWriteTools = [
    'omnifocus_complete_task',
    'omnifocus_drop_task',
    'omnifocus_move_task',
    'omnifocus_reopen_task',
    'omnifocus_update_folder',
    'omnifocus_update_project',
    'omnifocus_update_tag',
    'omnifocus_update_task',
  ];
  const creatingWriteTools = ['omnifocus_create_folder', 'omnifocus_create_project', 'omnifocus_create_tag', 'omnifocus_create_task'];
  const testFixtureTools = ['omnifocus_remove_test_fixtures'];

  test('lists exactly the known tools, each with a description', async () => {
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map((tool) => tool.name).sort(),
      [...readOnlyTools, ...idempotentWriteTools, ...creatingWriteTools, ...testFixtureTools].sort(),
    );
    for (const tool of tools) assert.ok(tool.description && tool.description.length > 0, tool.name);
  });

  test('the README documents every tool the server exposes', async () => {
    const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
    const { tools } = await client.listTools();
    const undocumented = tools.map((tool) => tool.name).filter((name) => !readme.includes(`\`${name}\``));
    assert.deepEqual(undocumented, []);
  });

  test('query tools are marked read-only and every write tool is non-destructive, idempotent unless it creates', async () => {
    const { tools } = await client.listTools();
    const annotationsOf = (name: string) => tools.find((tool) => tool.name === name)?.annotations;
    for (const name of readOnlyTools) assert.equal(annotationsOf(name)?.readOnlyHint, true, name);
    const writeTools = [...idempotentWriteTools, ...creatingWriteTools, ...testFixtureTools];
    for (const name of writeTools) {
      assert.equal(annotationsOf(name)?.readOnlyHint, false, name);
      assert.equal(annotationsOf(name)?.destructiveHint, false, name);
    }
    for (const name of [...idempotentWriteTools, ...testFixtureTools]) assert.equal(annotationsOf(name)?.idempotentHint, true, name);
    for (const name of creatingWriteTools) assert.equal(annotationsOf(name)?.idempotentHint, false, name);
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
    ['missing project id', 'omnifocus_get_project', 'id', {}],
    ['numeric project id', 'omnifocus_get_project', 'id', { id: 7 }],
    ['create task without a name', 'omnifocus_create_task', 'name', {}],
    ['create task with an empty name', 'omnifocus_create_task', 'name', { name: '' }],
    ['create task with both destinations', 'omnifocus_create_task', 'parentTaskId', { name: MARKED_NAME, projectId: 'p', parentTaskId: 't' }],
    ['create task with a malformed due date', 'omnifocus_create_task', 'dueDate', { name: MARKED_NAME, dueDate: 'tomorrow' }],
    ['create task with a due date lacking an offset', 'omnifocus_create_task', 'deferDate', { name: MARKED_NAME, deferDate: '2026-12-31T10:00:00' }],
    ['create task with a zero estimate', 'omnifocus_create_task', 'estimatedMinutes', { name: MARKED_NAME, estimatedMinutes: 0 }],
    ['create task with a fractional estimate', 'omnifocus_create_task', 'estimatedMinutes', { name: MARKED_NAME, estimatedMinutes: 1.5 }],
    ['create task with non-array tagIds', 'omnifocus_create_task', 'tagIds', { name: MARKED_NAME, tagIds: 'tag' }],
    ['create task with a null due date', 'omnifocus_create_task', 'dueDate', { name: MARKED_NAME, dueDate: null }],
    ['update task with no changes', 'omnifocus_update_task', 'id', { id: 't' }],
    ['update task without an id', 'omnifocus_update_task', 'id', { name: MARKED_NAME }],
    ['update task with an empty name', 'omnifocus_update_task', 'name', { id: 't', name: '' }],
    ['update task with a malformed due date', 'omnifocus_update_task', 'dueDate', { id: 't', dueDate: 'soon' }],
    ['update task with a negative estimate', 'omnifocus_update_task', 'estimatedMinutes', { id: 't', estimatedMinutes: -5 }],
    ['update task with empty addTagIds', 'omnifocus_update_task', 'addTagIds', { id: 't', addTagIds: [] }],
    ['update task adding and removing one tag', 'omnifocus_update_task', 'removeTagIds', { id: 't', addTagIds: ['g'], removeTagIds: ['g'] }],
    ['complete task without an id', 'omnifocus_complete_task', 'id', {}],
    ['drop task with a numeric id', 'omnifocus_drop_task', 'id', { id: 3 }],
    ['move task without a destination', 'omnifocus_move_task', 'projectId', { id: 't' }],
    ['move task with two destinations', 'omnifocus_move_task', 'projectId', { id: 't', projectId: 'p', parentTaskId: 'q' }],
    ['move task to the inbox and a project', 'omnifocus_move_task', 'projectId', { id: 't', projectId: 'p', inbox: true }],
    ['move task with inbox false', 'omnifocus_move_task', 'inbox', { id: 't', inbox: false }],
    ['create project without a name', 'omnifocus_create_project', 'name', {}],
    ['create project with an empty name', 'omnifocus_create_project', 'name', { name: '' }],
    ['create project with an unknown type', 'omnifocus_create_project', 'type', { name: MARKED_NAME, type: 'serial' }],
    ['create project with a non-string folder id', 'omnifocus_create_project', 'folderId', { name: MARKED_NAME, folderId: 4 }],
    ['update project with no changes', 'omnifocus_update_project', 'id', { id: 'p' }],
    ['update project with an unknown status', 'omnifocus_update_project', 'status', { id: 'p', status: 'archived' }],
    ['update project with markReviewed false', 'omnifocus_update_project', 'markReviewed', { id: 'p', markReviewed: false }],
    ['update project with an unknown type', 'omnifocus_update_project', 'type', { id: 'p', type: 'both' }],
    ['update project with a numeric folder id', 'omnifocus_update_project', 'folderId', { id: 'p', folderId: 3 }],
    ['update project with a malformed defer date', 'omnifocus_update_project', 'deferDate', { id: 'p', deferDate: 'later' }],
    ['missing folder id', 'omnifocus_get_folder', 'id', {}],
    ['missing tag id', 'omnifocus_get_tag', 'id', {}],
    ['reopen task without an id', 'omnifocus_reopen_task', 'id', {}],
    ['create folder without a name', 'omnifocus_create_folder', 'name', {}],
    ['create folder with an empty name', 'omnifocus_create_folder', 'name', { name: '' }],
    ['create folder with a numeric parent', 'omnifocus_create_folder', 'parentFolderId', { name: MARKED_NAME, parentFolderId: 1 }],
    ['update folder with no changes', 'omnifocus_update_folder', 'id', { id: 'f' }],
    ['update folder with an empty name', 'omnifocus_update_folder', 'name', { id: 'f', name: '' }],
    ['update folder with a numeric parent', 'omnifocus_update_folder', 'parentFolderId', { id: 'f', parentFolderId: 5 }],
    ['create tag without a name', 'omnifocus_create_tag', 'name', {}],
    ['create tag with an empty name', 'omnifocus_create_tag', 'name', { name: '' }],
    ['create tag with a null parent', 'omnifocus_create_tag', 'parentTagId', { name: MARKED_NAME, parentTagId: null }],
    ['update tag with no changes', 'omnifocus_update_tag', 'id', { id: 'g' }],
    ['update tag with an unknown status', 'omnifocus_update_tag', 'status', { id: 'g', status: 'deleted' }],
    ['update tag with a numeric parent', 'omnifocus_update_tag', 'parentTagId', { id: 'g', parentTagId: 5 }],
  ];

  for (const [label, tool, field, args] of invalidCalls) {
    test(label, async () => {
      const { isError, text } = await callTool(client, tool, args);
      assert.equal(isError, true, text);
      assert.match(text, new RegExp(`^Input validation error: Invalid arguments for tool ${tool}: ${field}:`));
    });
  }

  const unknownFieldCalls: [string, string, Record<string, unknown>][] = [
    ['omnifocus_list_tasks', 'colour', { colour: 'red' }],
    ['omnifocus_create_task', 'project', { name: MARKED_NAME, project: 'p' }],
    ['omnifocus_update_task', 'tagIds', { id: 't', tagIds: ['g'] }],
    ['omnifocus_create_project', 'sequential', { name: MARKED_NAME, sequential: true }],
    ['omnifocus_update_project', 'singleActions', { id: 'p', singleActions: true }],
    ['omnifocus_create_folder', 'folderId', { name: MARKED_NAME, folderId: 'f' }],
    ['omnifocus_update_tag', 'parent', { id: 'g', parent: 'h' }],
    ['omnifocus_list_tags', 'limit', { limit: 5 }],
  ];

  for (const [tool, field, args] of unknownFieldCalls) {
    test(`${tool} rejects the unknown field ${field} instead of ignoring it`, async () => {
      const { isError, text } = await callTool(client, tool, args);
      assert.equal(isError, true, text);
      assert.match(text, new RegExp(`^Input validation error: Invalid arguments for tool ${tool}: .*${field}`));
    });
  }

  test('an unknown tool is a protocol error, not a tool result', async () => {
    await assert.rejects(callTool(client, 'omnifocus_delete_everything', {}), /not found/);
  });
});

describe('this suite cannot touch OmniFocus', () => {
  test('a call that passes validation fails to find osascript', async () => {
    const { isError, text } = await callTool(client, 'omnifocus_list_tags');
    assert.equal(isError, true, text);
    assert.match(text, /osascript/);
  });
});
