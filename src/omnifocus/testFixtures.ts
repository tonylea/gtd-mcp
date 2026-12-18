import type { OmniFolder, OmniProject, OmniTag, OmniTask } from './omniAutomation.ts';
import { runProgramInOmniFocus } from './runInOmniFocus.ts';

declare const flattenedTasks: OmniTask[];
declare const flattenedProjects: OmniProject[];
declare const flattenedTags: OmniTag[];
declare const flattenedFolders: OmniFolder[];
declare function deleteObject(object: { name: string }): void;

export const TEST_FIXTURE_MARKER = 'omnifocus-mcp-fixture';
const SHORTEST_SAFE_MARKER_LENGTH = 12;

function removeMarkedObjectsRunInsideOmniFocus(marker: string, shortestSafeMarkerLength: number) {
  if (marker.length < shortestSafeMarkerLength) throw new Error(`Refusing to sweep with the marker "${marker}": too short to be safe`);

  const isMarked = (object: { name: string }) => object.name.startsWith(marker);
  const markedKinds = {
    folders: () => flattenedFolders.filter(isMarked),
    projects: () => flattenedProjects.filter(isMarked),
    tasks: () => flattenedTasks.filter((task) => task.project === null && isMarked(task)),
    tags: () => flattenedTags.filter(isMarked),
  };
  const countMarked = () => ({
    folders: markedKinds.folders().length,
    projects: markedKinds.projects().length,
    tasks: markedKinds.tasks().length,
    tags: markedKinds.tags().length,
  });

  const deleteMarked = (object: { name: string }) => {
    if (!isMarked(object)) throw new Error(`Refusing to delete an object without the fixture marker: ${object.name}`);
    deleteObject(object);
  };
  const deleteUntilNoneRemain = (findMarked: () => { name: string }[]) => {
    for (let found = findMarked(); found.length > 0; found = findMarked()) deleteMarked(found[0]!);
  };

  const removed = countMarked();
  deleteUntilNoneRemain(markedKinds.folders);
  deleteUntilNoneRemain(markedKinds.projects);
  deleteUntilNoneRemain(markedKinds.tasks);
  deleteUntilNoneRemain(markedKinds.tags);

  const remaining = countMarked();
  if (Object.values(remaining).some((count) => count > 0)) {
    throw new Error(`Fixture objects remain in OmniFocus after cleanup: ${JSON.stringify(remaining)}`);
  }
  return { removed };
}

export const removeTestFixtures = () =>
  runProgramInOmniFocus(removeMarkedObjectsRunInsideOmniFocus, TEST_FIXTURE_MARKER, SHORTEST_SAFE_MARKER_LENGTH);
