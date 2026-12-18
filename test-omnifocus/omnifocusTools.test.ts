import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { callTool } from '../test/support/mcpClient.ts';
import { removeTestFixtures } from '../src/omnifocus/testFixtures.ts';
import type { Fixture, Ref } from './support/fixture.ts';
import { callOk as callOkWith, useOmniFocusSession } from './support/omniFocusSession.ts';
import type { FolderRow, ProjectDetail, ProjectSummary, TagSummary, TaskDetail, TaskSummary } from './support/omniFocusSession.ts';

const HOSTILE_ID = 'x"\'`${process.exit(1)}\\\n</script>é\u{1F600}';
const BETWEEN_DUE_DATES = '2050-01-01T00:00:00Z';
const AFTER_DUE_DATES = '2100-01-01T00:00:00Z';

const session = useOmniFocusSession();

const callOk = <T>(name: string, args: Record<string, unknown> = {}) => callOkWith<T>(session.client, name, args);

const listFixtureTasks = (filter: Record<string, unknown> = {}) =>
  callOk<{ total: number; tasks: TaskSummary[] }>('omnifocus_list_tasks', {
    availability: 'any',
    search: session.fixture.prefix,
    limit: 500,
    ...filter,
  });

const fixtureTaskNames = async (filter: Record<string, unknown> = {}) => sortedNames((await listFixtureTasks(filter)).tasks);

const fixtureProjects = async (filter: Record<string, unknown>) => {
  const { projects } = await callOk<{ projects: ProjectSummary[] }>('omnifocus_list_projects', { limit: 500, ...filter });
  return projects.filter((project) => project.name.startsWith(session.fixture.prefix));
};

const sortedNames = (rows: { name: string }[]) => rows.map((row) => row.name).sort();
const namesOf = (...refs: Ref[]) => refs.map((ref) => ref.name).sort();

const taskRefs = () => session.fixture.tasks;
const everyTask = () => Object.values(taskRefs());
const allTaskNamesExcept = (...excluded: Ref[]) =>
  namesOf(...everyTask().filter((task) => !excluded.some((other) => other.id === task.id)));

describe('omnifocus_list_tasks availability', () => {
  test('any returns every fixture task', async () => {
    assert.deepEqual(await fixtureTaskNames(), namesOf(...everyTask()));
  });

  test('available returns exactly the actionable tasks', async () => {
    const t = taskRefs();
    assert.deepEqual(
      await fixtureTaskNames({ availability: 'available' }),
      namesOf(t.inbox, t.flaggedOverdueNoted, t.futureDue, t.subOne, t.subTwo),
    );
  });

  test('default availability is available', async () => {
    const t = taskRefs();
    assert.deepEqual(
      await fixtureTaskNames({ availability: undefined }),
      namesOf(t.inbox, t.flaggedOverdueNoted, t.futureDue, t.subOne, t.subTwo),
    );
  });

  test('remaining adds blocked and deferred tasks but not completed or dropped', async () => {
    const t = taskRefs();
    assert.deepEqual(await fixtureTaskNames({ availability: 'remaining' }), allTaskNamesExcept(t.completed, t.dropped));
  });

  test('completed returns only the completed task', async () => {
    assert.deepEqual(await fixtureTaskNames({ availability: 'completed' }), namesOf(taskRefs().completed));
  });

  test('dropped returns only the dropped task', async () => {
    assert.deepEqual(await fixtureTaskNames({ availability: 'dropped' }), namesOf(taskRefs().dropped));
  });

  test('statuses are reported by their lowercase names', async () => {
    const { tasks } = await listFixtureTasks();
    const statusOf = (ref: Ref) => tasks.find((task) => task.id === ref.id)?.status;
    const t = taskRefs();
    assert.equal(statusOf(t.flaggedOverdueNoted), 'overdue');
    assert.equal(statusOf(t.subOne), 'available');
    assert.equal(statusOf(t.deferred), 'blocked');
    assert.equal(statusOf(t.completed), 'completed');
    assert.equal(statusOf(t.dropped), 'dropped');
  });

  test('a deferred task reports its defer date and an undeferred task reports none', async () => {
    const { tasks } = await listFixtureTasks();
    const deferDateOf = (ref: Ref) => tasks.find((task) => task.id === ref.id)?.deferDate;
    assert.equal(deferDateOf(taskRefs().deferred), session.fixture.farFutureDate);
    assert.equal(deferDateOf(taskRefs().futureDue), null);
  });
});

describe('omnifocus_list_tasks filters', () => {
  test('inbox true returns only the inbox task, with no project', async () => {
    const { tasks } = await listFixtureTasks({ inbox: true });
    assert.deepEqual(sortedNames(tasks), namesOf(taskRefs().inbox));
    assert.equal(tasks[0]?.inInbox, true);
    assert.equal(tasks[0]?.projectId, null);
  });

  test('inbox false returns every task filed in a project', async () => {
    assert.deepEqual(await fixtureTaskNames({ inbox: false }), allTaskNamesExcept(taskRefs().inbox));
  });

  test('flagged true returns only the flagged task', async () => {
    assert.deepEqual(await fixtureTaskNames({ flagged: true }), namesOf(taskRefs().flaggedOverdueNoted));
  });

  test('flagged false returns every unflagged task', async () => {
    assert.deepEqual(await fixtureTaskNames({ flagged: false }), allTaskNamesExcept(taskRefs().flaggedOverdueNoted));
  });

  test('tagId returns the tagged tasks, including completed ones when availability is any', async () => {
    const t = taskRefs();
    assert.deepEqual(await fixtureTaskNames({ tagId: session.fixture.tag.id }), namesOf(t.flaggedOverdueNoted, t.subOne, t.completed));
  });

  test('tagId combined with availability available leaves out the completed task', async () => {
    const t = taskRefs();
    assert.deepEqual(
      await fixtureTaskNames({ tagId: session.fixture.tag.id, availability: 'available' }),
      namesOf(t.flaggedOverdueNoted, t.subOne),
    );
  });

  test('projectId returns exactly that project\'s tasks', async () => {
    const t = taskRefs();
    assert.deepEqual(
      await fixtureTaskNames({ projectId: session.fixture.projects.main.id }),
      namesOf(t.flaggedOverdueNoted, t.futureDue, t.parent, t.subOne, t.subTwo, t.completed, t.dropped, t.deferred),
    );
    assert.deepEqual(await fixtureTaskNames({ projectId: session.fixture.projects.stalled.id }), namesOf(t.stalledProjectDeferred));
  });

  test('dueBefore between the two due dates returns only the earlier one', async () => {
    assert.deepEqual(await fixtureTaskNames({ dueBefore: BETWEEN_DUE_DATES }), namesOf(taskRefs().flaggedOverdueNoted));
  });

  test('dueBefore after both due dates returns both, and never undated tasks', async () => {
    const t = taskRefs();
    assert.deepEqual(await fixtureTaskNames({ dueBefore: AFTER_DUE_DATES }), namesOf(t.flaggedOverdueNoted, t.futureDue));
  });

  test('dueBefore combined with availability applies both', async () => {
    assert.deepEqual(await fixtureTaskNames({ dueBefore: AFTER_DUE_DATES, availability: 'completed' }), []);
  });
});

describe('omnifocus_list_tasks search', () => {
  test('matches by name', async () => {
    assert.deepEqual(await fixtureTaskNames({ search: `${session.fixture.prefix} sub one` }), namesOf(taskRefs().subOne));
  });

  test('matches by note phrase', async () => {
    assert.deepEqual(await fixtureTaskNames({ search: session.fixture.noteKeyword }), namesOf(taskRefs().flaggedOverdueNoted));
  });

  test('is case-insensitive for names and notes', async () => {
    assert.deepEqual(
      await fixtureTaskNames({ search: session.fixture.noteKeyword.toUpperCase() }),
      namesOf(taskRefs().flaggedOverdueNoted),
    );
    assert.deepEqual(await fixtureTaskNames({ search: `${session.fixture.prefix} SUB ONE`.toUpperCase() }), namesOf(taskRefs().subOne));
  });

  test('matching nothing returns an empty result with a zero total', async () => {
    const { total, tasks } = await listFixtureTasks({ search: `${session.fixture.prefix} matches-nothing-at-all` });
    assert.equal(total, 0);
    assert.deepEqual(tasks, []);
  });
});

describe('omnifocus_list_tasks limit', () => {
  test('returns exactly limit rows while total counts every match', async () => {
    const everything = await listFixtureTasks();
    assert.equal(everything.tasks.length, everyTask().length);
    const limited = await listFixtureTasks({ limit: 3 });
    assert.equal(limited.tasks.length, 3);
    assert.equal(limited.total, everything.total);
  });

  test('a limit above the match count returns every match', async () => {
    const { total, tasks } = await listFixtureTasks({ limit: 500 });
    assert.equal(tasks.length, total);
  });

  test('limit 1 returns a single row', async () => {
    const { total, tasks } = await listFixtureTasks({ limit: 1 });
    assert.equal(tasks.length, 1);
    assert.equal(total, everyTask().length);
  });
});

describe('omnifocus_list_tasks errors', () => {
  test('unknown project and tag ids are reported with the id', async () => {
    const project = await callTool(session.client, 'omnifocus_list_tasks', { projectId: 'nope-project' });
    assert.equal(project.isError, true);
    assert.match(project.text, /Project not found: nope-project/);
    const tag = await callTool(session.client, 'omnifocus_list_tasks', { tagId: 'nope-tag' });
    assert.equal(tag.isError, true);
    assert.match(tag.text, /Tag not found: nope-tag/);
  });
});

describe('omnifocus_get_task', () => {
  test('a parent task lists its subtasks as children', async () => {
    const t = taskRefs();
    const parent = await callOk<TaskDetail>('omnifocus_get_task', { id: t.parent.id });
    assert.equal(parent.id, t.parent.id);
    assert.equal(parent.name, t.parent.name);
    assert.equal(parent.hasChildren, true);
    assert.equal(parent.parentTaskId, null);
    assert.deepEqual(parent.children.map((child) => child.id).sort(), [t.subOne.id, t.subTwo.id].sort());
  });

  test('a subtask reports its parent task id', async () => {
    const t = taskRefs();
    const sub = await callOk<TaskDetail>('omnifocus_get_task', { id: t.subOne.id });
    assert.equal(sub.parentTaskId, t.parent.id);
    assert.equal(sub.hasChildren, false);
    assert.deepEqual(sub.children, []);
  });

  test('the noted task carries its note, tag, due date, estimate, flag and project', async () => {
    const noted = await callOk<TaskDetail>('omnifocus_get_task', { id: taskRefs().flaggedOverdueNoted.id });
    assert.ok(noted.note.includes(session.fixture.noteKeyword));
    assert.deepEqual(noted.tagNames, [session.fixture.tag.name]);
    assert.equal(noted.dueDate, session.fixture.pastDate);
    assert.equal(noted.estimatedMinutes, session.fixture.estimatedMinutes);
    assert.equal(noted.flagged, true);
    assert.equal(noted.status, 'overdue');
    assert.equal(noted.projectId, session.fixture.projects.main.id);
    assert.equal(noted.projectName, session.fixture.projects.main.name);
  });

  test('a completed task has a completion date and the inbox task has no project', async () => {
    const completed = await callOk<TaskDetail & { completionDate: string | null }>('omnifocus_get_task', { id: taskRefs().completed.id });
    assert.equal(typeof completed.completionDate, 'string');
    const inboxTask = await callOk<TaskDetail>('omnifocus_get_task', { id: taskRefs().inbox.id });
    assert.equal(inboxTask.inInbox, true);
    assert.equal(inboxTask.projectId, null);
  });

  test('an unknown id is an error naming the id', async () => {
    const { isError, text } = await callTool(session.client, 'omnifocus_get_task', { id: 'definitely-not-a-task' });
    assert.equal(isError, true);
    assert.match(text, /Task not found: definitely-not-a-task/);
  });

  test('hostile characters come back intact inside the error message', async () => {
    const { isError, text } = await callTool(session.client, 'omnifocus_get_task', { id: HOSTILE_ID });
    assert.equal(isError, true);
    assert.ok(text.includes(HOSTILE_ID), text);
  });
});

describe('omnifocus_list_projects', () => {
  const projectNames = (...keys: (keyof Fixture['projects'])[]) => namesOf(...keys.map((key) => session.fixture.projects[key]));

  test('status active returns the active fixture projects', async () => {
    assert.deepEqual(
      sortedNames(await fixtureProjects({ status: 'active' })),
      projectNames('main', 'stalled', 'reviewPast', 'reviewFuture'),
    );
  });

  test('default status is active', async () => {
    assert.deepEqual(
      sortedNames(await fixtureProjects({})),
      projectNames('main', 'stalled', 'reviewPast', 'reviewFuture'),
    );
  });

  test('status onHold, done and dropped each return only their project', async () => {
    assert.deepEqual(sortedNames(await fixtureProjects({ status: 'onHold' })), projectNames('onHold'));
    assert.deepEqual(sortedNames(await fixtureProjects({ status: 'done' })), projectNames('done'));
    assert.deepEqual(sortedNames(await fixtureProjects({ status: 'dropped' })), projectNames('dropped'));
  });

  test('status any returns every fixture project', async () => {
    assert.deepEqual(
      sortedNames(await fixtureProjects({ status: 'any' })),
      projectNames('main', 'stalled', 'onHold', 'dropped', 'done', 'reviewPast', 'reviewFuture'),
    );
  });

  test('stalled true returns active projects without an available task', async () => {
    assert.deepEqual(
      sortedNames(await fixtureProjects({ status: 'any', stalled: true })),
      projectNames('stalled', 'reviewPast', 'reviewFuture'),
    );
  });

  test('stalled false returns every project that is not stalled', async () => {
    assert.deepEqual(
      sortedNames(await fixtureProjects({ status: 'any', stalled: false })),
      projectNames('main', 'onHold', 'dropped', 'done'),
    );
  });

  test('reviewDue true keeps the past review and drops the future review', async () => {
    assert.deepEqual(sortedNames(await fixtureProjects({ status: 'any', reviewDue: true })), projectNames('reviewPast'));
  });

  test('summaries carry the folder path from the top, the review date and exact task counts', async () => {
    const projects = await fixtureProjects({ status: 'any' });
    const byId = (ref: Ref) => projects.find((project) => project.id === ref.id);
    assert.equal(byId(session.fixture.projects.main)?.folderPath, session.fixture.folder.name);
    assert.equal(byId(session.fixture.projects.reviewFuture)?.folderPath, `${session.fixture.folder.name} / ${session.fixture.nestedFolder.name}`);
    assert.equal(byId(session.fixture.projects.reviewPast)?.nextReviewDate, session.fixture.pastDate);
    assert.equal(byId(session.fixture.projects.reviewFuture)?.nextReviewDate, session.fixture.farFutureDate);
    const main = byId(session.fixture.projects.main);
    assert.equal(main?.remainingTaskCount, 6);
    assert.equal(main?.availableTaskCount, 4);
    const stalled = byId(session.fixture.projects.stalled);
    assert.equal(stalled?.remainingTaskCount, 1);
    assert.equal(stalled?.availableTaskCount, 0);
    assert.equal(byId(session.fixture.projects.reviewPast)?.remainingTaskCount, 0);
  });

  test('summaries report the project type as parallel, sequential or singleActions', async () => {
    const projects = await fixtureProjects({ status: 'any' });
    const typeOf = (ref: Ref) => projects.find((project) => project.id === ref.id)?.type;
    assert.equal(typeOf(session.fixture.projects.main), 'parallel');
    assert.equal(typeOf(session.fixture.projects.stalled), 'sequential');
    assert.equal(typeOf(session.fixture.projects.reviewFuture), 'singleActions');
  });

  test('limit caps the rows while total counts every match', async () => {
    const { total, projects } = await callOk<{ total: number; projects: ProjectSummary[] }>('omnifocus_list_projects', {
      status: 'any',
      limit: 1,
    });
    assert.equal(projects.length, 1);
    assert.ok(total >= fixtureProjectCount());
  });
});

const fixtureProjectCount = () => Object.keys(session.fixture.projects).length;

describe('omnifocus_list_tags', () => {
  test('contains the fixture tags with their parent and exact available task counts', async () => {
    const tags = await callOk<TagSummary[]>('omnifocus_list_tags');
    const fixtureTags = tags.filter((tag) => tag.name.startsWith(session.fixture.prefix)).sort((a, b) => a.name.localeCompare(b.name));
    assert.deepEqual(fixtureTags, [
      { id: session.fixture.childTag.id, name: session.fixture.childTag.name, status: 'active', parentName: session.fixture.tag.name, availableTaskCount: 0 },
      { id: session.fixture.tag.id, name: session.fixture.tag.name, status: 'active', parentName: null, availableTaskCount: 2 },
    ]);
  });
});

describe('omnifocus_list_folders', () => {
  test('reports each fixture folder with its id, name and path from the top', async () => {
    const folders = await callOk<FolderRow[]>('omnifocus_list_folders');
    const fixtureFolders = folders.filter((folder) => folder.name.startsWith(session.fixture.prefix)).sort((a, b) => a.name.localeCompare(b.name));
    const { folder, nestedFolder } = session.fixture;
    assert.deepEqual(fixtureFolders, [
      { id: folder.id, name: folder.name, path: folder.name },
      { id: nestedFolder.id, name: nestedFolder.name, path: `${folder.name} / ${nestedFolder.name}` },
    ]);
  });
});

describe('omnifocus_get_folder', () => {
  test('returns the same row as the folder list', async () => {
    const folders = await callOk<FolderRow[]>('omnifocus_list_folders');
    for (const ref of [session.fixture.folder, session.fixture.nestedFolder]) {
      assert.deepEqual(await callOk<FolderRow>('omnifocus_get_folder', { id: ref.id }), folders.find((folder) => folder.id === ref.id));
    }
  });

  test('an unknown id is an error naming the id', async () => {
    const { isError, text } = await callTool(session.client, 'omnifocus_get_folder', { id: 'nope-folder' });
    assert.equal(isError, true);
    assert.match(text, /Folder not found: nope-folder/);
  });
});

describe('omnifocus_get_tag', () => {
  test('returns the same row as the tag list, for a parent and a child tag', async () => {
    const tags = await callOk<TagSummary[]>('omnifocus_list_tags');
    for (const ref of [session.fixture.tag, session.fixture.childTag]) {
      assert.deepEqual(await callOk<TagSummary>('omnifocus_get_tag', { id: ref.id }), tags.find((tag) => tag.id === ref.id));
    }
  });

  test('an unknown id is an error naming the id', async () => {
    const { isError, text } = await callTool(session.client, 'omnifocus_get_tag', { id: 'nope-tag' });
    assert.equal(isError, true);
    assert.match(text, /Tag not found: nope-tag/);
  });
});

describe('omnifocus_get_project', () => {
  const getProject = (ref: Ref) => callOk<ProjectDetail>('omnifocus_get_project', { id: ref.id });

  test('returns the same summary as the project list, plus note, defer date and last review date', async () => {
    const projects = await fixtureProjects({ status: 'any' });
    for (const ref of Object.values(session.fixture.projects)) {
      const { note, deferDate, lastReviewDate, ...summary } = await getProject(ref);
      assert.deepEqual(summary, projects.find((project) => project.id === ref.id), ref.name);
      assert.equal(note, '');
      assert.equal(deferDate, null);
      assert.equal(typeof lastReviewDate, 'string');
    }
  });

  test('carries the exact folder path, review date and task counts of the project it names', async () => {
    const main = await getProject(session.fixture.projects.main);
    assert.equal(main.name, session.fixture.projects.main.name);
    assert.equal(main.folderPath, session.fixture.folder.name);
    assert.equal(main.remainingTaskCount, 6);
    assert.equal(main.availableTaskCount, 4);
    const reviewPast = await getProject(session.fixture.projects.reviewPast);
    assert.equal(reviewPast.nextReviewDate, session.fixture.pastDate);
    assert.equal((await getProject(session.fixture.projects.onHold)).status, 'onHold');
  });

  test('a task id is not a project id', async () => {
    const { isError, text } = await callTool(session.client, 'omnifocus_get_project', { id: session.fixture.tasks.parent.id });
    assert.equal(isError, true);
    assert.match(text, new RegExp(`Project not found: ${session.fixture.tasks.parent.id}`));
  });

  test('an unknown id is an error naming the id', async () => {
    const { isError, text } = await callTool(session.client, 'omnifocus_get_project', { id: 'definitely-not-a-project' });
    assert.equal(isError, true);
    assert.match(text, /Project not found: definitely-not-a-project/);
  });
});

describe('concurrency', () => {
  test('ten simultaneous calls each return the full, correct fixture task set', async () => {
    const expected = namesOf(...everyTask());
    const results = await Promise.all(Array.from({ length: 10 }, () => fixtureTaskNames()));
    assert.equal(results.length, 10);
    for (const names of results) assert.deepEqual(names, expected);
  });
});

describe('omnifocus_remove_test_fixtures, run last because it removes the fixture', () => {
  const countAllTasks = async () =>
    (await callOk<{ total: number }>('omnifocus_list_tasks', { availability: 'any', limit: 1 })).total;
  const noneRemoved = { folders: 0, projects: 0, tasks: 0, tags: 0 };

  test('removes every fixture object and nothing else', async () => {
    const tasksBefore = await countAllTasks();
    const { removed } = await callOk<{ removed: typeof noneRemoved }>('omnifocus_remove_test_fixtures');
    assert.deepEqual(removed, { folders: 2, projects: fixtureProjectCount(), tasks: everyTask().length, tags: 2 });
    assert.deepEqual(await fixtureTaskNames(), []);
    assert.deepEqual(await fixtureProjects({ status: 'any' }), []);
    assert.equal(await countAllTasks(), tasksBefore - everyTask().length);
  });

  test('finds nothing to remove when called again', async () => {
    const { removed } = await callOk<{ removed: typeof noneRemoved }>('omnifocus_remove_test_fixtures');
    assert.deepEqual(removed, noneRemoved);
  });
});
