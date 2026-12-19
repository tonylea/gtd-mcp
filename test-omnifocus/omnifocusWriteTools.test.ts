import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { callTool } from '../test/support/mcpClient.ts';
import { runGtdCommand, runProgramInOmniFocus } from '../src/omnifocus/runInOmniFocus.ts';
import { TEST_FIXTURE_MARKER } from '../src/omnifocus/testFixtures.ts';
import type { Ref } from './support/fixture.ts';
import { snapshotFixture } from './support/fixtureSnapshot.ts';
import { buildScene, createdAs } from './support/scene.ts';
import type { SceneStep } from './support/scene.ts';
import { callOk, countUnmarkedTasks, useOmniFocusSession } from './support/omniFocusSession.ts';
import type { FolderRow, ProjectDetail, ProjectSummary, TagSummary, TaskDetail, TaskSummary } from './support/omniFocusSession.ts';

interface ScriptReviewable {
  name: string;
  nextReviewDate: Date | null;
  reviewInterval: { steps: number; unit: string };
}

declare const Project: { byIdentifier(id: string): ScriptReviewable | null };
declare const flattenedProjects: { name: string }[];
declare const flattenedFolders: { name: string }[];
declare const flattenedTags: { name: string }[];

function setReviewScheduleRunInsideOmniFocus(id: string, marker: string, unit: string, steps: number, nextReviewDate: string) {
  const project = Project.byIdentifier(id);
  if (project === null || !project.name.startsWith(marker)) throw new Error(`Refusing to touch a project without the fixture marker: ${id}`);
  const interval = project.reviewInterval;
  interval.unit = unit;
  interval.steps = steps;
  project.reviewInterval = interval;
  project.nextReviewDate = new Date(nextReviewDate);
}

function countUnmarkedContainersRunInsideOmniFocus(marker: string) {
  const unmarked = (objects: { name: string }[]) => objects.filter((object) => !object.name.startsWith(marker)).length;
  return { projects: unmarked(flattenedProjects), folders: unmarked(flattenedFolders), tags: unmarked(flattenedTags) };
}

const DUE_INPUT = '2031-03-04T05:06:07+02:00';
const DUE_READ = '2031-03-04T03:06:07.000Z';
const DEFER_INPUT = '2032-05-06T07:08:09Z';
const DEFER_READ = '2032-05-06T07:08:09.000Z';
const PROJECT_DUE_INPUT = '2033-07-08T09:10:11+00:00';
const PROJECT_DUE_READ = '2033-07-08T09:10:11.000Z';
const RENAMED = `${TEST_FIXTURE_MARKER}-renamed`;
const RENAMED_ONLY = `${TEST_FIXTURE_MARKER}-renamed-only`;
const ALL_AT_ONCE = `${TEST_FIXTURE_MARKER}-all-at-once`;
const SAME = `${TEST_FIXTURE_MARKER}-same`;
const HALF_DONE = `${TEST_FIXTURE_MARKER}-half-done`;
const DAY_MS = 24 * 60 * 60 * 1000;

const session = useOmniFocusSession();

let unmarkedContainersAtStart: unknown;

before(async () => {
  unmarkedContainersAtStart = await runProgramInOmniFocus(countUnmarkedContainersRunInsideOmniFocus, TEST_FIXTURE_MARKER);
});

const call = <T>(name: string, args: Record<string, unknown> = {}) => callOk<T>(session.client, name, args);

const expectError = async (name: string, args: Record<string, unknown>, pattern: RegExp) => {
  const { isError, text } = await callTool(session.client, name, args);
  assert.equal(isError, true, text);
  assert.match(text, pattern);
};

let objectCounter = 0;
const label = (what: string) => `${session.fixture.prefix} write ${++objectCounter} ${what}`;

const newTask = (args: Record<string, unknown> = {}) => call<TaskDetail>('omnifocus_create_task', { name: label('task'), ...args });
const newProject = (args: Record<string, unknown> = {}) => call<ProjectDetail>('omnifocus_create_project', { name: label('project'), ...args });
const newFolder = (args: Record<string, unknown> = {}) => call<FolderRow>('omnifocus_create_folder', { name: label('folder'), ...args });
const newTag = (args: Record<string, unknown> = {}) => call<TagSummary>('omnifocus_create_tag', { name: label('tag'), ...args });

const aProject = (as: string, args: Record<string, unknown> = {}): SceneStep => ({ as, create: 'Project', args: { name: label('project'), ...args } });
const aTag = (as: string): SceneStep => ({ as, create: 'Tag', args: { name: label('tag') } });
const aTask = (as: string, args: Record<string, unknown> = {}): SceneStep => ({ as, create: 'Task', args: { name: label('task'), ...args } });

const getTask = (ref: { id: string }) => call<TaskDetail>('omnifocus_get_task', { id: ref.id });
const getProject = (ref: { id: string }) => call<ProjectDetail>('omnifocus_get_project', { id: ref.id });
const getFolder = (ref: { id: string }) => call<FolderRow>('omnifocus_get_folder', { id: ref.id });
const getTag = (ref: { id: string }) => call<TagSummary>('omnifocus_get_tag', { id: ref.id });

const listTasks = (filter: Record<string, unknown>) =>
  call<{ total: number; tasks: TaskSummary[] }>('omnifocus_list_tasks', { availability: 'any', limit: 500, ...filter });
const taskIdsIn = async (filter: Record<string, unknown>) => (await listTasks(filter)).tasks.map((task) => task.id).sort();
const idsOf = (...refs: { id: string }[]) => refs.map((ref) => ref.id).sort();

const listProjects = async (filter: Record<string, unknown> = {}) =>
  (await call<{ projects: ProjectSummary[] }>('omnifocus_list_projects', { status: 'any', limit: 500, ...filter })).projects;
const projectIdsIn = async (filter: Record<string, unknown> = {}) => (await listProjects(filter)).map((project) => project.id);

const taskFacts = (task: TaskDetail) => ({
  name: task.name,
  note: task.note,
  flagged: task.flagged,
  dueDate: task.dueDate,
  deferDate: task.deferDate,
  estimatedMinutes: task.estimatedMinutes,
  tagNames: [...task.tagNames].sort(),
  projectId: task.projectId,
  parentTaskId: task.parentTaskId,
  inInbox: task.inInbox,
});

const projectFacts = (project: ProjectDetail) => ({
  name: project.name,
  note: project.note,
  status: project.status,
  folderPath: project.folderPath,
  type: project.type,
  dueDate: project.dueDate,
  deferDate: project.deferDate,
  nextReviewDate: project.nextReviewDate,
  lastReviewDate: project.lastReviewDate,
  remainingTaskCount: project.remainingTaskCount,
});

const fixtureState = (except: Ref[] = []) => snapshotFixture(session.fixture, except);

const leavingFixtureUntouched = async <T>(action: () => Promise<T>, except: Ref[] = []) => {
  const before = await fixtureState(except);
  const result = await action();
  assert.deepEqual(await fixtureState(except), before, 'neighbouring fixture objects changed');
  return result;
};

const withoutStatus = <T extends { status: string }>({ status: _status, ...rest }: T) => rest;

const assertTaskUnchanged = async (before: TaskDetail) => assert.deepEqual(withoutStatus(await getTask(before)), withoutStatus(before));

const assertResponseMatchesRead = async (response: TaskDetail) => assert.deepEqual(await getTask(response), response);

const countTasksNamed = async (name: string) => (await listTasks({ search: name })).total;

describe('the neighbour check used by these tests', () => {
  test('fails when a fixture object changes, and passes again once it is restored', async () => {
    const bystander = session.fixture.tasks.futureDue;
    const flagBystander = (flagged: boolean) => call('omnifocus_update_task', { id: bystander.id, flagged });
    await assert.rejects(leavingFixtureUntouched(() => flagBystander(true)), /neighbouring fixture objects changed/);
    await flagBystander(false);
    await leavingFixtureUntouched(async () => undefined);
  });
});

describe('omnifocus_create_task', () => {
  test('with only a name it is captured in the inbox with every other field empty', async () => {
    const name = label('captured');
    const created = await leavingFixtureUntouched(() => call<TaskDetail>('omnifocus_create_task', { name }));
    assert.equal(created.name, name);
    assert.deepEqual(taskFacts(created), {
      name,
      note: '',
      flagged: false,
      dueDate: null,
      deferDate: null,
      estimatedMinutes: null,
      tagNames: [],
      projectId: null,
      parentTaskId: null,
      inInbox: true,
    });
    assert.equal(created.status, 'available');
    assert.deepEqual(created.children, []);
    await assertResponseMatchesRead(created);
    assert.ok((await taskIdsIn({ inbox: true, search: name })).includes(created.id));
  });

  test('every optional field is stored exactly as given', async () => {
    const project = await newProject();
    const [tagOne, tagTwo] = [await newTag(), await newTag()];
    const created = await leavingFixtureUntouched(() =>
      newTask({
        note: 'a note for later',
        flagged: true,
        dueDate: DUE_INPUT,
        deferDate: DEFER_INPUT,
        estimatedMinutes: 45,
        tagIds: [tagOne.id, tagTwo.id],
        projectId: project.id,
      }),
    );
    assert.deepEqual(taskFacts(created), {
      name: created.name,
      note: 'a note for later',
      flagged: true,
      dueDate: DUE_READ,
      deferDate: DEFER_READ,
      estimatedMinutes: 45,
      tagNames: [tagOne.name, tagTwo.name].sort(),
      projectId: project.id,
      parentTaskId: null,
      inInbox: false,
    });
    assert.equal(created.status, 'blocked');
    await assertResponseMatchesRead(created);
    assert.deepEqual(await taskIdsIn({ tagId: tagOne.id }), [created.id]);
    assert.deepEqual(await taskIdsIn({ tagId: tagTwo.id }), [created.id]);
    assert.deepEqual(await taskIdsIn({ flagged: true, projectId: project.id }), [created.id]);
  });

  test('projectId files the task in that project and in no other', async () => {
    const [target, other] = [await newProject(), await newProject()];
    const created = await leavingFixtureUntouched(() => newTask({ projectId: target.id }));
    assert.equal(created.projectId, target.id);
    assert.equal(created.projectName, target.name);
    assert.equal(created.inInbox, false);
    assert.deepEqual(await taskIdsIn({ projectId: target.id }), [created.id]);
    assert.deepEqual(await taskIdsIn({ projectId: other.id }), []);
    assert.equal((await getProject(target)).remainingTaskCount, 1);
    assert.equal((await getProject(other)).remainingTaskCount, 0);
  });

  test('parentTaskId makes it a subtask in the parent\'s project', async () => {
    const project = await newProject();
    const parent = await newTask({ projectId: project.id });
    const sibling = await newTask({ projectId: project.id });
    const child = await leavingFixtureUntouched(() => newTask({ parentTaskId: parent.id }));
    assert.equal(child.parentTaskId, parent.id);
    assert.equal(child.projectId, project.id);
    const parentAfter = await getTask(parent);
    assert.equal(parentAfter.hasChildren, true);
    assert.deepEqual(parentAfter.children.map((row) => row.id), [child.id]);
    await assertTaskUnchanged(sibling);
    await assertResponseMatchesRead(child);
  });

  test('a subtask of an inbox task stays in the inbox', async () => {
    const parent = await newTask();
    const child = await newTask({ parentTaskId: parent.id });
    assert.equal(child.parentTaskId, parent.id);
    assert.equal(child.projectId, null);
  });

  test('an unknown project, parent or tag fails naming the id and creates nothing', async () => {
    const project = await newProject();
    const name = label('never-created');
    await leavingFixtureUntouched(async () => {
      await expectError('omnifocus_create_task', { name, projectId: 'no-such-project' }, /Project not found: no-such-project/);
      await expectError('omnifocus_create_task', { name, parentTaskId: 'no-such-task' }, /Task not found: no-such-task/);
      await expectError('omnifocus_create_task', { name, projectId: project.id, tagIds: ['no-such-tag'] }, /Tag not found: no-such-tag/);
      await expectError('omnifocus_create_task', { name, projectId: project.id, flagged: true, tagIds: ['no-such-tag'] }, /Tag not found/);
    });
    assert.equal(await countTasksNamed(name), 0);
    assert.equal((await getProject(project)).remainingTaskCount, 0);
  });

  test('a project id is not a task id, so it cannot be a parent', async () => {
    const project = await newProject();
    const name = label('never-created');
    await expectError('omnifocus_create_task', { name, parentTaskId: project.id }, new RegExp(`Task not found: ${project.id}`));
    assert.equal(await countTasksNamed(name), 0);
    assert.equal((await getProject(project)).remainingTaskCount, 0);
  });

  test('the command itself rejects both destinations before creating anything', async () => {
    const project = await newProject();
    const parent = await newTask({ projectId: project.id });
    const name = label('never-created');
    await assert.rejects(
      runGtdCommand('createTask', { name, projectId: project.id, parentTaskId: parent.id }),
      /either projectId or parentTaskId, not both/,
    );
    assert.equal(await countTasksNamed(name), 0);
  });
});

describe('omnifocus_update_task', () => {
  const makeSubject = async () => {
    const { project, tagA, tagB, subject, sibling } = await buildScene<{
      project: ProjectDetail;
      tagA: TagSummary;
      tagB: TagSummary;
      subject: TaskDetail;
      sibling: TaskDetail;
    }>([
      aProject('project'),
      aTag('tagA'),
      aTag('tagB'),
      aTask('subject', {
        projectId: createdAs('project'),
        note: 'original note',
        flagged: true,
        dueDate: DUE_INPUT,
        deferDate: DEFER_INPUT,
        estimatedMinutes: 30,
        tagIds: [createdAs('tagA')],
      }),
      aTask('sibling', { projectId: createdAs('project'), note: 'sibling note', flagged: true, dueDate: DUE_INPUT, tagIds: [createdAs('tagA')] }),
    ]);
    assert.deepEqual(taskFacts(subject), {
      name: subject.name,
      note: 'original note',
      flagged: true,
      dueDate: DUE_READ,
      deferDate: DEFER_READ,
      estimatedMinutes: 30,
      tagNames: [tagA.name],
      projectId: project.id,
      parentTaskId: null,
      inInbox: false,
    });
    assert.deepEqual([sibling.flagged, sibling.dueDate, sibling.tagNames], [true, DUE_READ, [tagA.name]]);
    return { project, tagA, tagB, subject, sibling };
  };

  const changeCases: [string, (tags: { tagA: TagSummary; tagB: TagSummary }) => Record<string, unknown>, (tags: { tagA: TagSummary; tagB: TagSummary }) => Record<string, unknown>][] = [
    ['name', () => ({ name: RENAMED }), () => ({ name: RENAMED })],
    ['note', () => ({ note: 'new note' }), () => ({ note: 'new note' })],
    ['an empty note clears the note', () => ({ note: '' }), () => ({ note: '' })],
    ['flagged false', () => ({ flagged: false }), () => ({ flagged: false })],
    ['dueDate', () => ({ dueDate: '2040-01-02T03:04:05Z' }), () => ({ dueDate: '2040-01-02T03:04:05.000Z' })],
    ['deferDate', () => ({ deferDate: '2041-01-02T03:04:05Z' }), () => ({ deferDate: '2041-01-02T03:04:05.000Z' })],
    ['estimatedMinutes', () => ({ estimatedMinutes: 90 }), () => ({ estimatedMinutes: 90 })],
    ['dueDate null clears the due date', () => ({ dueDate: null }), () => ({ dueDate: null })],
    ['deferDate null clears the defer date', () => ({ deferDate: null }), () => ({ deferDate: null })],
    ['estimatedMinutes null clears the estimate', () => ({ estimatedMinutes: null }), () => ({ estimatedMinutes: null })],
    ['addTagIds adds a tag and keeps the existing one', ({ tagB }) => ({ addTagIds: [tagB.id] }), ({ tagA, tagB }) => ({ tagNames: [tagA.name, tagB.name].sort() })],
    ['addTagIds with a tag already present changes nothing', ({ tagA }) => ({ addTagIds: [tagA.id] }), () => ({})],
    ['removeTagIds removes the tag', ({ tagA }) => ({ removeTagIds: [tagA.id] }), () => ({ tagNames: [] })],
    ['removeTagIds with a tag not present changes nothing', ({ tagB }) => ({ removeTagIds: [tagB.id] }), () => ({})],
    ['adding one tag and removing another in one call', ({ tagA, tagB }) => ({ addTagIds: [tagB.id], removeTagIds: [tagA.id] }), ({ tagB }) => ({ tagNames: [tagB.name] })],
  ];

  for (const [description, args, expectedChange] of changeCases) {
    test(`${description}: only that field changes, the response equals a fresh read, and neighbours are untouched`, async () => {
      const tags = await makeSubject();
      const { subject, sibling } = tags;
      const updated = await leavingFixtureUntouched(() => call<TaskDetail>('omnifocus_update_task', { id: subject.id, ...args(tags) }));
      assert.deepEqual(taskFacts(updated), { ...taskFacts(subject), ...expectedChange(tags) });
      await assertResponseMatchesRead(updated);
      await assertTaskUnchanged(sibling);
    });
  }

  test('every field at once', async () => {
    const tags = await makeSubject();
    const updated = await call<TaskDetail>('omnifocus_update_task', {
      id: tags.subject.id,
      name: ALL_AT_ONCE,
      note: 'all note',
      flagged: false,
      dueDate: null,
      deferDate: '2042-01-01T00:00:00Z',
      estimatedMinutes: 5,
      addTagIds: [tags.tagB.id],
      removeTagIds: [tags.tagA.id],
    });
    assert.deepEqual(taskFacts(updated), {
      ...taskFacts(tags.subject),
      name: ALL_AT_ONCE,
      note: 'all note',
      flagged: false,
      dueDate: null,
      deferDate: '2042-01-01T00:00:00.000Z',
      estimatedMinutes: 5,
      tagNames: [tags.tagB.name],
    });
    await assertResponseMatchesRead(updated);
  });

  test('flag and tag changes are visible through the list filters, and clearing the defer date makes a blocked task available', async () => {
    const { subject, tagA, tagB, project } = await makeSubject();
    assert.equal(subject.status, 'blocked');
    await call('omnifocus_update_task', { id: subject.id, flagged: false, deferDate: null, addTagIds: [tagB.id], removeTagIds: [tagA.id] });
    assert.ok(!(await taskIdsIn({ flagged: true, projectId: project.id })).includes(subject.id));
    assert.ok((await taskIdsIn({ flagged: false, projectId: project.id })).includes(subject.id));
    assert.ok(!(await taskIdsIn({ tagId: tagA.id })).includes(subject.id));
    assert.ok((await taskIdsIn({ tagId: tagB.id })).includes(subject.id));
    assert.ok((await taskIdsIn({ availability: 'available', projectId: project.id })).includes(subject.id));
  });

  test('updating twice with the same arguments gives the same task', async () => {
    const { subject } = await makeSubject();
    const first = await call<TaskDetail>('omnifocus_update_task', { id: subject.id, name: SAME, dueDate: null });
    const second = await call<TaskDetail>('omnifocus_update_task', { id: subject.id, name: SAME, dueDate: null });
    assert.deepEqual(second, first);
  });

  test('an unknown task id fails naming the id', async () => {
    await expectError('omnifocus_update_task', { id: 'no-such-task', name: HALF_DONE }, /Task not found: no-such-task/);
  });

  test('a project id is not a task id: the project and its root are untouched', async () => {
    const project = await newProject();
    await expectError('omnifocus_update_task', { id: project.id, name: HALF_DONE }, new RegExp(`Task not found: ${project.id}`));
    assert.deepEqual(await getProject(project), project);
  });

  test('an unknown tag fails before anything is changed, even when other fields were valid', async () => {
    const { subject, tagA } = await makeSubject();
    await leavingFixtureUntouched(async () => {
      await expectError('omnifocus_update_task', { id: subject.id, name: HALF_DONE, flagged: false, addTagIds: ['no-such-tag'] }, /Tag not found: no-such-tag/);
      await expectError('omnifocus_update_task', { id: subject.id, name: HALF_DONE, removeTagIds: [tagA.id, 'no-such-tag'] }, /Tag not found: no-such-tag/);
    });
    await assertTaskUnchanged(subject);
  });

  test('the command itself rejects an empty change and adding and removing one tag, changing nothing', async () => {
    const { subject, tagA } = await makeSubject();
    await assert.rejects(runGtdCommand('updateTask', { id: subject.id }), /at least one field/);
    await assert.rejects(
      runGtdCommand('updateTask', { id: subject.id, name: HALF_DONE, addTagIds: [tagA.id], removeTagIds: [tagA.id] }),
      /Cannot add and remove the same tag/,
    );
    await assertTaskUnchanged(subject);
  });
});

describe('omnifocus_complete_task, omnifocus_drop_task and omnifocus_reopen_task', () => {
  const makePair = async () => {
    return buildScene<{ project: ProjectDetail; subject: TaskDetail; sibling: TaskDetail }>([
      aProject('project'),
      aTask('subject', { projectId: createdAs('project'), flagged: true }),
      aTask('sibling', { projectId: createdAs('project') }),
    ]);
  };

  test('complete marks only that task completed, with a completion date', async () => {
    const { project, subject, sibling } = await makePair();
    const done = await leavingFixtureUntouched(() => call<TaskDetail>('omnifocus_complete_task', { id: subject.id }));
    assert.equal(done.status, 'completed');
    assert.equal(typeof done.completionDate, 'string');
    assert.deepEqual(taskFacts(done), taskFacts(subject));
    await assertResponseMatchesRead(done);
    assert.deepEqual(await taskIdsIn({ availability: 'completed', projectId: project.id }), [subject.id]);
    assert.deepEqual(await taskIdsIn({ availability: 'available', projectId: project.id }), [sibling.id]);
    await assertTaskUnchanged(sibling);
  });

  test('completing twice is the same as completing once', async () => {
    const { subject } = await makePair();
    const first = await call<TaskDetail>('omnifocus_complete_task', { id: subject.id });
    const second = await call<TaskDetail>('omnifocus_complete_task', { id: subject.id });
    assert.equal(second.status, 'completed');
    assert.deepEqual(taskFacts(second), taskFacts(first));
  });

  test('drop marks only that task dropped and keeps it readable: nothing is deleted', async () => {
    const { project, subject, sibling } = await makePair();
    const total = (await listTasks({ limit: 1 })).total;
    const dropped = await leavingFixtureUntouched(() => call<TaskDetail>('omnifocus_drop_task', { id: subject.id }));
    assert.equal(dropped.status, 'dropped');
    assert.deepEqual(taskFacts(dropped), taskFacts(subject));
    await assertResponseMatchesRead(dropped);
    assert.deepEqual(await taskIdsIn({ availability: 'dropped', projectId: project.id }), [subject.id]);
    assert.deepEqual(await taskIdsIn({ availability: 'available', projectId: project.id }), [sibling.id]);
    assert.equal((await listTasks({ limit: 1 })).total, total);
    await assertTaskUnchanged(sibling);
  });

  test('dropping twice is the same as dropping once', async () => {
    const { subject } = await makePair();
    const first = await call<TaskDetail>('omnifocus_drop_task', { id: subject.id });
    const second = await call<TaskDetail>('omnifocus_drop_task', { id: subject.id });
    assert.equal(second.status, 'dropped');
    assert.deepEqual(taskFacts(second), taskFacts(first));
  });

  test('reopen returns a completed task to active with no completion date', async () => {
    const { project, subject, sibling } = await makePair();
    await call('omnifocus_complete_task', { id: subject.id });
    const reopened = await leavingFixtureUntouched(() => call<TaskDetail>('omnifocus_reopen_task', { id: subject.id }));
    assert.ok(['available', 'next'].includes(reopened.status), reopened.status);
    assert.equal(reopened.completionDate, null);
    assert.deepEqual(taskFacts(reopened), taskFacts(subject));
    await assertResponseMatchesRead(reopened);
    assert.deepEqual(await taskIdsIn({ availability: 'completed', projectId: project.id }), []);
    assert.deepEqual(await taskIdsIn({ availability: 'available', projectId: project.id }), idsOf(subject, sibling));
  });

  test('reopen returns a dropped task to active', async () => {
    const { project, subject, sibling } = await makePair();
    await call('omnifocus_drop_task', { id: subject.id });
    const reopened = await call<TaskDetail>('omnifocus_reopen_task', { id: subject.id });
    assert.ok(['available', 'next'].includes(reopened.status), reopened.status);
    assert.deepEqual(taskFacts(reopened), taskFacts(subject));
    await assertResponseMatchesRead(reopened);
    assert.deepEqual(await taskIdsIn({ availability: 'dropped', projectId: project.id }), []);
    assert.deepEqual(await taskIdsIn({ availability: 'available', projectId: project.id }), idsOf(subject, sibling));
  });

  test('reopening an active task succeeds and changes nothing', async () => {
    const { subject, sibling } = await makePair();
    const reopened = await call<TaskDetail>('omnifocus_reopen_task', { id: subject.id });
    assert.deepEqual(withoutStatus(reopened), withoutStatus(subject));
    await assertTaskUnchanged(sibling);
  });

  test('reopening restores a task that was complete and then dropped', async () => {
    const { subject } = await makePair();
    await call('omnifocus_complete_task', { id: subject.id });
    await call('omnifocus_drop_task', { id: subject.id });
    const reopened = await call<TaskDetail>('omnifocus_reopen_task', { id: subject.id });
    assert.ok(['available', 'next'].includes(reopened.status), reopened.status);
    assert.equal(reopened.completionDate, null);
  });

  test('unknown ids fail naming the id, and a project id is not a task id', async () => {
    const project = await newProject();
    for (const tool of ['omnifocus_complete_task', 'omnifocus_drop_task', 'omnifocus_reopen_task']) {
      await expectError(tool, { id: 'no-such-task' }, /Task not found: no-such-task/);
      await expectError(tool, { id: project.id }, new RegExp(`Task not found: ${project.id}`));
    }
    assert.deepEqual(await getProject(project), project);
  });
});

describe('omnifocus_move_task', () => {
  const makeScene = async () => {
    const { from, to, tag, subject, sibling } = await buildScene<{
      from: ProjectDetail;
      to: ProjectDetail;
      tag: TagSummary;
      subject: TaskDetail;
      sibling: TaskDetail;
    }>([
      aProject('from'),
      aProject('to'),
      aTag('tag'),
      aTask('subject', { projectId: createdAs('from'), note: 'keep me', flagged: true, dueDate: DUE_INPUT, estimatedMinutes: 15, tagIds: [createdAs('tag')] }),
      aTask('sibling', { projectId: createdAs('from') }),
    ]);
    assert.deepEqual([subject.note, subject.flagged, subject.dueDate, subject.estimatedMinutes, subject.tagNames], ['keep me', true, DUE_READ, 15, [tag.name]]);
    return { from, to, subject, sibling };
  };

  test('to a project: only the location changes, and both projects list the right tasks', async () => {
    const { from, to, subject, sibling } = await makeScene();
    const moved = await leavingFixtureUntouched(() => call<TaskDetail>('omnifocus_move_task', { id: subject.id, projectId: to.id }));
    assert.deepEqual(taskFacts(moved), { ...taskFacts(subject), projectId: to.id });
    assert.equal(moved.parentTaskId, null);
    await assertResponseMatchesRead(moved);
    assert.deepEqual(await taskIdsIn({ projectId: from.id }), [sibling.id]);
    assert.deepEqual(await taskIdsIn({ projectId: to.id }), [subject.id]);
    assert.equal((await getProject(from)).remainingTaskCount, 1);
    assert.equal((await getProject(to)).remainingTaskCount, 1);
    await assertTaskUnchanged(sibling);
  });

  test('from the inbox into a project', async () => {
    const project = await newProject();
    const captured = await newTask({ note: 'captured' });
    const moved = await call<TaskDetail>('omnifocus_move_task', { id: captured.id, projectId: project.id });
    assert.equal(moved.inInbox, false);
    assert.equal(moved.projectId, project.id);
    assert.equal(moved.note, 'captured');
    assert.ok(!(await taskIdsIn({ inbox: true, search: captured.name })).includes(captured.id));
  });

  test('to a parent task: it becomes a subtask in the parent\'s project', async () => {
    const { from, to, subject, sibling } = await makeScene();
    const parent = await newTask({ projectId: to.id });
    const moved = await leavingFixtureUntouched(() => call<TaskDetail>('omnifocus_move_task', { id: subject.id, parentTaskId: parent.id }));
    assert.deepEqual(taskFacts(moved), { ...taskFacts(subject), projectId: to.id, parentTaskId: parent.id });
    await assertResponseMatchesRead(moved);
    assert.deepEqual((await getTask(parent)).children.map((row) => row.id), [subject.id]);
    assert.deepEqual(await taskIdsIn({ projectId: from.id }), [sibling.id]);
  });

  test('a subtask moved to a project leaves its parent childless', async () => {
    const { from, to } = await makeScene();
    const parent = await newTask({ projectId: from.id });
    const child = await newTask({ parentTaskId: parent.id });
    const moved = await call<TaskDetail>('omnifocus_move_task', { id: child.id, projectId: to.id });
    assert.equal(moved.parentTaskId, null);
    assert.equal(moved.projectId, to.id);
    const parentAfter = await getTask(parent);
    assert.equal(parentAfter.hasChildren, false);
    assert.deepEqual(parentAfter.children, []);
  });

  test('to the inbox: no project, no parent, and the inbox list has it', async () => {
    const { from, subject, sibling } = await makeScene();
    const moved = await leavingFixtureUntouched(() => call<TaskDetail>('omnifocus_move_task', { id: subject.id, inbox: true }));
    assert.deepEqual(taskFacts(moved), { ...taskFacts(subject), projectId: null, parentTaskId: null, inInbox: true });
    await assertResponseMatchesRead(moved);
    assert.ok((await taskIdsIn({ inbox: true, search: subject.name })).includes(subject.id));
    assert.deepEqual(await taskIdsIn({ projectId: from.id }), [sibling.id]);
  });

  test('moving a task takes its subtasks with it', async () => {
    const { to, subject } = await makeScene();
    const child = await newTask({ parentTaskId: subject.id });
    await call('omnifocus_move_task', { id: subject.id, projectId: to.id });
    const childAfter = await getTask(child);
    assert.equal(childAfter.projectId, to.id);
    assert.equal(childAfter.parentTaskId, subject.id);
  });

  test('moving to where the task already is changes nothing', async () => {
    const { to, subject } = await makeScene();
    const first = await call<TaskDetail>('omnifocus_move_task', { id: subject.id, projectId: to.id });
    const second = await call<TaskDetail>('omnifocus_move_task', { id: subject.id, projectId: to.id });
    assert.deepEqual(withoutStatus(second), withoutStatus(first));
  });

  test('a task cannot move under itself, its child or its grandchild, and nothing changes', async () => {
    const project = await newProject();
    const top = await newTask({ projectId: project.id });
    const child = await newTask({ parentTaskId: top.id });
    const grandchild = await newTask({ parentTaskId: child.id });
    const familyBefore = [await getTask(top), await getTask(child), await getTask(grandchild)];
    for (const target of [top, child, grandchild]) {
      await expectError(
        'omnifocus_move_task',
        { id: top.id, parentTaskId: target.id },
        new RegExp(`Cannot move task ${top.id} under itself or one of its own subtasks: ${target.id}`),
      );
    }
    await expectError('omnifocus_move_task', { id: child.id, parentTaskId: grandchild.id }, /Cannot move task/);
    assert.deepEqual([await getTask(top), await getTask(child), await getTask(grandchild)], familyBefore);
  });

  test('unknown ids fail naming the id and leave the task where it was', async () => {
    const { subject } = await makeScene();
    await expectError('omnifocus_move_task', { id: 'no-such-task', inbox: true }, /Task not found: no-such-task/);
    await expectError('omnifocus_move_task', { id: subject.id, projectId: 'no-such-project' }, /Project not found: no-such-project/);
    await expectError('omnifocus_move_task', { id: subject.id, parentTaskId: 'no-such-task' }, /Task not found: no-such-task/);
    await assertTaskUnchanged(subject);
  });

  test('the command itself rejects no destination and several destinations, changing nothing', async () => {
    const { to, subject } = await makeScene();
    await assert.rejects(runGtdCommand('moveTask', { id: subject.id }), /exactly one destination/);
    await assert.rejects(runGtdCommand('moveTask', { id: subject.id, projectId: to.id, inbox: true }), /exactly one destination/);
    await assert.rejects(runGtdCommand('moveTask', { id: subject.id, projectId: to.id, parentTaskId: subject.id }), /exactly one destination/);
    await assertTaskUnchanged(subject);
  });
});

describe('omnifocus_create_project', () => {
  test('with only a name it is a top-level, active, parallel project with nothing set', async () => {
    const created = await leavingFixtureUntouched(() => newProject());
    assert.equal(created.folderPath, null);
    assert.equal(created.status, 'active');
    assert.equal(created.type, 'parallel');
    assert.equal(created.note, '');
    assert.equal(created.dueDate, null);
    assert.equal(created.deferDate, null);
    assert.equal(created.remainingTaskCount, 0);
    assert.deepEqual(await getProject(created), created);
    assert.ok((await projectIdsIn({ status: 'active' })).includes(created.id));
  });

  test('every optional field is stored exactly as given, inside the named folder', async () => {
    const created = await leavingFixtureUntouched(() =>
      newProject({ note: 'why this exists', folderId: session.fixture.folder.id, type: 'sequential', dueDate: PROJECT_DUE_INPUT, deferDate: DEFER_INPUT }),
    );
    assert.equal(created.note, 'why this exists');
    assert.equal(created.folderPath, session.fixture.folder.name);
    assert.equal(created.type, 'sequential');
    assert.equal(created.dueDate, PROJECT_DUE_READ);
    assert.equal(created.deferDate, DEFER_READ);
    assert.deepEqual(await getProject(created), created);
    const listed = (await listProjects()).find((project) => project.id === created.id);
    assert.equal(listed?.folderPath, session.fixture.folder.name);
    assert.equal(listed?.type, 'sequential');
  });

  test('each type is stored as given', async () => {
    for (const type of ['parallel', 'sequential', 'singleActions']) {
      const created = await newProject({ type });
      assert.equal(created.type, type);
      assert.equal((await getProject(created)).type, type);
    }
  });

  test('a project in a nested folder reports the full path from the top', async () => {
    const created = await newProject({ folderId: session.fixture.nestedFolder.id });
    assert.equal(created.folderPath, `${session.fixture.folder.name} / ${session.fixture.nestedFolder.name}`);
  });

  test('an unknown folder, or an id that is not a folder, fails naming the id and creates nothing', async () => {
    const name = label('never-created');
    const before = await projectIdsIn();
    await expectError('omnifocus_create_project', { name, folderId: 'no-such-folder' }, /Folder not found: no-such-folder/);
    await expectError('omnifocus_create_project', { name, folderId: session.fixture.projects.main.id }, /Folder not found/);
    assert.deepEqual(await projectIdsIn(), before);
  });
});

describe('omnifocus_update_project', () => {
  const makeSubject = async () => {
    const { subject, sibling } = await buildScene<{ subject: ProjectDetail; sibling: ProjectDetail }>([
      aProject('subject', { note: 'original', type: 'sequential', folderId: session.fixture.folder.id, dueDate: PROJECT_DUE_INPUT, deferDate: DEFER_INPUT }),
      aProject('sibling', { note: 'sibling', type: 'sequential', dueDate: PROJECT_DUE_INPUT }),
    ]);
    assert.deepEqual(
      [subject.note, subject.type, subject.folderPath, subject.dueDate, subject.deferDate],
      ['original', 'sequential', session.fixture.folder.name, PROJECT_DUE_READ, DEFER_READ],
    );
    assert.deepEqual([sibling.note, sibling.type, sibling.dueDate], ['sibling', 'sequential', PROJECT_DUE_READ]);
    return { subject, sibling };
  };

  const changeCases: [string, Record<string, unknown>, Record<string, unknown>][] = [
    ['name', { name: RENAMED }, { name: RENAMED }],
    ['note', { note: 'new note' }, { note: 'new note' }],
    ['an empty note clears the note', { note: '' }, { note: '' }],
    ['dueDate', { dueDate: '2044-01-02T03:04:05Z' }, { dueDate: '2044-01-02T03:04:05.000Z' }],
    ['deferDate', { deferDate: '2045-01-02T03:04:05Z' }, { deferDate: '2045-01-02T03:04:05.000Z' }],
    ['dueDate null clears the due date', { dueDate: null }, { dueDate: null }],
    ['deferDate null clears the defer date', { deferDate: null }, { deferDate: null }],
    ['status onHold', { status: 'onHold' }, { status: 'onHold' }],
    ['status done', { status: 'done' }, { status: 'done' }],
    ['status dropped', { status: 'dropped' }, { status: 'dropped' }],
    ['status active', { status: 'active' }, { status: 'active' }],
  ];

  for (const [description, args, expectedChange] of changeCases) {
    test(`${description}: only that field changes, the response equals a fresh read, and neighbours are untouched`, async () => {
      const { subject, sibling } = await makeSubject();
      const updated = await leavingFixtureUntouched(() => call<ProjectDetail>('omnifocus_update_project', { id: subject.id, ...args }));
      assert.deepEqual(projectFacts(updated), { ...projectFacts(subject), ...expectedChange });
      assert.deepEqual(await getProject(updated), updated);
      assert.deepEqual(await getProject(sibling), sibling);
    });
  }

  test('each status puts the project in exactly its own status list', async () => {
    const { subject } = await makeSubject();
    for (const status of ['onHold', 'done', 'dropped', 'active']) {
      await call('omnifocus_update_project', { id: subject.id, status });
      for (const listed of ['active', 'onHold', 'done', 'dropped']) {
        assert.equal((await projectIdsIn({ status: listed })).includes(subject.id), listed === status, `${status} listed under ${listed}`);
      }
    }
  });

  const types = ['parallel', 'sequential', 'singleActions'];
  for (const from of types) {
    for (const to of types) {
      test(`type ${from} to ${to}`, async () => {
        const { subject, sibling } = await buildScene<{ subject: ProjectDetail; sibling: ProjectDetail }>([
          aProject('subject', { type: from, note: 'stays' }),
          aProject('sibling', { type: from }),
        ]);
        assert.deepEqual([subject.type, sibling.type, subject.note], [from, from, 'stays']);
        const updated = await call<ProjectDetail>('omnifocus_update_project', { id: subject.id, type: to });
        assert.deepEqual(projectFacts(updated), { ...projectFacts(subject), type: to });
        assert.deepEqual(await getProject(updated), updated);
        assert.equal((await listProjects()).find((project) => project.id === subject.id)?.type, to);
        assert.deepEqual(await getProject(sibling), sibling);
      });
    }
  }

  test('folderId moves the project between folders and to the top level, visible in folderPath', async () => {
    const { subject, sibling } = await makeSubject();
    const { folder, nestedFolder } = session.fixture;
    const nestedPath = `${folder.name} / ${nestedFolder.name}`;
    const expectPath = async (path: string | null) => {
      assert.equal((await getProject(subject)).folderPath, path);
      assert.equal((await listProjects()).find((project) => project.id === subject.id)?.folderPath, path);
    };
    const moves: [string | null, string | null][] = [
      [nestedFolder.id, nestedPath],
      [folder.id, folder.name],
      [null, null],
      [folder.id, folder.name],
    ];
    for (const [folderId, path] of moves) {
      const updated = await leavingFixtureUntouched(() => call<ProjectDetail>('omnifocus_update_project', { id: subject.id, folderId }));
      assert.equal(updated.folderPath, path);
      assert.deepEqual(projectFacts(updated), { ...projectFacts(subject), folderPath: path });
      await expectPath(path);
      assert.deepEqual(await getProject(sibling), sibling);
    }
  });

  test('moving to the folder the project is already in changes nothing', async () => {
    const { subject } = await makeSubject();
    assert.deepEqual(await call<ProjectDetail>('omnifocus_update_project', { id: subject.id, folderId: session.fixture.folder.id }), subject);
  });

  test('an unknown folder, or an id that is not a folder, fails naming the id and changes nothing', async () => {
    const { subject } = await makeSubject();
    await expectError('omnifocus_update_project', { id: subject.id, name: HALF_DONE, folderId: 'no-such-folder' }, /Folder not found: no-such-folder/);
    await expectError('omnifocus_update_project', { id: subject.id, folderId: session.fixture.projects.main.id }, /Folder not found/);
    assert.deepEqual(await getProject(subject), subject);
  });

  test('every field at once', async () => {
    const { subject } = await makeSubject();
    const updated = await call<ProjectDetail>('omnifocus_update_project', {
      id: subject.id,
      name: ALL_AT_ONCE,
      note: 'all note',
      status: 'onHold',
      type: 'singleActions',
      folderId: null,
      dueDate: null,
      deferDate: '2046-01-01T00:00:00Z',
    });
    assert.deepEqual(projectFacts(updated), {
      ...projectFacts(subject),
      name: ALL_AT_ONCE,
      note: 'all note',
      status: 'onHold',
      type: 'singleActions',
      folderPath: null,
      dueDate: null,
      deferDate: '2046-01-01T00:00:00.000Z',
    });
    assert.deepEqual(await getProject(updated), updated);
  });

  test('unknown ids fail naming the id, and a task id is not a project id', async () => {
    const task = await newTask();
    await expectError('omnifocus_update_project', { id: 'no-such-project', name: HALF_DONE }, /Project not found: no-such-project/);
    await expectError('omnifocus_update_project', { id: task.id, name: HALF_DONE }, new RegExp(`Project not found: ${task.id}`));
    await assertTaskUnchanged(task);
  });

  test('the command itself rejects an empty change, changing nothing', async () => {
    const { subject } = await makeSubject();
    await assert.rejects(runGtdCommand('updateProject', { id: subject.id }), /at least one field/);
    assert.deepEqual(await getProject(subject), subject);
  });

  describe('markReviewed', () => {
    const PAST = '2020-01-01T00:00:00.000Z';
    const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY_MS;

    const markReviewedAndMeasure = async (id: string) => {
      const startedAt = Date.now();
      const reviewed = await call<ProjectDetail>('omnifocus_update_project', { id, markReviewed: true });
      return { reviewed, startedAt, finishedAt: Date.now() };
    };

    test('a due project leaves the review-due list, is stamped reviewed now and gets a next review a default interval ahead', async () => {
      const { reviewPast, reviewFuture } = session.fixture.projects;
      assert.ok((await projectIdsIn({ reviewDue: true })).includes(reviewPast.id));
      const before = await getProject(reviewPast);
      assert.equal(before.nextReviewDate, session.fixture.pastDate);

      const { reviewed, startedAt, finishedAt } = await leavingFixtureUntouched(() => markReviewedAndMeasure(reviewPast.id), [reviewPast]);

      assert.ok(!(await projectIdsIn({ reviewDue: true })).includes(reviewPast.id));
      assert.ok(Date.parse(reviewed.nextReviewDate ?? '') > finishedAt, 'next review is in the future');
      assert.ok(Date.parse(reviewed.lastReviewDate ?? '') >= startedAt - 2000 && Date.parse(reviewed.lastReviewDate ?? '') <= finishedAt + 2000);
      const interval = daysBetween(reviewed.lastReviewDate ?? '', reviewed.nextReviewDate ?? '');
      assert.ok(interval > 5.9 && interval < 7.1, `one week ahead, got ${interval} days`);
      assert.deepEqual(projectFacts(reviewed), { ...projectFacts(before), nextReviewDate: reviewed.nextReviewDate, lastReviewDate: reviewed.lastReviewDate });
      assert.deepEqual(await getProject(reviewPast), reviewed);
      assert.equal((await getProject(reviewFuture)).nextReviewDate, session.fixture.farFutureDate);
    });

    test('the next review date follows the project\'s own interval, in days and in months', async () => {
      for (const [unit, steps, minDays, maxDays] of [
        ['days', 10, 8.9, 10.1],
        ['months', 2, 57, 63],
      ] as const) {
        const project = await newProject();
        await runProgramInOmniFocus(setReviewScheduleRunInsideOmniFocus, project.id, TEST_FIXTURE_MARKER, unit, steps, PAST);
        assert.ok((await projectIdsIn({ reviewDue: true })).includes(project.id));
        const { reviewed } = await markReviewedAndMeasure(project.id);
        const interval = daysBetween(reviewed.lastReviewDate ?? '', reviewed.nextReviewDate ?? '');
        assert.ok(interval > minDays && interval < maxDays, `${steps} ${unit} ahead, got ${interval} days`);
        assert.ok(!(await projectIdsIn({ reviewDue: true })).includes(project.id));
      }
    });

    test('it can be combined with another change in one call', async () => {
      const project = await newProject();
      await runProgramInOmniFocus(setReviewScheduleRunInsideOmniFocus, project.id, TEST_FIXTURE_MARKER, 'weeks', 1, PAST);
      const updated = await call<ProjectDetail>('omnifocus_update_project', { id: project.id, markReviewed: true, note: 'reviewed and noted' });
      assert.equal(updated.note, 'reviewed and noted');
      assert.ok(Date.parse(updated.nextReviewDate ?? '') > Date.now());
      assert.ok(!(await projectIdsIn({ reviewDue: true })).includes(project.id));
    });

    test('without markReviewed the review dates are untouched', async () => {
      const project = await newProject();
      const renamed = await call<ProjectDetail>('omnifocus_update_project', { id: project.id, name: RENAMED_ONLY });
      assert.equal(renamed.nextReviewDate, project.nextReviewDate);
      assert.equal(renamed.lastReviewDate, project.lastReviewDate);
    });
  });
});

describe('omnifocus_create_folder and omnifocus_update_folder', () => {
  test('create at the top level: path is the name', async () => {
    const created = await leavingFixtureUntouched(() => newFolder());
    assert.equal(created.path, created.name);
    assert.deepEqual(await getFolder(created), created);
    assert.deepEqual((await call<FolderRow[]>('omnifocus_list_folders')).find((row) => row.id === created.id), created);
  });

  test('create inside a folder, three levels deep: path runs from the top', async () => {
    const top = await newFolder();
    const middle = await newFolder({ parentFolderId: top.id });
    const bottom = await newFolder({ parentFolderId: middle.id });
    assert.equal(middle.path, `${top.name} / ${middle.name}`);
    assert.equal(bottom.path, `${top.name} / ${middle.name} / ${bottom.name}`);
    assert.deepEqual(await getFolder(bottom), bottom);
  });

  test('an unknown parent fails naming the id and creates nothing', async () => {
    const before = await call<FolderRow[]>('omnifocus_list_folders');
    await expectError('omnifocus_create_folder', { name: label('never-created'), parentFolderId: 'no-such-folder' }, /Folder not found: no-such-folder/);
    assert.deepEqual(await call<FolderRow[]>('omnifocus_list_folders'), before);
  });

  test('rename changes the path of the folder, its subfolders and the projects inside, and nothing else', async () => {
    const top = await newFolder();
    const child = await newFolder({ parentFolderId: top.id });
    const unrelated = await newFolder();
    const project = await newProject({ folderId: child.id });
    const renamed = await leavingFixtureUntouched(() => call<FolderRow>('omnifocus_update_folder', { id: top.id, name: label(RENAMED) }));
    assert.equal(renamed.path, renamed.name);
    assert.notEqual(renamed.name, top.name);
    assert.deepEqual(await getFolder(renamed), renamed);
    assert.equal((await getFolder(child)).path, `${renamed.name} / ${child.name}`);
    assert.equal((await getProject(project)).folderPath, `${renamed.name} / ${child.name}`);
    assert.deepEqual(await getFolder(unrelated), unrelated);
  });

  test('parentFolderId moves a folder with its contents, and null returns it to the top level', async () => {
    const [source, target] = [await newFolder(), await newFolder()];
    const child = await newFolder({ parentFolderId: source.id });
    const project = await newProject({ folderId: child.id });
    const moved = await leavingFixtureUntouched(() => call<FolderRow>('omnifocus_update_folder', { id: source.id, parentFolderId: target.id }));
    assert.equal(moved.path, `${target.name} / ${source.name}`);
    assert.equal(moved.name, source.name);
    assert.deepEqual(await getFolder(moved), moved);
    assert.equal((await getFolder(child)).path, `${target.name} / ${source.name} / ${child.name}`);
    assert.equal((await getProject(project)).folderPath, `${target.name} / ${source.name} / ${child.name}`);
    assert.deepEqual(await getFolder(target), target);

    const back = await call<FolderRow>('omnifocus_update_folder', { id: source.id, parentFolderId: null });
    assert.equal(back.path, source.name);
    assert.equal((await getFolder(child)).path, `${source.name} / ${child.name}`);
  });

  test('a folder cannot move into itself, its child or its grandchild, and nothing changes', async () => {
    const top = await newFolder();
    const child = await newFolder({ parentFolderId: top.id });
    const grandchild = await newFolder({ parentFolderId: child.id });
    const before = [await getFolder(top), await getFolder(child), await getFolder(grandchild)];
    for (const target of [top, child, grandchild]) {
      await expectError(
        'omnifocus_update_folder',
        { id: top.id, name: label('half-done'), parentFolderId: target.id },
        new RegExp(`Cannot move folder ${top.id} into itself or one of its own subfolders: ${target.id}`),
      );
    }
    assert.deepEqual([await getFolder(top), await getFolder(child), await getFolder(grandchild)], before);
  });

  test('unknown ids fail naming the id and change nothing', async () => {
    const folder = await newFolder();
    await expectError('omnifocus_update_folder', { id: 'no-such-folder', name: HALF_DONE }, /Folder not found: no-such-folder/);
    await expectError('omnifocus_update_folder', { id: folder.id, name: HALF_DONE, parentFolderId: 'no-such-folder' }, /Folder not found: no-such-folder/);
    assert.deepEqual(await getFolder(folder), folder);
  });

  test('the command itself rejects an empty change, changing nothing', async () => {
    const folder = await newFolder();
    await assert.rejects(runGtdCommand('updateFolder', { id: folder.id }), /at least one field/);
    assert.deepEqual(await getFolder(folder), folder);
  });
});

describe('omnifocus_create_tag and omnifocus_update_tag', () => {
  test('create at the top level: active, no parent, no tasks', async () => {
    const created = await leavingFixtureUntouched(() => newTag());
    assert.deepEqual(created, { id: created.id, name: created.name, status: 'active', parentName: null, availableTaskCount: 0 });
    assert.deepEqual(await getTag(created), created);
    assert.deepEqual((await call<TagSummary[]>('omnifocus_list_tags')).find((row) => row.id === created.id), created);
  });

  test('create under a tag, two levels deep, reports the parent name', async () => {
    const parent = await newTag();
    const child = await newTag({ parentTagId: parent.id });
    const grandchild = await newTag({ parentTagId: child.id });
    assert.equal(child.parentName, parent.name);
    assert.equal(grandchild.parentName, child.name);
    assert.deepEqual(await getTag(grandchild), grandchild);
  });

  test('an unknown parent fails naming the id and creates nothing', async () => {
    const before = await call<TagSummary[]>('omnifocus_list_tags');
    await expectError('omnifocus_create_tag', { name: label('never-created'), parentTagId: 'no-such-tag' }, /Tag not found: no-such-tag/);
    assert.deepEqual(await call<TagSummary[]>('omnifocus_list_tags'), before);
  });

  test('rename changes only the name', async () => {
    const parent = await newTag();
    const tag = await newTag({ parentTagId: parent.id });
    const other = await newTag();
    const renamed = await leavingFixtureUntouched(() => call<TagSummary>('omnifocus_update_tag', { id: tag.id, name: label(RENAMED) }));
    assert.deepEqual(renamed, { ...tag, name: renamed.name });
    assert.notEqual(renamed.name, tag.name);
    assert.deepEqual(await getTag(renamed), renamed);
    assert.deepEqual(await getTag(other), other);
  });

  test('each status is stored, and a dropped tag is kept, not deleted', async () => {
    const tag = await newTag();
    const other = await newTag();
    const task = await newTask({ tagIds: [tag.id] });
    for (const status of ['onHold', 'dropped', 'active']) {
      const updated = await leavingFixtureUntouched(() => call<TagSummary>('omnifocus_update_tag', { id: tag.id, status }));
      assert.equal(updated.status, status);
      assert.deepEqual({ ...updated, status: 'x', availableTaskCount: 0 }, { ...tag, status: 'x', availableTaskCount: 0 });
      assert.deepEqual(await getTag(updated), updated);
      assert.equal((await call<TagSummary[]>('omnifocus_list_tags')).find((row) => row.id === tag.id)?.status, status);
      assert.deepEqual(await getTag(other), other);
    }
    assert.deepEqual((await getTask(task)).tagNames, [tag.name]);
  });

  test('parentTagId nests a tag, and null returns it to the top level', async () => {
    const [parent, tag] = [await newTag(), await newTag()];
    const nested = await leavingFixtureUntouched(() => call<TagSummary>('omnifocus_update_tag', { id: tag.id, parentTagId: parent.id }));
    assert.deepEqual(nested, { ...tag, parentName: parent.name });
    assert.deepEqual(await getTag(nested), nested);
    assert.deepEqual(await getTag(parent), parent);
    const top = await call<TagSummary>('omnifocus_update_tag', { id: tag.id, parentTagId: null });
    assert.deepEqual(top, tag);
  });

  test('a tag cannot move under itself, its child or its grandchild, and nothing changes', async () => {
    const top = await newTag();
    const child = await newTag({ parentTagId: top.id });
    const grandchild = await newTag({ parentTagId: child.id });
    const before = [await getTag(top), await getTag(child), await getTag(grandchild)];
    for (const target of [top, child, grandchild]) {
      await expectError(
        'omnifocus_update_tag',
        { id: top.id, name: label('half-done'), status: 'onHold', parentTagId: target.id },
        new RegExp(`Cannot move tag ${top.id} under itself or one of its own child tags: ${target.id}`),
      );
    }
    assert.deepEqual([await getTag(top), await getTag(child), await getTag(grandchild)], before);
  });

  test('every field at once', async () => {
    const [parent, tag] = [await newTag(), await newTag()];
    const updated = await call<TagSummary>('omnifocus_update_tag', { id: tag.id, name: label('all'), parentTagId: parent.id, status: 'onHold' });
    assert.deepEqual(updated, { ...tag, name: updated.name, parentName: parent.name, status: 'onHold' });
    assert.deepEqual(await getTag(updated), updated);
  });

  test('unknown ids fail naming the id and change nothing', async () => {
    const tag = await newTag();
    await expectError('omnifocus_update_tag', { id: 'no-such-tag', name: HALF_DONE }, /Tag not found: no-such-tag/);
    await expectError('omnifocus_update_tag', { id: tag.id, name: HALF_DONE, parentTagId: 'no-such-tag' }, /Tag not found: no-such-tag/);
    assert.deepEqual(await getTag(tag), tag);
  });

  test('the command itself rejects an empty change, changing nothing', async () => {
    const tag = await newTag();
    await assert.rejects(runGtdCommand('updateTag', { id: tag.id }), /at least one field/);
    assert.deepEqual(await getTag(tag), tag);
  });
});

describe('what the write tests left behind', () => {
  test('nothing outside the fixture was created or removed: unmarked tasks, projects, folders and tags are as they were', async () => {
    assert.equal(await countUnmarkedTasks(session.client), session.unmarkedTaskCountAtStart);
    assert.deepEqual(await runProgramInOmniFocus(countUnmarkedContainersRunInsideOmniFocus, TEST_FIXTURE_MARKER), unmarkedContainersAtStart);
  });

  test('the sweep removes folders nested in folders and tags nested in tags created through the tools', async () => {
    const outerFolder = await newFolder();
    await newFolder({ parentFolderId: outerFolder.id });
    const outerTag = await newTag();
    await newTag({ parentTagId: outerTag.id });
    const markedFolders = (await call<FolderRow[]>('omnifocus_list_folders')).filter((row) => row.name.startsWith(TEST_FIXTURE_MARKER)).length;
    const markedTags = (await call<TagSummary[]>('omnifocus_list_tags')).filter((row) => row.name.startsWith(TEST_FIXTURE_MARKER)).length;
    assert.ok(markedFolders >= 2 && markedTags >= 2);

    const { removed } = await call<{ removed: Record<string, number> }>('omnifocus_remove_test_fixtures');
    assert.equal(removed.folders, markedFolders);
    assert.equal(removed.tags, markedTags);
    assert.equal((await call<FolderRow[]>('omnifocus_list_folders')).filter((row) => row.name.startsWith(TEST_FIXTURE_MARKER)).length, 0);
    assert.equal((await call<TagSummary[]>('omnifocus_list_tags')).filter((row) => row.name.startsWith(TEST_FIXTURE_MARKER)).length, 0);
    assert.deepEqual((await listTasks({ search: TEST_FIXTURE_MARKER })).tasks, []);
    assert.deepEqual(await runProgramInOmniFocus(countUnmarkedContainersRunInsideOmniFocus, TEST_FIXTURE_MARKER), unmarkedContainersAtStart);
    assert.equal(await countUnmarkedTasks(session.client), session.unmarkedTaskCountAtStart);
  });
});
