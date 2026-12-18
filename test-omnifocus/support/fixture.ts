import { randomBytes } from 'node:crypto';
import { runProgramInOmniFocus } from '../../src/omnifocus/runInOmniFocus.ts';
import { removeTestFixtures, TEST_FIXTURE_MARKER } from '../../src/omnifocus/testFixtures.ts';

interface Named {
  name: string;
}

interface ScriptTask extends Named {
  id: { primaryKey: string };
  flagged: boolean;
  dueDate: Date | null;
  deferDate: Date | null;
  note: string;
  estimatedMinutes: number | null;
  project: unknown;
  markComplete(): void;
  drop(allOccurrences: boolean): void;
  addTag(tag: ScriptTag): void;
}

interface ScriptProject extends Named {
  id: { primaryKey: string };
  status: unknown;
  nextReviewDate: Date | null;
  sequential: boolean;
  containsSingletonActions: boolean;
}

interface ScriptTag extends Named {
  id: { primaryKey: string };
}

interface ScriptFolder extends Named {
  id: { primaryKey: string };
}

declare const inbox: { ending: unknown };
declare const Folder: new (name: string, parent?: ScriptFolder) => ScriptFolder;
declare const Project: (new (name: string, folder: ScriptFolder) => ScriptProject) & {
  Status: { OnHold: unknown; Done: unknown; Dropped: unknown };
};
declare const Task: new (name: string, container: unknown) => ScriptTask;
declare const Tag: new (name: string, parent?: ScriptTag) => ScriptTag;

export interface FixtureRequest {
  prefix: string;
  runId: string;
  pastDate: string;
  farFutureDate: string;
}

export interface Ref {
  id: string;
  name: string;
}

export interface Fixture {
  prefix: string;
  runId: string;
  noteKeyword: string;
  pastDate: string;
  farFutureDate: string;
  folder: Ref;
  nestedFolder: Ref;
  tag: Ref;
  childTag: Ref;
  estimatedMinutes: number;
  tasks: Record<
    | 'flaggedOverdueNoted'
    | 'futureDue'
    | 'parent'
    | 'subOne'
    | 'subTwo'
    | 'completed'
    | 'dropped'
    | 'deferred'
    | 'stalledProjectDeferred'
    | 'inbox',
    Ref
  >;
  projects: Record<'main' | 'stalled' | 'onHold' | 'dropped' | 'done' | 'reviewPast' | 'reviewFuture', Ref>;
}

const PAST_DATE = '2020-01-01T00:00:00.000Z';
const FAR_FUTURE_DATE = '2090-01-01T00:00:00.000Z';

function buildFixtureRunInsideOmniFocus(request: FixtureRequest) {
  const prefix = request.prefix;
  const noteKeyword = `quokka-${request.runId}`;

  const ref = (object: Named & { id: { primaryKey: string } }) => ({ id: object.id.primaryKey, name: object.name });
  const past = new Date(request.pastDate);
  const farFuture = new Date(request.farFutureDate);

  const folder = new Folder(`${prefix} folder`);
  const nestedFolder = new Folder(`${prefix} nested folder`, folder);
  const tag = new Tag(`${prefix} tag`);
  const childTag = new Tag(`${prefix} child tag`, tag);
  const estimatedMinutes = 25;
  const newProject = (label: string, parentFolder = folder) => new Project(`${prefix} ${label}`, parentFolder);
  const newTask = (label: string, container: unknown) => new Task(`${prefix} ${label}`, container);

  const main = newProject('main project');
  const flaggedOverdueNoted = newTask('flagged overdue noted', main);
  flaggedOverdueNoted.flagged = true;
  flaggedOverdueNoted.dueDate = past;
  flaggedOverdueNoted.note = `Distinctive phrase ${noteKeyword} for note search`;
  flaggedOverdueNoted.estimatedMinutes = estimatedMinutes;
  flaggedOverdueNoted.addTag(tag);
  const futureDue = newTask('unflagged future due', main);
  futureDue.dueDate = farFuture;
  const parent = newTask('parent', main);
  const subOne = newTask('sub one', parent);
  subOne.addTag(tag);
  const subTwo = newTask('sub two', parent);
  const completed = newTask('completed', main);
  completed.addTag(tag);
  completed.markComplete();
  const dropped = newTask('dropped', main);
  dropped.drop(false);
  const deferred = newTask('deferred', main);
  deferred.deferDate = farFuture;

  const stalled = newProject('stalled project');
  stalled.sequential = true;
  const stalledProjectDeferred = newTask('stalled project deferred', stalled);
  stalledProjectDeferred.deferDate = farFuture;

  const onHold = newProject('on hold project');
  onHold.status = Project.Status.OnHold;
  const droppedProject = newProject('dropped project');
  droppedProject.status = Project.Status.Dropped;
  const done = newProject('done project');
  done.status = Project.Status.Done;
  const reviewPast = newProject('review past project');
  reviewPast.nextReviewDate = past;
  const reviewFuture = newProject('review future project', nestedFolder);
  reviewFuture.nextReviewDate = farFuture;
  reviewFuture.containsSingletonActions = true;

  const inboxTask = newTask('inbox', inbox.ending);

  return {
    prefix,
    runId: request.runId,
    noteKeyword,
    pastDate: request.pastDate,
    farFutureDate: request.farFutureDate,
    folder: ref(folder),
    nestedFolder: ref(nestedFolder),
    tag: ref(tag),
    childTag: ref(childTag),
    estimatedMinutes,
    tasks: {
      flaggedOverdueNoted: ref(flaggedOverdueNoted),
      futureDue: ref(futureDue),
      parent: ref(parent),
      subOne: ref(subOne),
      subTwo: ref(subTwo),
      completed: ref(completed),
      dropped: ref(dropped),
      deferred: ref(deferred),
      stalledProjectDeferred: ref(stalledProjectDeferred),
      inbox: ref(inboxTask),
    },
    projects: {
      main: ref(main),
      stalled: ref(stalled),
      onHold: ref(onHold),
      dropped: ref(droppedProject),
      done: ref(done),
      reviewPast: ref(reviewPast),
      reviewFuture: ref(reviewFuture),
    },
  };
}

export async function createFixture(): Promise<Fixture> {
  await removeTestFixtures();
  const runId = randomBytes(4).toString('hex');
  return runProgramInOmniFocus(buildFixtureRunInsideOmniFocus, {
    prefix: `${TEST_FIXTURE_MARKER}-${runId}`,
    runId,
    pastDate: PAST_DATE,
    farFutureDate: FAR_FUTURE_DATE,
  });
}
