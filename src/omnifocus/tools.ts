import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { runGtdCommandThenRead, runGtdQuery } from './runInOmniFocus.ts';
import { removeTestFixtures, TEST_FIXTURE_MARKER } from './testFixtures.ts';

const limitField = z
  .number()
  .int()
  .min(1)
  .max(500)
  .default(50)
  .describe('Maximum number of rows to return (1-500). The response "total" still reports how many matched before this cut-off.');

const listTasksInput = z.strictObject({
  availability: z
    .enum(['available', 'remaining', 'completed', 'dropped', 'any'])
    .default('available')
    .describe(
      'Which tasks count. "available" (default) is the next-actions view: tasks you can act on right now (not blocked, not deferred, not done). "remaining" is everything not completed or dropped, including blocked and deferred. "completed", "dropped" or "any" for history and audits.',
    ),
  inbox: z.boolean().optional().describe('true: only unprocessed inbox items awaiting clarification. false: only tasks already filed in a project.'),
  flagged: z.boolean().optional().describe("true: only flagged tasks, the user's hot list of priorities."),
  projectId: z.string().optional().describe('Only tasks inside this project (id from omnifocus_list_projects). Fails if the project does not exist.'),
  tagId: z
    .string()
    .optional()
    .describe('Only tasks carrying this tag or context (id from omnifocus_list_tags), e.g. an @computer or @errands context. Fails if the tag does not exist.'),
  dueBefore: z.iso
    .datetime({ offset: true })
    .optional()
    .describe('Only tasks with a due date strictly before this ISO 8601 timestamp, e.g. 2026-12-31T00:00:00Z. Use for overdue and this-week views.'),
  search: z.string().optional().describe('Case-insensitive text to find in a task name or note.'),
  limit: limitField,
});

const getTaskInput = z.strictObject({
  id: z.string().describe('Task id as returned by omnifocus_list_tasks. Returns the full task including its note and subtasks.'),
});

const listProjectsInput = z.strictObject({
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

const getProjectInput = z.strictObject({
  id: z.string().describe('Project id as returned by omnifocus_list_projects. Returns the project summary plus its note, defer date and last review date.'),
});

const getFolderInput = z.strictObject({ id: z.string().describe('Folder id as returned by omnifocus_list_folders.') });
const getTagInput = z.strictObject({ id: z.string().describe('Tag id as returned by omnifocus_list_tags.') });

const emptyInput = z.strictObject({});

const isoDate = z.iso.datetime({ offset: true });

const taskNameField = z
  .string()
  .min(1)
  .describe('The task title. Write it as a concrete next action starting with a verb, e.g. "Call the plumber about the leak".');
const taskNoteField = z.string().describe('Free-text notes and reference material for the task. An empty string clears the note.');
const flaggedField = z.boolean().describe("true: flag the task as a priority on the user's hot list. false: unflag it.");
const estimateField = z.number().int().positive().describe('Time the task should take, in whole minutes.');
const dueDateField = isoDate.describe(
  'Hard deadline as an ISO 8601 timestamp with offset, e.g. 2026-12-31T17:00:00+00:00. Only for things that truly must happen by then.',
);
const deferDateField = isoDate.describe(
  'Date before which the task is not actionable (tickler), as an ISO 8601 timestamp with offset. The task stays blocked until then.',
);
const tagIdsDescription = 'Tag or context ids from omnifocus_list_tags';
const taskIdDescription = 'Task id as returned by omnifocus_list_tasks or by an earlier write tool.';
const projectIdDescription = 'Project id from omnifocus_list_projects.';

const hasChangeBesidesId = (args: { id: string }) => Object.values(args).filter((value) => value !== undefined).length > 1;
const NO_CHANGE_ISSUE = { error: 'Supply at least one field to change', path: ['id'] };

const createTaskInput = z
  .strictObject({
    name: taskNameField,
    note: taskNoteField.optional(),
    flagged: flaggedField.optional(),
    dueDate: dueDateField.optional(),
    deferDate: deferDateField.optional(),
    estimatedMinutes: estimateField.optional(),
    tagIds: z.array(z.string()).optional().describe(`${tagIdsDescription}, to apply to the new task. Fails if any does not exist.`),
    projectId: z
      .string()
      .optional()
      .describe(
        `${projectIdDescription} The task is filed as an action in this project. Give at most one of projectId and parentTaskId; give neither to capture the task in the inbox for later clarifying.`,
      ),
    parentTaskId: z
      .string()
      .optional()
      .describe(
        `${taskIdDescription} The new task becomes a subtask of this one. Give at most one of projectId and parentTaskId; give neither to capture the task in the inbox for later clarifying.`,
      ),
  })
  .refine((args) => args.projectId === undefined || args.parentTaskId === undefined, {
    error: 'Give either projectId or parentTaskId, not both',
    path: ['parentTaskId'],
  });

const updateTaskInput = z
  .strictObject({
    id: z.string().describe(taskIdDescription),
    name: taskNameField.optional(),
    note: taskNoteField.optional(),
    flagged: flaggedField.optional(),
    dueDate: dueDateField
      .nullable()
      .optional()
      .describe('New deadline as an ISO 8601 timestamp with offset, or null to remove the deadline. Omit to leave it unchanged.'),
    deferDate: deferDateField
      .nullable()
      .optional()
      .describe('New defer date as an ISO 8601 timestamp with offset, or null to make the task actionable now. Omit to leave it unchanged.'),
    estimatedMinutes: estimateField
      .nullable()
      .optional()
      .describe('New estimate in whole minutes, or null to remove the estimate. Omit to leave it unchanged.'),
    addTagIds: z.array(z.string()).min(1).optional().describe(`${tagIdsDescription}, to add. Tags the task already has are kept either way.`),
    removeTagIds: z.array(z.string()).min(1).optional().describe(`${tagIdsDescription}, to remove from the task.`),
  })
  .describe('Fields that are omitted are left untouched. At least one field besides id is required.')
  .refine(hasChangeBesidesId, NO_CHANGE_ISSUE)
  .refine((args) => !(args.addTagIds ?? []).some((id) => (args.removeTagIds ?? []).includes(id)), {
    error: 'The same tag cannot be both added and removed',
    path: ['removeTagIds'],
  });

const createFolderInput = z.strictObject({
  name: z.string().min(1).describe('The folder title, an area of responsibility or grouping of projects, e.g. "Home" or "Work".'),
  parentFolderId: z.string().optional().describe('Folder id from omnifocus_list_folders to nest the new folder inside. Omit to create it at the top level.'),
});

const updateFolderInput = z
  .strictObject({
    id: z.string().describe('Folder id from omnifocus_list_folders.'),
    name: z.string().min(1).optional().describe('New folder title.'),
    parentFolderId: z
      .string()
      .nullable()
      .optional()
      .describe(
        'Folder id to move this folder into, or null to move it to the top level. Fails if that is the folder itself or one of its own subfolders. Omit to leave it where it is.',
      ),
  })
  .describe('Fields that are omitted are left untouched. At least one field besides id is required.')
  .refine(hasChangeBesidesId, NO_CHANGE_ISSUE);

const createTagInput = z.strictObject({
  name: z.string().min(1).describe('The tag title, a GTD context such as "@computer" or "@errands".'),
  parentTagId: z.string().optional().describe('Tag id from omnifocus_list_tags to nest the new tag under. Omit to create it at the top level.'),
});

const updateTagInput = z
  .strictObject({
    id: z.string().describe('Tag id from omnifocus_list_tags.'),
    name: z.string().min(1).optional().describe('New tag title.'),
    parentTagId: z
      .string()
      .nullable()
      .optional()
      .describe(
        'Tag id to nest this tag under, or null to move it to the top level. Fails if that is the tag itself or one of its own child tags. Omit to leave it where it is.',
      ),
    status: z
      .enum(['active', 'onHold', 'dropped'])
      .optional()
      .describe('"active" is a context in use, "onHold" hides it temporarily, "dropped" retires it. A tag is removed by dropping it; nothing is deleted.'),
  })
  .describe('Fields that are omitted are left untouched. At least one field besides id is required.')
  .refine(hasChangeBesidesId, NO_CHANGE_ISSUE);

const taskIdInput = z.strictObject({ id: z.string().describe(taskIdDescription) });

const moveTaskInput = z
  .strictObject({
    id: z.string().describe(taskIdDescription),
    projectId: z.string().optional().describe(`${projectIdDescription} File the task as an action in this project.`),
    parentTaskId: z
      .string()
      .optional()
      .describe(`${taskIdDescription} Make the task a subtask of this one. Fails if that task is the moved task or one of its own subtasks.`),
    inbox: z.literal(true).optional().describe('true: send the task back to the inbox, to be clarified again.'),
  })
  .describe('Give exactly one destination: projectId, parentTaskId or inbox.')
  .refine((args) => [args.projectId, args.parentTaskId, args.inbox].filter((destination) => destination !== undefined).length === 1, {
    error: 'Give exactly one destination: projectId, parentTaskId or inbox',
    path: ['projectId'],
  });

const projectNameField = z.string().min(1).describe('The project title: the desired outcome, e.g. "Kitchen renovated".');
const projectNoteField = z.string().describe('Free-text notes: purpose, vision and reference material for the project. An empty string clears the note.');
const projectTypeField = z
  .enum(['parallel', 'sequential', 'singleActions'])
  .describe(
    'How the project\'s tasks are ordered. "parallel": tasks can be done in any order, so every remaining task is available. "sequential": tasks are done in order, so only the first remaining one is available. "singleActions": a single-actions list, a bag of unrelated tasks with no outcome to finish, such as "Errands".',
  );
const folderIdDescription = 'Folder id from omnifocus_list_folders, typically an area of responsibility.';

const createProjectInput = z.strictObject({
  name: projectNameField,
  note: projectNoteField.optional(),
  folderId: z.string().optional().describe(`${folderIdDescription} Omit to create the project at the top level. Fails if the folder does not exist.`),
  type: projectTypeField.optional().describe(`${projectTypeField.description} Defaults to parallel.`),
  dueDate: dueDateField.optional(),
  deferDate: deferDateField.optional(),
});

const updateProjectInput = z
  .strictObject({
    id: z.string().describe(projectIdDescription),
    name: projectNameField.optional(),
    note: projectNoteField.optional(),
    status: z
      .enum(['active', 'onHold', 'done', 'dropped'])
      .optional()
      .describe('"active" is live work, "onHold" is someday/maybe or paused, "done" is finished, "dropped" is abandoned.'),
    type: projectTypeField.optional(),
    folderId: z
      .string()
      .nullable()
      .optional()
      .describe(
        `${folderIdDescription} Moves the project into that folder, or null to move it to the top level. Omit to leave it where it is. Fails if the folder does not exist.`,
      ),
    dueDate: dueDateField
      .nullable()
      .optional()
      .describe('New deadline as an ISO 8601 timestamp with offset, or null to remove it. Omit to leave it unchanged.'),
    deferDate: deferDateField
      .nullable()
      .optional()
      .describe('New defer date as an ISO 8601 timestamp with offset, or null to remove it. Omit to leave it unchanged.'),
    markReviewed: z
      .literal(true)
      .optional()
      .describe(
        "true: record that the project was reviewed now (the GTD weekly review) and move its next review date forward by the project's own review interval.",
      ),
  })
  .describe('Fields that are omitted are left untouched. At least one field besides id is required.')
  .refine(hasChangeBesidesId, NO_CHANGE_ISSUE);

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
  const write = (idempotentHint: boolean) => ({ readOnlyHint: false, destructiveHint: false, idempotentHint });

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
    'omnifocus_get_project',
    {
      title: 'Get an OmniFocus project',
      description: 'Fetch one project with its folder, status, review dates, task counts and note.',
      inputSchema: getProjectInput,
      annotations: readOnly,
    },
    (args) => toToolResult(() => runGtdQuery('getProject', args)),
  );

  server.registerTool(
    'omnifocus_list_folders',
    {
      title: 'List OmniFocus folders',
      description:
        'List every folder (areas of responsibility that group projects) with its id and full path from the top, to choose a home for a new project.',
      inputSchema: emptyInput,
      annotations: readOnly,
    },
    () => toToolResult(() => runGtdQuery('listFolders')),
  );

  server.registerTool(
    'omnifocus_get_folder',
    {
      title: 'Get an OmniFocus folder',
      description: 'Fetch one folder with its full path from the top.',
      inputSchema: getFolderInput,
      annotations: readOnly,
    },
    (args) => toToolResult(() => runGtdQuery('getFolder', args)),
  );

  server.registerTool(
    'omnifocus_get_tag',
    {
      title: 'Get an OmniFocus tag',
      description: 'Fetch one tag as a row of omnifocus_list_tags: status, parent and available task count.',
      inputSchema: getTagInput,
      annotations: readOnly,
    },
    (args) => toToolResult(() => runGtdQuery('getTag', args)),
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
    'omnifocus_create_task',
    {
      title: 'Create an OmniFocus task',
      description:
        'Capture a new task. With no projectId or parentTaskId it lands in the inbox (GTD capture, to be clarified later). Returns the task as OmniFocus now reports it.',
      inputSchema: createTaskInput,
      annotations: write(false),
    },
    (args) => toToolResult(() => runGtdCommandThenRead('createTask', 'getTask', args)),
  );

  server.registerTool(
    'omnifocus_update_task',
    {
      title: 'Update an OmniFocus task',
      description:
        "Change a task's name, note, flag, dates, estimate or tags. Only the fields you supply change. Returns the task as OmniFocus now reports it.",
      inputSchema: updateTaskInput,
      annotations: write(true),
    },
    (args) => toToolResult(() => runGtdCommandThenRead('updateTask', 'getTask', args)),
  );

  server.registerTool(
    'omnifocus_complete_task',
    {
      title: 'Complete an OmniFocus task',
      description: 'Mark a task done. Returns the task as OmniFocus now reports it.',
      inputSchema: taskIdInput,
      annotations: write(true),
    },
    (args) => toToolResult(() => runGtdCommandThenRead('completeTask', 'getTask', args)),
  );

  server.registerTool(
    'omnifocus_drop_task',
    {
      title: 'Drop an OmniFocus task',
      description:
        'Drop a task that will not be done (removes it from the active lists but keeps it in history). This is the way to get rid of a task; nothing is deleted. Returns the task as OmniFocus now reports it.',
      inputSchema: taskIdInput,
      annotations: write(true),
    },
    (args) => toToolResult(() => runGtdCommandThenRead('dropTask', 'getTask', args)),
  );

  server.registerTool(
    'omnifocus_reopen_task',
    {
      title: 'Reopen an OmniFocus task',
      description:
        'Return a completed or dropped task to active. A task that is already active is left unchanged. Returns the task as OmniFocus now reports it.',
      inputSchema: taskIdInput,
      annotations: write(true),
    },
    (args) => toToolResult(() => runGtdCommandThenRead('reopenTask', 'getTask', args)),
  );

  server.registerTool(
    'omnifocus_move_task',
    {
      title: 'Move an OmniFocus task',
      description: 'Move a task into a project, under another task as a subtask, or back to the inbox. Returns the task as OmniFocus now reports it.',
      inputSchema: moveTaskInput,
      annotations: write(true),
    },
    (args) => toToolResult(() => runGtdCommandThenRead('moveTask', 'getTask', args)),
  );

  server.registerTool(
    'omnifocus_create_project',
    {
      title: 'Create an OmniFocus project',
      description: 'Create a new project, optionally in a folder, as sequential or a single-actions list. Returns the project as OmniFocus now reports it.',
      inputSchema: createProjectInput,
      annotations: write(false),
    },
    (args) => toToolResult(() => runGtdCommandThenRead('createProject', 'getProject', args)),
  );

  server.registerTool(
    'omnifocus_update_project',
    {
      title: 'Update an OmniFocus project',
      description:
        "Change a project's name, note, status, type (parallel, sequential or single-actions), folder or dates, or mark it reviewed for the GTD weekly review. Only the fields you supply change. Returns the project as OmniFocus now reports it.",
      inputSchema: updateProjectInput,
      annotations: write(true),
    },
    (args) => toToolResult(() => runGtdCommandThenRead('updateProject', 'getProject', args)),
  );

  server.registerTool(
    'omnifocus_create_folder',
    {
      title: 'Create an OmniFocus folder',
      description: 'Create a folder for grouping projects, at the top level or inside another folder. Returns the folder as OmniFocus now reports it.',
      inputSchema: createFolderInput,
      annotations: write(false),
    },
    (args) => toToolResult(() => runGtdCommandThenRead('createFolder', 'getFolder', args)),
  );

  server.registerTool(
    'omnifocus_update_folder',
    {
      title: 'Update an OmniFocus folder',
      description:
        'Rename a folder or move it into another folder or to the top level. Only the fields you supply change. Returns the folder as OmniFocus now reports it.',
      inputSchema: updateFolderInput,
      annotations: write(true),
    },
    (args) => toToolResult(() => runGtdCommandThenRead('updateFolder', 'getFolder', args)),
  );

  server.registerTool(
    'omnifocus_create_tag',
    {
      title: 'Create an OmniFocus tag',
      description: 'Create a tag (GTD context), at the top level or nested under another tag. Returns the tag as OmniFocus now reports it.',
      inputSchema: createTagInput,
      annotations: write(false),
    },
    (args) => toToolResult(() => runGtdCommandThenRead('createTag', 'getTag', args)),
  );

  server.registerTool(
    'omnifocus_update_tag',
    {
      title: 'Update an OmniFocus tag',
      description:
        'Rename a tag, nest it under another tag or move it to the top level, or change its status. Drop a tag to retire it; nothing is deleted. Only the fields you supply change. Returns the tag as OmniFocus now reports it.',
      inputSchema: updateTagInput,
      annotations: write(true),
    },
    (args) => toToolResult(() => runGtdCommandThenRead('updateTag', 'getTag', args)),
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
