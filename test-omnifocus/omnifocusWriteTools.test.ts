import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { runGtdCommand, runProgramInOmniFocus } from '../src/omnifocus/runInOmniFocus.ts';
import { TEST_FIXTURE_MARKER } from '../src/omnifocus/testFixtures.ts';
import { callTool } from '../test/support/mcpClient.ts';
import type { Ref } from './support/fixture.ts';
import { snapshotFixture } from './support/fixtureSnapshot.ts';
import type { FolderRow, ProjectDetail, ProjectSummary, TagSummary, TaskDetail, TaskSummary } from './support/omniFocusSession.ts';
import { callOk, countUnmarkedTasks, useOmniFocusSession } from './support/omniFocusSession.ts';
import type { SceneStep } from './support/scene.ts';
import { buildScene, createdAs } from './support/scene.ts';

interface ScriptReviewable {
  name: string;
  nextReviewDate: Date | null;
  reviewInterval: { steps: number; unit: string };
}

interface ReviewSchedule {
  id: string;
  unit: string;
  steps: number;
  nextReviewDate: string;
}

declare const Project: { byIdentifier(id: string): ScriptReviewable | null };
declare const flattenedProjects: { name: string }[];
declare const flattenedFolders: { name: string }[];
declare const flattenedTags: { name: string }[];

function setReviewSchedulesRunInsideOmniFocus(marker: string, schedules: ReviewSchedule[]) {
  for (const { id, unit, steps, nextReviewDate } of schedules) {
    const project = Project.byIdentifier(id);
    if (project === null || !project.name.startsWith(marker)) throw new Error(`Refusing to touch a project without the fixture marker: ${id}`);
    const interval = project.reviewInterval;
    interval.unit = unit;
    interval.steps = steps;
    project.reviewInterval = interval;
    project.nextReviewDate = new Date(nextReviewDate);
  }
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
const ALL_AT_ONCE = `${TEST_FIXTURE_MARKER}-all-at-once`;
const HALF_DONE = `${TEST_FIXTURE_MARKER}-half-done`;
const DAY_MS = 24 * 60 * 60 * 1000;
const ACTIVE_STATUSES = ['available', 'next'];
const isActive = (status: string | undefined) => ACTIVE_STATUSES.includes(status ?? '');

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
const aFolder = (as: string, args: Record<string, unknown> = {}): SceneStep => ({ as, create: 'Folder', args: { name: label('folder'), ...args } });
const aTag = (as: string, args: Record<string, unknown> = {}): SceneStep => ({ as, create: 'Tag', args: { name: label('tag'), ...args } });
const aTask = (as: string, args: Record<string, unknown> = {}): SceneStep => ({ as, create: 'Task', args: { name: label('task'), ...args } });

const getTask = (ref: { id: string }) => call<TaskDetail>('omnifocus_get_task', { id: ref.id });
const getProject = (ref: { id: string }) => call<ProjectDetail>('omnifocus_get_project', { id: ref.id });
const getFolder = (ref: { id: string }) => call<FolderRow>('omnifocus_get_folder', { id: ref.id });
const getTag = (ref: { id: string }) => call<TagSummary>('omnifocus_get_tag', { id: ref.id });
const listFolders = () => call<FolderRow[]>('omnifocus_list_folders');
const listTags = () => call<TagSummary[]>('omnifocus_list_tags');

const listTasks = (filter: Record<string, unknown>) =>
  call<{ total: number; tasks: TaskSummary[] }>('omnifocus_list_tasks', { availability: 'any', limit: 500, ...filter });
const taskIdsIn = async (filter: Record<string, unknown>) => (await listTasks(filter)).tasks.map((task) => task.id).sort();
const rowFor = <T extends { id: string }>(rows: T[], ref: { id: string }) => rows.find((row) => row.id === ref.id);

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

const summaryOf = (task: TaskDetail): TaskSummary => ({
  id: task.id,
  name: task.name,
  status: task.status,
  flagged: task.flagged,
  inInbox: task.inInbox,
  hasChildren: task.hasChildren,
  dueDate: task.dueDate,
  deferDate: task.deferDate,
  projectId: task.projectId,
  projectName: task.projectName,
  tagNames: task.tagNames,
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

const sortedNames = (...tags: { name: string }[]) => tags.map((tag) => tag.name).sort();

const fixtureState = (except: Ref[] = []) => snapshotFixture(session.fixture, except);

const leavingFixtureUntouched = async <T>(action: () => Promise<T>, except: Ref[] = []) => {
  const before = await fixtureState(except);
  const result = await action();
  assert.deepEqual(await fixtureState(except), before, 'neighbouring fixture objects changed');
  return result;
};

const watchFixtureNeighbours = (except: () => Ref[] = () => []) => {
  let atStart: unknown;
  before(async () => {
    atStart = await fixtureState(except());
  });
  return () =>
    test('leaves the neighbouring fixture objects untouched', async () => {
      assert.deepEqual(await fixtureState(except()), atStart, 'neighbouring fixture objects changed');
    });
};

const withoutStatus = <T extends { status: string }>({ status: _status, ...rest }: T) => rest;
const withoutStatusAndCount = <T extends { status: string; availableTaskCount: number }>({ status: _status, availableTaskCount: _count, ...rest }: T) => rest;

const assertTaskUnchanged = async (before: TaskDetail) => assert.deepEqual(withoutStatus(await getTask(before)), withoutStatus(before));

const assertResponseMatchesRead = async (response: TaskDetail) => assert.deepEqual(await getTask(response), response);

const countTasksNamed = async (name: string) => (await listTasks({ search: name })).total;

describe('the neighbour check used by these tests', () => {
  test('fails when a fixture object changes, and passes again once it is restored', async () => {
    const bystander = session.fixture.tasks.futureDue;
    const flagBystander = (flagged: boolean) => call('omnifocus_update_task', { id: bystander.id, flagged });
    await assert.rejects(
      leavingFixtureUntouched(() => flagBystander(true)),
      /neighbouring fixture objects changed/,
    );
    await flagBystander(false);
    await leavingFixtureUntouched(async () => undefined);
  });
});

describe('omnifocus_create_task', () => {
  const assertFixtureUntouched = watchFixtureNeighbours();
  let scene: { project: ProjectDetail; tagOne: TagSummary; tagTwo: TagSummary; parent: TaskDetail; sibling: TaskDetail; inboxParent: TaskDetail };

  before(async () => {
    scene = await buildScene([
      aProject('project'),
      aTag('tagOne'),
      aTag('tagTwo'),
      aTask('parent', { projectId: createdAs('project') }),
      aTask('sibling', { projectId: createdAs('project'), note: 'sibling note' }),
      aTask('inboxParent'),
    ]);
  });

  test('with only a name it is captured in the inbox with every other field empty', async () => {
    const name = label('captured');
    const created = await call<TaskDetail>('omnifocus_create_task', { name });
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
    assert.deepEqual(await taskIdsIn({ inbox: true, search: name }), [created.id]);
  });

  test('every optional field is stored exactly as given, and the task is listed under its tags and its project', async () => {
    const { project, tagOne, tagTwo, sibling } = scene;
    const created = await newTask({
      note: 'a note for later',
      flagged: true,
      dueDate: DUE_INPUT,
      deferDate: DEFER_INPUT,
      estimatedMinutes: 45,
      tagIds: [tagOne.id, tagTwo.id],
      projectId: project.id,
    });
    assert.deepEqual(taskFacts(created), {
      name: created.name,
      note: 'a note for later',
      flagged: true,
      dueDate: DUE_READ,
      deferDate: DEFER_READ,
      estimatedMinutes: 45,
      tagNames: sortedNames(tagOne, tagTwo),
      projectId: project.id,
      parentTaskId: null,
      inInbox: false,
    });
    assert.equal(created.projectName, project.name);
    assert.equal(created.status, 'blocked');
    await assertResponseMatchesRead(created);
    assert.deepEqual(
      await taskIdsIn({ tagId: tagTwo.id, flagged: true, projectId: project.id }),
      [created.id],
      'listed under its tag, as flagged, in its project',
    );
    await assertTaskUnchanged(sibling);
  });

  test("parentTaskId makes a subtask in the parent's project, and under an inbox task it stays in the inbox", async () => {
    const { project, parent, inboxParent } = scene;
    const child = await newTask({ parentTaskId: parent.id });
    const inboxChild = await newTask({ parentTaskId: inboxParent.id });
    assert.deepEqual([child.parentTaskId, child.projectId, child.inInbox], [parent.id, project.id, false], 'subtask of a project task');
    assert.deepEqual([inboxChild.parentTaskId, inboxChild.projectId], [inboxParent.id, null], 'subtask of an inbox task');
    const parentAfter = await getTask(parent);
    assert.equal(parentAfter.hasChildren, true);
    assert.deepEqual(
      parentAfter.children.map((row) => row.id),
      [child.id],
    );
  });

  test('rejected calls name the id and create nothing', async () => {
    const { project, parent } = scene;
    const name = label('never-created');
    await expectError('omnifocus_create_task', { name, projectId: 'no-such-project' }, /Project not found: no-such-project/);
    await expectError('omnifocus_create_task', { name, parentTaskId: 'no-such-task' }, /Task not found: no-such-task/);
    await expectError('omnifocus_create_task', { name, projectId: project.id, tagIds: ['no-such-tag'] }, /Tag not found: no-such-tag/);
    await expectError('omnifocus_create_task', { name, projectId: project.id, flagged: true, tagIds: ['no-such-tag'] }, /Tag not found/);
    await expectError('omnifocus_create_task', { name, parentTaskId: project.id }, new RegExp(`Task not found: ${project.id}`));
    await assert.rejects(runGtdCommand('createTask', { name, projectId: project.id, parentTaskId: parent.id }), /either projectId or parentTaskId, not both/);
    assert.equal(await countTasksNamed(name), 0, 'a rejected call created a task');
  });

  assertFixtureUntouched();
});

describe('omnifocus_update_task', () => {
  const assertFixtureUntouched = watchFixtureNeighbours();
  const original = {
    note: 'original note',
    flagged: true,
    dueDate: DUE_INPUT,
    deferDate: DEFER_INPUT,
    estimatedMinutes: 30,
  };
  let scene: {
    project: ProjectDetail;
    tagA: TagSummary;
    tagB: TagSummary;
    tagC: TagSummary;
    everyField: TaskDetail;
    oneField: TaskDetail;
    clearable: TaskDetail;
    tagged: TaskDetail;
    rejected: TaskDetail;
    sibling: TaskDetail;
  };

  before(async () => {
    const seeded = { projectId: createdAs('project'), tagIds: [createdAs('tagA')], ...original };
    scene = await buildScene([
      aProject('project'),
      aTag('tagA'),
      aTag('tagB'),
      aTag('tagC'),
      aTask('everyField', seeded),
      aTask('oneField', seeded),
      aTask('clearable', seeded),
      aTask('tagged', seeded),
      aTask('rejected', seeded),
      aTask('sibling', { ...seeded, note: 'sibling note' }),
    ]);
    assert.deepEqual(taskFacts(scene.everyField), {
      name: scene.everyField.name,
      note: 'original note',
      flagged: true,
      dueDate: DUE_READ,
      deferDate: DEFER_READ,
      estimatedMinutes: 30,
      tagNames: [scene.tagA.name],
      projectId: scene.project.id,
      parentTaskId: null,
      inInbox: false,
    });
    assert.equal(scene.clearable.status, 'blocked');
  });

  test('every settable field at once: the response equals a fresh read, a sibling is untouched, and repeating the call changes nothing', async () => {
    const { everyField, sibling, tagA, tagB } = scene;
    const changes = {
      id: everyField.id,
      name: ALL_AT_ONCE,
      note: 'all note',
      flagged: false,
      dueDate: '2043-02-03T04:05:06Z',
      deferDate: '2042-01-01T00:00:00Z',
      estimatedMinutes: 5,
      addTagIds: [tagB.id],
      removeTagIds: [tagA.id],
    };
    const updated = await call<TaskDetail>('omnifocus_update_task', changes);
    assert.deepEqual(taskFacts(updated), {
      ...taskFacts(everyField),
      name: ALL_AT_ONCE,
      note: 'all note',
      flagged: false,
      dueDate: '2043-02-03T04:05:06.000Z',
      deferDate: '2042-01-01T00:00:00.000Z',
      estimatedMinutes: 5,
      tagNames: [tagB.name],
    });
    await assertResponseMatchesRead(updated);
    await assertTaskUnchanged(sibling);
    assert.deepEqual(await call<TaskDetail>('omnifocus_update_task', changes), updated, 'after repeating the identical call');
  });

  test('changing one field leaves every other field as it was', async () => {
    const { oneField } = scene;
    const updated = await call<TaskDetail>('omnifocus_update_task', { id: oneField.id, note: 'only the note' });
    assert.deepEqual(taskFacts(updated), { ...taskFacts(oneField), note: 'only the note' });
  });

  test('null clears the due date, the defer date and the estimate, and an empty note clears the note, all in one call', async () => {
    const { clearable } = scene;
    const updated = await call<TaskDetail>('omnifocus_update_task', { id: clearable.id, dueDate: null, deferDate: null, estimatedMinutes: null, note: '' });
    assert.deepEqual(
      taskFacts(updated),
      { ...taskFacts(clearable), note: '', dueDate: null, deferDate: null, estimatedMinutes: null },
      'after clearing with null',
    );
    assert.ok(isActive(updated.status), `clearing the defer date makes the blocked task active, got ${updated.status}`);
  });

  test('tags are added and removed, whether or not they are present, one case after another on one task', async () => {
    const { tagged, tagA, tagB, tagC } = scene;
    const cases: [string, Record<string, unknown>, string[]][] = [
      ['adding a tag keeps the existing one', { addTagIds: [tagB.id] }, sortedNames(tagA, tagB)],
      ['adding a tag that is already present', { addTagIds: [tagB.id] }, sortedNames(tagA, tagB)],
      ['removing a tag that is not present', { removeTagIds: [tagC.id] }, sortedNames(tagA, tagB)],
      ['removing a tag', { removeTagIds: [tagA.id] }, sortedNames(tagB)],
      ['adding one tag and removing another in one call', { addTagIds: [tagC.id], removeTagIds: [tagB.id] }, sortedNames(tagC)],
    ];
    for (const [description, args, tagNames] of cases) {
      const updated = await call<TaskDetail>('omnifocus_update_task', { id: tagged.id, ...args });
      assert.deepEqual(taskFacts(updated), { ...taskFacts(tagged), tagNames }, `after ${description}`);
    }
  });

  test('rejected calls name the id and change nothing, even when other fields were valid', async () => {
    const { rejected, project, tagA } = scene;
    await expectError('omnifocus_update_task', { id: 'no-such-task', name: HALF_DONE }, /Task not found: no-such-task/);
    await expectError('omnifocus_update_task', { id: project.id, name: HALF_DONE }, new RegExp(`Task not found: ${project.id}`));
    await expectError('omnifocus_update_task', { id: rejected.id, name: HALF_DONE, flagged: false, addTagIds: ['no-such-tag'] }, /Tag not found: no-such-tag/);
    await expectError('omnifocus_update_task', { id: rejected.id, name: HALF_DONE, removeTagIds: [tagA.id, 'no-such-tag'] }, /Tag not found: no-such-tag/);
    await assert.rejects(runGtdCommand('updateTask', { id: rejected.id }), /at least one field/);
    await assert.rejects(
      runGtdCommand('updateTask', { id: rejected.id, name: HALF_DONE, addTagIds: [tagA.id], removeTagIds: [tagA.id] }),
      /Cannot add and remove the same tag/,
    );
    await assertTaskUnchanged(rejected);
    assert.deepEqual(projectFacts(await getProject(project)), projectFacts(project), 'the project passed as a task id');
  });

  assertFixtureUntouched();
});

describe('omnifocus_complete_task, omnifocus_drop_task and omnifocus_reopen_task', () => {
  const assertFixtureUntouched = watchFixtureNeighbours();
  let scene: { project: ProjectDetail; completed: TaskDetail; dropped: TaskDetail; both: TaskDetail; sibling: TaskDetail };

  before(async () => {
    scene = await buildScene([
      aProject('project'),
      aTask('completed', { projectId: createdAs('project'), flagged: true }),
      aTask('dropped', { projectId: createdAs('project'), flagged: true }),
      aTask('both', { projectId: createdAs('project'), flagged: true }),
      aTask('sibling', { projectId: createdAs('project') }),
    ]);
  });

  const statusesInProject = async (project: ProjectDetail, ...tasks: TaskDetail[]) => {
    const rows = (await listTasks({ projectId: project.id })).tasks;
    return tasks.map((task) => rowFor(rows, task)?.status);
  };

  test('complete marks only that task completed, and completing again changes nothing; reopen returns it to active', async () => {
    const { project, completed, sibling } = scene;
    const done = await call<TaskDetail>('omnifocus_complete_task', { id: completed.id });
    assert.equal(done.status, 'completed');
    assert.equal(typeof done.completionDate, 'string');
    assert.deepEqual(taskFacts(done), taskFacts(completed));
    await assertResponseMatchesRead(done);
    const [completedStatus, siblingStatus] = await statusesInProject(project, completed, sibling);
    assert.equal(completedStatus, 'completed', 'after completing');
    assert.ok(isActive(siblingStatus), `the sibling after completing, got ${siblingStatus}`);
    const again = await call<TaskDetail>('omnifocus_complete_task', { id: completed.id });
    assert.equal(again.status, 'completed');
    assert.deepEqual(taskFacts(again), taskFacts(done), 'after completing twice');

    const reopened = await call<TaskDetail>('omnifocus_reopen_task', { id: completed.id });
    assert.ok(isActive(reopened.status), reopened.status);
    assert.equal(reopened.completionDate, null);
    assert.deepEqual(taskFacts(reopened), taskFacts(completed));
    await assertResponseMatchesRead(reopened);
    const statuses = await statusesInProject(project, completed, sibling);
    assert.ok(isActive(statuses[0]), `after reopening, got ${statuses[0]}`);
    assert.ok(isActive(statuses[1]), `the sibling after reopening, got ${statuses[1]}`);
    await assertTaskUnchanged(sibling);
  });

  test('drop marks only that task dropped and keeps it readable, and dropping again changes nothing; reopen returns it to active', async () => {
    const { project, dropped, sibling } = scene;
    const gone = await call<TaskDetail>('omnifocus_drop_task', { id: dropped.id });
    assert.equal(gone.status, 'dropped');
    assert.deepEqual(taskFacts(gone), taskFacts(dropped));
    await assertResponseMatchesRead(gone);
    const [droppedStatus, siblingStatus] = await statusesInProject(project, dropped, sibling);
    assert.equal(droppedStatus, 'dropped', 'after dropping');
    assert.ok(isActive(siblingStatus), `the sibling after dropping, got ${siblingStatus}`);
    const again = await call<TaskDetail>('omnifocus_drop_task', { id: dropped.id });
    assert.equal(again.status, 'dropped');
    assert.deepEqual(taskFacts(again), taskFacts(gone), 'after dropping twice');

    const reopened = await call<TaskDetail>('omnifocus_reopen_task', { id: dropped.id });
    assert.ok(isActive(reopened.status), reopened.status);
    assert.deepEqual(taskFacts(reopened), taskFacts(dropped));
    const statuses = await statusesInProject(project, dropped, sibling);
    assert.ok(isActive(statuses[0]), `after reopening, got ${statuses[0]}`);
  });

  test('reopening restores a task that was completed and then dropped, and reopening an active task changes nothing', async () => {
    const { both } = scene;
    await call('omnifocus_complete_task', { id: both.id });
    await call('omnifocus_drop_task', { id: both.id });
    const reopened = await call<TaskDetail>('omnifocus_reopen_task', { id: both.id });
    assert.ok(isActive(reopened.status), reopened.status);
    assert.equal(reopened.completionDate, null);
    assert.deepEqual(taskFacts(reopened), taskFacts(both));
    const reopenedAgain = await call<TaskDetail>('omnifocus_reopen_task', { id: both.id });
    assert.deepEqual(reopenedAgain, reopened, 'after reopening an active task');
  });

  test('unknown ids fail naming the id, and a project id is not a task id', async () => {
    const { project } = scene;
    for (const tool of ['omnifocus_complete_task', 'omnifocus_drop_task', 'omnifocus_reopen_task']) {
      await expectError(tool, { id: 'no-such-task' }, /Task not found: no-such-task/);
      await expectError(tool, { id: project.id }, new RegExp(`Task not found: ${project.id}`));
    }
    assert.deepEqual(projectFacts(await getProject(project)), projectFacts(project));
  });

  assertFixtureUntouched();
});

describe('omnifocus_move_task', () => {
  const assertFixtureUntouched = watchFixtureNeighbours();
  let stem: string;
  let scene: {
    from: ProjectDetail;
    to: ProjectDetail;
    subject: TaskDetail;
    child: TaskDetail;
    sibling: TaskDetail;
    parent: TaskDetail;
    top: TaskDetail;
    middle: TaskDetail;
    bottom: TaskDetail;
  };

  before(async () => {
    stem = label('move scene');
    const inFrom = { projectId: createdAs('from') };
    scene = await buildScene([
      aProject('from'),
      aProject('to'),
      aTag('tag'),
      aTask('subject', {
        name: `${stem} subject`,
        projectId: createdAs('from'),
        note: 'keep me',
        flagged: true,
        dueDate: DUE_INPUT,
        estimatedMinutes: 15,
        tagIds: [createdAs('tag')],
      }),
      aTask('child', { name: `${stem} child`, parentTaskId: createdAs('subject') }),
      aTask('sibling', { name: `${stem} sibling`, ...inFrom }),
      aTask('parent', { name: `${stem} parent`, ...inFrom }),
      aTask('top', { name: `${stem} top`, ...inFrom }),
      aTask('middle', { name: `${stem} middle`, parentTaskId: createdAs('top') }),
      aTask('bottom', { name: `${stem} bottom`, parentTaskId: createdAs('middle') }),
    ]);
  });

  const move = (id: string, destination: Record<string, unknown>) => call<TaskDetail>('omnifocus_move_task', { id, ...destination });
  const assertUnchangedInList = (row: TaskSummary | undefined, task: TaskDetail, message: string) => {
    assert.ok(row !== undefined, message);
    assert.deepEqual(withoutStatus(row), withoutStatus(summaryOf(task)), message);
  };
  const rowsInScene = async () => (await listTasks({ search: stem })).tasks;

  test('a task moves project to project, under a parent task, to the inbox and back into a project, and only its location changes', async () => {
    const { from, to, subject, child, sibling, parent } = scene;
    const facts = taskFacts(subject);

    const inOtherProject = await move(subject.id, { projectId: to.id });
    assert.deepEqual(taskFacts(inOtherProject), { ...facts, projectId: to.id }, 'after moving to another project');
    await assertResponseMatchesRead(inOtherProject);
    const rowsAfterProjectMove = await rowsInScene();
    assert.equal(rowFor(rowsAfterProjectMove, subject)?.projectId, to.id);
    assert.equal(rowFor(rowsAfterProjectMove, child)?.projectId, to.id, 'the subtask moves with its parent');
    assertUnchangedInList(rowFor(rowsAfterProjectMove, sibling), sibling, 'the sibling after the project move');

    const underParent = await move(subject.id, { parentTaskId: parent.id });
    assert.deepEqual(taskFacts(underParent), { ...facts, projectId: from.id, parentTaskId: parent.id }, 'after moving under a parent task');
    assert.deepEqual(
      (await getTask(parent)).children.map((row) => row.id),
      [subject.id],
    );

    const inInbox = await move(subject.id, { inbox: true });
    assert.deepEqual(taskFacts(inInbox), { ...facts, projectId: null, parentTaskId: null, inInbox: true }, 'after moving to the inbox');
    const rowsAfterInboxMove = await rowsInScene();
    assert.equal(rowFor(rowsAfterInboxMove, subject)?.inInbox, true, 'listed in the inbox');
    assert.equal(rowFor(rowsAfterInboxMove, parent)?.hasChildren, false, 'the former parent is childless');
    assertUnchangedInList(rowFor(rowsAfterInboxMove, sibling), sibling, 'the sibling after the inbox move');

    const backInProject = await move(subject.id, { projectId: to.id });
    assert.deepEqual(taskFacts(backInProject), { ...facts, projectId: to.id, inInbox: false }, 'after moving from the inbox into a project');
    const movedAgain = await move(subject.id, { projectId: to.id });
    assert.deepEqual(withoutStatus(movedAgain), withoutStatus(backInProject), 'after moving to where it already is');
  });

  test('a task cannot move under itself, its child or its grandchild, and nothing changes', async () => {
    const { top, middle, bottom } = scene;
    for (const target of [top, middle, bottom]) {
      await expectError(
        'omnifocus_move_task',
        { id: top.id, parentTaskId: target.id },
        new RegExp(`Cannot move task ${top.id} under itself or one of its own subtasks: ${target.id}`),
      );
    }
    await expectError('omnifocus_move_task', { id: middle.id, parentTaskId: bottom.id }, /Cannot move task/);
    const rows = await rowsInScene();
    for (const task of [top, middle, bottom]) assertUnchangedInList(rowFor(rows, task), task, `${task.name} after the rejected moves`);
  });

  test('rejected calls name the id and leave the task where it was', async () => {
    const { to, sibling } = scene;
    await expectError('omnifocus_move_task', { id: 'no-such-task', inbox: true }, /Task not found: no-such-task/);
    await expectError('omnifocus_move_task', { id: sibling.id, projectId: 'no-such-project' }, /Project not found: no-such-project/);
    await expectError('omnifocus_move_task', { id: sibling.id, parentTaskId: 'no-such-task' }, /Task not found: no-such-task/);
    await assert.rejects(runGtdCommand('moveTask', { id: sibling.id }), /exactly one destination/);
    await assert.rejects(runGtdCommand('moveTask', { id: sibling.id, projectId: to.id, inbox: true }), /exactly one destination/);
    await assert.rejects(runGtdCommand('moveTask', { id: sibling.id, projectId: to.id, parentTaskId: sibling.id }), /exactly one destination/);
    await assertTaskUnchanged(sibling);
  });

  assertFixtureUntouched();
});

describe('omnifocus_create_project', () => {
  const assertFixtureUntouched = watchFixtureNeighbours();

  test('with only a name it is a top-level, active, parallel project with nothing set, and the project list shows it', async () => {
    const created = await newProject();
    assert.deepEqual(
      [created.folderPath, created.status, created.type, created.note, created.dueDate, created.deferDate, created.remainingTaskCount],
      [null, 'active', 'parallel', '', null, null, 0],
    );
    assert.deepEqual(await getProject(created), created);
    assert.ok((await projectIdsIn({ status: 'active' })).includes(created.id));
  });

  test('every optional field is stored as given, in a folder and in a nested folder, and the project list shows folder and type', async () => {
    const { folder, nestedFolder } = session.fixture;
    const full = await newProject({ note: 'why this exists', folderId: folder.id, type: 'sequential', dueDate: PROJECT_DUE_INPUT, deferDate: DEFER_INPUT });
    const nested = await newProject({ folderId: nestedFolder.id, type: 'singleActions' });
    assert.deepEqual(
      [full.note, full.folderPath, full.type, full.dueDate, full.deferDate],
      ['why this exists', folder.name, 'sequential', PROJECT_DUE_READ, DEFER_READ],
    );
    assert.deepEqual([nested.folderPath, nested.type], [`${folder.name} / ${nestedFolder.name}`, 'singleActions']);
    const listed = await listProjects();
    assert.deepEqual([rowFor(listed, full)?.folderPath, rowFor(listed, full)?.type], [folder.name, 'sequential']);
    assert.deepEqual([rowFor(listed, nested)?.folderPath, rowFor(listed, nested)?.type], [nested.folderPath, 'singleActions']);
  });

  test('an unknown folder, or an id that is not a folder, fails naming the id and creates nothing', async () => {
    const name = label('never-created');
    await expectError('omnifocus_create_project', { name, folderId: 'no-such-folder' }, /Folder not found: no-such-folder/);
    await expectError('omnifocus_create_project', { name, folderId: session.fixture.projects.main.id }, /Folder not found/);
    assert.deepEqual(
      (await listProjects()).filter((project) => project.name === name),
      [],
    );
  });

  assertFixtureUntouched();
});

describe('omnifocus_update_project', () => {
  const assertFixtureUntouched = watchFixtureNeighbours(() => [session.fixture.projects.reviewPast]);
  const original = { note: 'original', type: 'sequential', dueDate: PROJECT_DUE_INPUT, deferDate: DEFER_INPUT };
  let scene: {
    everyField: ProjectDetail;
    sibling: ProjectDetail;
    oneField: ProjectDetail;
    clearable: ProjectDetail;
    chained: ProjectDetail;
    rejected: ProjectDetail;
    reviewDays: ProjectDetail;
    reviewMonths: ProjectDetail;
    bystander: TaskDetail;
  };

  before(async () => {
    const { folder } = session.fixture;
    scene = await buildScene([
      aProject('everyField', { ...original, folderId: folder.id }),
      aProject('sibling', { ...original, folderId: folder.id }),
      aProject('oneField', original),
      aProject('clearable', { ...original, folderId: folder.id }),
      aProject('chained'),
      aProject('rejected', original),
      aProject('reviewDays'),
      aProject('reviewMonths'),
      aTask('bystander'),
    ]);
    assert.deepEqual(
      [scene.everyField.note, scene.everyField.type, scene.everyField.folderPath, scene.everyField.dueDate, scene.everyField.deferDate],
      ['original', 'sequential', folder.name, PROJECT_DUE_READ, DEFER_READ],
    );
    assert.equal(scene.chained.type, 'parallel');
  });

  const update = (id: string, changes: Record<string, unknown>) => call<ProjectDetail>('omnifocus_update_project', { id, ...changes });

  test('every settable field at once: the response equals a fresh read, a sibling is untouched, and repeating the call changes nothing', async () => {
    const { everyField, sibling } = scene;
    const { folder, nestedFolder } = session.fixture;
    const changes = {
      name: ALL_AT_ONCE,
      note: 'all note',
      status: 'onHold',
      type: 'singleActions',
      folderId: nestedFolder.id,
      dueDate: '2047-03-04T05:06:07Z',
      deferDate: '2046-01-01T00:00:00Z',
    };
    const updated = await update(everyField.id, changes);
    assert.deepEqual(projectFacts(updated), {
      ...projectFacts(everyField),
      name: ALL_AT_ONCE,
      note: 'all note',
      status: 'onHold',
      type: 'singleActions',
      folderPath: `${folder.name} / ${nestedFolder.name}`,
      dueDate: '2047-03-04T05:06:07.000Z',
      deferDate: '2046-01-01T00:00:00.000Z',
    });
    assert.deepEqual(await getProject(updated), updated);
    assert.deepEqual(await getProject(sibling), sibling);
    assert.deepEqual(await update(everyField.id, changes), updated, 'after repeating the identical call');
  });

  test('changing one field, the folder, leaves every other field as it was', async () => {
    const { oneField } = scene;
    const updated = await update(oneField.id, { folderId: session.fixture.folder.id });
    assert.deepEqual(projectFacts(updated), { ...projectFacts(oneField), folderPath: session.fixture.folder.name });
  });

  test('null clears the due date, the defer date and the folder, and an empty note clears the note, all in one call', async () => {
    const { clearable } = scene;
    const updated = await update(clearable.id, { dueDate: null, deferDate: null, folderId: null, note: '' });
    assert.deepEqual(
      projectFacts(updated),
      { ...projectFacts(clearable), note: '', dueDate: null, deferDate: null, folderPath: null },
      'after clearing with null',
    );
  });

  test('each type and each status is applied once on one project, every type transition is walked, and the status lists follow', async () => {
    const { chained } = scene;
    const otherStatusThan = (status: string) => (status === 'active' ? 'dropped' : 'active');
    const steps: [string, string, string | null][] = [
      ['sequential', 'parallel to sequential', 'onHold'],
      ['singleActions', 'sequential to singleActions', 'done'],
      ['parallel', 'singleActions to parallel', 'dropped'],
      ['singleActions', 'parallel to singleActions', 'active'],
      ['sequential', 'singleActions to sequential', null],
      ['parallel', 'sequential to parallel', null],
    ];
    let expected = projectFacts(chained);
    for (const [type, description, status] of steps) {
      expected = { ...expected, type, status: status ?? expected.status };
      const updated = await update(chained.id, status === null ? { type } : { type, status });
      assert.deepEqual(projectFacts(updated), expected, `after ${description}${status === null ? '' : ` and status ${status}`}`);
      if (status === null) continue;
      assert.ok((await projectIdsIn({ status })).includes(chained.id), `listed under ${status}`);
      assert.ok(!(await projectIdsIn({ status: otherStatusThan(status) })).includes(chained.id), `not listed under ${otherStatusThan(status)} once ${status}`);
    }
  });

  test("markReviewed takes projects off the review-due list and sets the next review by each project's own interval", async () => {
    const { reviewPast } = session.fixture.projects;
    const { reviewDays, reviewMonths } = scene;
    const PAST = '2020-01-01T00:00:00.000Z';
    const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY_MS;
    await runProgramInOmniFocus(setReviewSchedulesRunInsideOmniFocus, TEST_FIXTURE_MARKER, [
      { id: reviewDays.id, unit: 'days', steps: 10, nextReviewDate: PAST },
      { id: reviewMonths.id, unit: 'months', steps: 2, nextReviewDate: PAST },
    ]);
    const dueBefore = await projectIdsIn({ reviewDue: true });
    for (const project of [reviewPast, reviewDays, reviewMonths]) assert.ok(dueBefore.includes(project.id), `${project.name} is due before`);
    const pastBefore = await getProject(reviewPast);
    assert.equal(pastBefore.nextReviewDate, session.fixture.pastDate);

    const startedAt = Date.now();
    const reviewedDefault = await update(reviewPast.id, { markReviewed: true });
    const reviewedDays = await update(reviewDays.id, { markReviewed: true, note: 'reviewed and noted' });
    const reviewedMonths = await update(reviewMonths.id, { markReviewed: true });
    const finishedAt = Date.now();

    assert.deepEqual(
      projectFacts(reviewedDefault),
      { ...projectFacts(pastBefore), nextReviewDate: reviewedDefault.nextReviewDate, lastReviewDate: reviewedDefault.lastReviewDate },
      'only the review dates change',
    );
    assert.equal(reviewedDays.note, 'reviewed and noted', 'combined with another change');
    const reviewed: [string, ProjectDetail, number, number][] = [
      ['the default interval', reviewedDefault, 5.9, 7.1],
      ['10 days', reviewedDays, 8.9, 10.1],
      ['2 months', reviewedMonths, 57, 63],
    ];
    for (const [description, project, minDays, maxDays] of reviewed) {
      const lastReviewed = Date.parse(project.lastReviewDate ?? '');
      assert.ok(lastReviewed >= startedAt - 2000 && lastReviewed <= finishedAt + 2000, `${description}: stamped reviewed now`);
      assert.ok(Date.parse(project.nextReviewDate ?? '') > finishedAt, `${description}: next review is in the future`);
      const interval = daysBetween(project.lastReviewDate ?? '', project.nextReviewDate ?? '');
      assert.ok(interval > minDays && interval < maxDays, `${description}: got ${interval} days`);
    }
    const dueAfter = await projectIdsIn({ reviewDue: true });
    for (const project of [reviewPast, reviewDays, reviewMonths]) assert.ok(!dueAfter.includes(project.id), `${project.name} is not due after`);
  });

  test('rejected calls name the id and change nothing', async () => {
    const { rejected, bystander } = scene;
    await expectError('omnifocus_update_project', { id: rejected.id, name: HALF_DONE, folderId: 'no-such-folder' }, /Folder not found: no-such-folder/);
    await expectError('omnifocus_update_project', { id: rejected.id, folderId: session.fixture.projects.main.id }, /Folder not found/);
    await expectError('omnifocus_update_project', { id: 'no-such-project', name: HALF_DONE }, /Project not found: no-such-project/);
    await expectError('omnifocus_update_project', { id: bystander.id, name: HALF_DONE }, new RegExp(`Project not found: ${bystander.id}`));
    await assert.rejects(runGtdCommand('updateProject', { id: rejected.id }), /at least one field/);
    assert.deepEqual(await getProject(rejected), rejected);
    await assertTaskUnchanged(bystander);
  });

  assertFixtureUntouched();
});

describe('omnifocus_create_folder and omnifocus_update_folder', () => {
  const assertFixtureUntouched = watchFixtureNeighbours();
  let scene: {
    root: FolderRow;
    target: FolderRow;
    everyField: FolderRow;
    inner: FolderRow;
    unrelated: FolderRow;
    inside: ProjectDetail;
    oneField: FolderRow;
    mover: FolderRow;
    moverInner: FolderRow;
    top: FolderRow;
    middle: FolderRow;
    bottom: FolderRow;
  };

  before(async () => {
    scene = await buildScene([
      aFolder('root'),
      aFolder('target', { parentFolderId: createdAs('root') }),
      aFolder('everyField'),
      aFolder('inner', { parentFolderId: createdAs('everyField') }),
      aFolder('unrelated'),
      aProject('inside', { folderId: createdAs('inner') }),
      aFolder('oneField'),
      aFolder('mover', { parentFolderId: createdAs('target') }),
      aFolder('moverInner', { parentFolderId: createdAs('mover') }),
      aFolder('top'),
      aFolder('middle', { parentFolderId: createdAs('top') }),
      aFolder('bottom', { parentFolderId: createdAs('middle') }),
    ]);
  });

  test("create: a top-level folder's path is its name, a nested folder's path runs from the top, and the folder list shows it", async () => {
    const top = await newFolder();
    const middle = await newFolder({ parentFolderId: top.id });
    const bottom = await newFolder({ parentFolderId: middle.id });
    assert.equal(top.path, top.name);
    assert.equal(middle.path, `${top.name} / ${middle.name}`);
    assert.equal(bottom.path, `${top.name} / ${middle.name} / ${bottom.name}`);
    assert.deepEqual(await getFolder(bottom), bottom);
    assert.deepEqual(rowFor(await listFolders(), top), top);
  });

  test('update, every field at once: the folder is renamed and moved into a nested folder with its contents, and repeating the call changes nothing', async () => {
    const { root, target, everyField, inner, unrelated, inside } = scene;
    const renamed = label('renamed');
    const changes = { id: everyField.id, name: renamed, parentFolderId: target.id };
    const movedPath = `${root.name} / ${target.name} / ${renamed}`;
    const updated = await call<FolderRow>('omnifocus_update_folder', changes);
    assert.deepEqual(updated, { id: everyField.id, name: renamed, path: movedPath });
    assert.deepEqual(await getFolder(updated), updated);
    const rows = await listFolders();
    assert.deepEqual(rowFor(rows, inner)?.path, `${movedPath} / ${inner.name}`, 'the subfolder after the move');
    assert.deepEqual(rowFor(rows, target), target, 'the new parent');
    assert.deepEqual(rowFor(rows, unrelated), unrelated, 'an unrelated folder');
    assert.equal((await getProject(inside)).folderPath, `${movedPath} / ${inner.name}`, 'the project inside');
    assert.deepEqual(await call<FolderRow>('omnifocus_update_folder', changes), updated, 'after repeating the identical call');
  });

  test('update, one field: renaming changes the name and nothing else', async () => {
    const { oneField } = scene;
    const renamed = label('renamed alone');
    const updated = await call<FolderRow>('omnifocus_update_folder', { id: oneField.id, name: renamed });
    assert.deepEqual(updated, { id: oneField.id, name: renamed, path: renamed });
  });

  test('update: null returns a folder and its contents to the top level', async () => {
    const { mover, moverInner } = scene;
    const updated = await call<FolderRow>('omnifocus_update_folder', { id: mover.id, parentFolderId: null });
    assert.deepEqual(updated, { id: mover.id, name: mover.name, path: mover.name });
    assert.equal(rowFor(await listFolders(), moverInner)?.path, `${mover.name} / ${moverInner.name}`);
  });

  test('rejected calls name the id and change nothing: unknown ids, and a folder cannot move into itself, its child or its grandchild', async () => {
    const { unrelated, top, middle, bottom } = scene;
    const never = label('never-created');
    const before = await listFolders();
    await expectError('omnifocus_create_folder', { name: never, parentFolderId: 'no-such-folder' }, /Folder not found: no-such-folder/);
    await expectError('omnifocus_update_folder', { id: 'no-such-folder', name: HALF_DONE }, /Folder not found: no-such-folder/);
    await expectError('omnifocus_update_folder', { id: unrelated.id, name: HALF_DONE, parentFolderId: 'no-such-folder' }, /Folder not found: no-such-folder/);
    for (const target of [top, middle, bottom]) {
      await expectError(
        'omnifocus_update_folder',
        { id: top.id, name: HALF_DONE, parentFolderId: target.id },
        new RegExp(`Cannot move folder ${top.id} into itself or one of its own subfolders: ${target.id}`),
      );
    }
    await assert.rejects(runGtdCommand('updateFolder', { id: unrelated.id }), /at least one field/);
    assert.deepEqual(await listFolders(), before);
  });

  assertFixtureUntouched();
});

describe('omnifocus_create_tag and omnifocus_update_tag', () => {
  const assertFixtureUntouched = watchFixtureNeighbours();
  let scene: {
    parent: TagSummary;
    everyField: TagSummary;
    sibling: TagSummary;
    oneField: TagSummary;
    lifecycle: TagSummary;
    tagged: TaskDetail;
    mover: TagSummary;
    top: TagSummary;
    middle: TagSummary;
    bottom: TagSummary;
  };

  before(async () => {
    scene = await buildScene([
      aTag('parent'),
      aTag('everyField'),
      aTag('sibling'),
      aTag('oneField', { parentTagId: createdAs('parent') }),
      aTag('lifecycle'),
      aTask('tagged', { tagIds: [createdAs('lifecycle')] }),
      aTag('mover'),
      aTag('top'),
      aTag('middle', { parentTagId: createdAs('top') }),
      aTag('bottom', { parentTagId: createdAs('middle') }),
    ]);
  });

  test('create: a top-level tag is active with no parent and no tasks, nested tags report their parent, and the tag list shows it', async () => {
    const top = await newTag();
    const child = await newTag({ parentTagId: top.id });
    const grandchild = await newTag({ parentTagId: child.id });
    assert.deepEqual(top, { id: top.id, name: top.name, status: 'active', parentName: null, availableTaskCount: 0 });
    assert.equal(child.parentName, top.name);
    assert.equal(grandchild.parentName, child.name);
    assert.deepEqual(await getTag(grandchild), grandchild);
    assert.deepEqual(rowFor(await listTags(), top), top);
  });

  test('update, every field at once: renamed, nested under a parent and put on hold in one call, a sibling untouched, repeating changes nothing', async () => {
    const { parent, everyField, sibling } = scene;
    const changes = { id: everyField.id, name: label('all'), parentTagId: parent.id, status: 'onHold' };
    const updated = await call<TagSummary>('omnifocus_update_tag', changes);
    assert.deepEqual(updated, { ...everyField, name: changes.name, parentName: parent.name, status: 'onHold' });
    assert.deepEqual(await getTag(updated), updated);
    assert.deepEqual(await getTag(sibling), sibling);
    assert.deepEqual(await call<TagSummary>('omnifocus_update_tag', changes), updated, 'after repeating the identical call');
  });

  test('update, one field: renaming changes the name and nothing else', async () => {
    const { oneField } = scene;
    const name = label('renamed alone');
    assert.deepEqual(await call<TagSummary>('omnifocus_update_tag', { id: oneField.id, name }), { ...oneField, name });
  });

  test('each status is stored one after another, and a dropped tag is kept on its task, not deleted', async () => {
    const { lifecycle, tagged } = scene;
    for (const status of ['onHold', 'dropped', 'active']) {
      const updated = await call<TagSummary>('omnifocus_update_tag', { id: lifecycle.id, status });
      assert.equal(updated.status, status);
      assert.deepEqual(withoutStatusAndCount(updated), withoutStatusAndCount(lifecycle), `after status ${status}`);
      if (status === 'dropped') assert.equal(rowFor(await listTags(), lifecycle)?.status, 'dropped', 'the tag list shows the dropped tag');
    }
    assert.deepEqual((await getTask(tagged)).tagNames, [lifecycle.name]);
  });

  test('parentTagId nests a tag, and null returns it to the top level', async () => {
    const { mover, parent } = scene;
    const nested = await call<TagSummary>('omnifocus_update_tag', { id: mover.id, parentTagId: parent.id });
    assert.deepEqual(nested, { ...mover, parentName: parent.name }, 'after nesting');
    assert.deepEqual(await call<TagSummary>('omnifocus_update_tag', { id: mover.id, parentTagId: null }), mover, 'after moving to the top level');
  });

  test('rejected calls name the id and change nothing: unknown ids, and a tag cannot move under itself, its child or its grandchild', async () => {
    const { sibling, top, middle, bottom } = scene;
    const never = label('never-created');
    const before = await listTags();
    await expectError('omnifocus_create_tag', { name: never, parentTagId: 'no-such-tag' }, /Tag not found: no-such-tag/);
    await expectError('omnifocus_update_tag', { id: 'no-such-tag', name: HALF_DONE }, /Tag not found: no-such-tag/);
    await expectError('omnifocus_update_tag', { id: sibling.id, name: HALF_DONE, parentTagId: 'no-such-tag' }, /Tag not found: no-such-tag/);
    for (const target of [top, middle, bottom]) {
      await expectError(
        'omnifocus_update_tag',
        { id: top.id, name: HALF_DONE, status: 'onHold', parentTagId: target.id },
        new RegExp(`Cannot move tag ${top.id} under itself or one of its own child tags: ${target.id}`),
      );
    }
    await assert.rejects(runGtdCommand('updateTag', { id: sibling.id }), /at least one field/);
    assert.deepEqual(await listTags(), before);
  });

  assertFixtureUntouched();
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
