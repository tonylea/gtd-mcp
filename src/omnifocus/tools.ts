import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { runGtdQuery } from './runInOmniFocus.ts';
import { removeTestFixtures, TEST_FIXTURE_MARKER } from './testFixtures.ts';

const limitField = z
  .number()
  .int()
  .min(1)
  .max(500)
  .default(50)
  .describe('Maximum number of rows to return (1-500). The response "total" still reports how many matched before this cut-off.');

const listTasksInput = z.object({
  availability: z
    .enum(['available', 'remaining', 'completed', 'dropped', 'any'])
    .default('available')
    .describe(
      'Which tasks count. "available" (default) is the next-actions view: tasks you can act on right now (not blocked, not deferred, not done). "remaining" is everything not completed or dropped, including blocked and deferred. "completed", "dropped" or "any" for history and audits.',
    ),
  inbox: z.boolean().optional().describe('true: only unprocessed inbox items awaiting clarification. false: only tasks already filed in a project.'),
  flagged: z.boolean().optional().describe('true: only flagged tasks, the user\'s hot list of priorities.'),
  projectId: z.string().optional().describe('Only tasks inside this project (id from omnifocus_list_projects). Fails if the project does not exist.'),
  tagId: z.string().optional().describe('Only tasks carrying this tag or context (id from omnifocus_list_tags), e.g. an @computer or @errands context. Fails if the tag does not exist.'),
  dueBefore: z.iso.datetime({ offset: true }).optional().describe('Only tasks with a due date strictly before this ISO 8601 timestamp, e.g. 2026-12-31T00:00:00Z. Use for overdue and this-week views.'),
  search: z.string().optional().describe('Case-insensitive text to find in a task name or note.'),
  limit: limitField,
});

const getTaskInput = z.object({
  id: z.string().describe('Task id as returned by omnifocus_list_tasks. Returns the full task including its note and subtasks.'),
});

const listProjectsInput = z.object({
  status: z
    .enum(['active', 'onHold', 'done', 'dropped', 'any'])
    .default('active')
    .describe('Project lifecycle status. "active" (default) is live work, "onHold" is someday/maybe or paused, "done" and "dropped" are finished.'),
  reviewDue: z.boolean().optional().describe('true: only projects whose next review date is now or past, the worklist for the GTD weekly review.'),
  stalled: z
    .boolean()
    .optional()
    .describe('true: only active projects with no available next action, which need a next step defined. false: only projects that are not stalled.'),
  limit: limitField,
});

const emptyInput = z.object({});

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: true };

const toToolResult = async (query: () => Promise<unknown>): Promise<ToolResult> => {
  try {
    return { content: [{ type: 'text', text: JSON.stringify(await query()) }] };
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : String(caught);
    return { content: [{ type: 'text', text: message }], isError: true };
  }
};

export function registerOmniFocusTools(server: McpServer) {
  const readOnly = { readOnlyHint: true };

  server.registerTool(
    'omnifocus_list_tasks',
    {
      title: 'List OmniFocus tasks',
      description: 'List tasks from OmniFocus with GTD filters: next actions, inbox, flagged, by project or context tag, due dates and text search.',
      inputSchema: listTasksInput,
      annotations: readOnly,
    },
    (args) => toToolResult(() => runGtdQuery('listTasks', args)),
  );

  server.registerTool(
    'omnifocus_get_task',
    {
      title: 'Get an OmniFocus task',
      description: 'Fetch one task with its note, completion date, estimate, parent and subtasks.',
      inputSchema: getTaskInput,
      annotations: readOnly,
    },
    (args) => toToolResult(() => runGtdQuery('getTask', args)),
  );

  server.registerTool(
    'omnifocus_list_projects',
    {
      title: 'List OmniFocus projects',
      description: 'List projects with their folder, review date and task counts. Supports the GTD weekly review (reviewDue) and stalled-project detection.',
      inputSchema: listProjectsInput,
      annotations: readOnly,
    },
    (args) => toToolResult(() => runGtdQuery('listProjects', args)),
  );

  server.registerTool(
    'omnifocus_list_tags',
    {
      title: 'List OmniFocus tags',
      description: 'List every tag (GTD contexts such as @computer or @errands) with how many available tasks each holds.',
      inputSchema: emptyInput,
      annotations: readOnly,
    },
    () => toToolResult(() => runGtdQuery('listTags')),
  );

  server.registerTool(
    'omnifocus_remove_test_fixtures',
    {
      title: 'Remove leftover OmniFocus test fixtures',
      description: `Delete what an interrupted run of this server's own test suite left behind: folders, projects, tasks and tags whose names start with "${TEST_FIXTURE_MARKER}". It deletes nothing else and reports how many of each it removed.`,
      inputSchema: emptyInput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    () => toToolResult(removeTestFixtures),
  );
}
