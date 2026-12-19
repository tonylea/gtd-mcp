import assert from 'node:assert/strict';
import { gtdCommandsRunInsideOmniFocus } from '../../src/omnifocus/gtdCommands.ts';
import { gtdQueriesRunInsideOmniFocus } from '../../src/omnifocus/gtdQueries.ts';
import { runProgramInOmniFocus } from '../../src/omnifocus/runInOmniFocus.ts';
import { TEST_FIXTURE_MARKER } from '../../src/omnifocus/testFixtures.ts';

export interface SceneRef {
  createdAs: string;
}

export interface SceneStep {
  as: string;
  create: 'Task' | 'Project' | 'Folder' | 'Tag';
  args: { name: string } & Record<string, unknown>;
}

export const createdAs = (name: string): SceneRef => ({ createdAs: name });

function buildSceneRunInsideOmniFocus(commandsSource: string, queriesSource: string, steps: SceneStep[]) {
  type Members = Record<string, (args: unknown) => unknown>;
  const instantiate = (programSource: string) => ((0, eval)(`(${programSource})`) as () => Members)();
  const commands = instantiate(commandsSource);
  const queries = instantiate(queriesSource);
  const ids: Record<string, string> = {};

  const idCreatedAs = (name: string) => {
    const id = ids[name];
    if (id === undefined) throw new Error(`Scene step refers to "${name}" before it is created`);
    return id;
  };
  const isSceneRef = (value: unknown): value is SceneRef => typeof value === 'object' && value !== null && 'createdAs' in value;
  const resolve = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(resolve);
    return isSceneRef(value) ? idCreatedAs(value.createdAs) : value;
  };
  const resolveAll = (args: Record<string, unknown>) => {
    const resolved: Record<string, unknown> = {};
    for (const key of Object.keys(args)) resolved[key] = resolve(args[key]);
    return resolved;
  };

  for (const step of steps) ids[step.as] = commands[`create${step.create}`]!(resolveAll(step.args)) as string;

  const scene: Record<string, unknown> = {};
  for (const step of steps) scene[step.as] = queries[`get${step.create}`]!({ id: idCreatedAs(step.as) });
  return scene;
}

export function buildScene<Scene>(steps: SceneStep[]): Promise<Scene> {
  for (const step of steps) assert.ok(step.args.name.startsWith(TEST_FIXTURE_MARKER), `scene object without the fixture marker: ${step.args.name}`);
  return runProgramInOmniFocus(
    buildSceneRunInsideOmniFocus,
    gtdCommandsRunInsideOmniFocus.toString(),
    gtdQueriesRunInsideOmniFocus.toString(),
    steps,
  ) as Promise<Scene>;
}
