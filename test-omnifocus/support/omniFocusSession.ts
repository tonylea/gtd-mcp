import assert from 'node:assert/strict';
import { after, before } from 'node:test';
import type { Client } from '@modelcontextprotocol/client';
import { removeTestFixtures, TEST_FIXTURE_MARKER } from '../../src/omnifocus/testFixtures.ts';
import { callTool, connectToServer } from '../../test/support/mcpClient.ts';
import type { Fixture } from './fixture.ts';
import { createFixture } from './fixture.ts';

export interface TaskSummary {
  id: string;
  name: string;
  status: string;
  flagged: boolean;
  inInbox: boolean;
  hasChildren: boolean;
  dueDate: string | null;
  deferDate: string | null;
  projectId: string | null;
  projectName: string | null;
  tagNames: string[];
}

export interface TaskDetail extends TaskSummary {
  note: string;
  completionDate: string | null;
  estimatedMinutes: number | null;
  parentTaskId: string | null;
  children: TaskSummary[];
}

export interface ProjectSummary {
  id: string;
  name: string;
  status: string;
  folderPath: string | null;
  type: string;
  dueDate: string | null;
  nextReviewDate: string | null;
  remainingTaskCount: number;
  availableTaskCount: number;
}

export interface ProjectDetail extends ProjectSummary {
  note: string;
  deferDate: string | null;
  lastReviewDate: string | null;
}

export interface TagSummary {
  id: string;
  name: string;
  status: string;
  parentName: string | null;
  availableTaskCount: number;
}

export interface FolderRow {
  id: string;
  name: string;
  path: string | null;
}

export interface OmniFocusSession {
  client: Client;
  fixture: Fixture;
  unmarkedTaskCountAtStart: number;
}

export const callOk = async <T>(client: Client, name: string, args: Record<string, unknown> = {}): Promise<T> => {
  const { isError, text } = await callTool(client, name, args);
  assert.equal(isError, false, text);
  return JSON.parse(text) as T;
};

export const countUnmarkedTasks = async (client: Client) => {
  const all = await callOk<{ total: number }>(client, 'omnifocus_list_tasks', { availability: 'any', limit: 1 });
  const marked = await callOk<{ total: number }>(client, 'omnifocus_list_tasks', { availability: 'any', search: TEST_FIXTURE_MARKER, limit: 1 });
  return all.total - marked.total;
};

export function useOmniFocusSession(): OmniFocusSession {
  const session = {} as OmniFocusSession;

  before(async () => {
    session.fixture = await createFixture();
    session.client = await connectToServer();
    session.unmarkedTaskCountAtStart = await countUnmarkedTasks(session.client);
  });

  after(async () => {
    await session.client?.close();
    await removeTestFixtures();
  });

  return session;
}
