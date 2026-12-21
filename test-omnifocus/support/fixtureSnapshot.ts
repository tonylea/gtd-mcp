import type { OmniFolderClass, OmniIdentifier, OmniProjectClass, OmniTagClass, OmniTaskClass } from '../../src/omnifocus/omniAutomation.ts';
import { runProgramInOmniFocus } from '../../src/omnifocus/runInOmniFocus.ts';
import type { Fixture, Ref } from './fixture.ts';

declare const Task: OmniTaskClass;
declare const Project: OmniProjectClass;
declare const Tag: OmniTagClass;
declare const Folder: OmniFolderClass;

interface FixtureIds {
  tasks: string[];
  projects: string[];
  tags: string[];
  folders: string[];
}

function snapshotRunInsideOmniFocus(ids: FixtureIds) {
  const iso = (date: Date | null) => (date ? date.toISOString() : null);
  const idOf = (object: { id: OmniIdentifier } | null) => (object ? object.id.primaryKey : null);
  const stillThere = <T>(object: T | null, id: string): T => {
    if (object === null) throw new Error(`A fixture object is gone: ${id}`);
    return object;
  };

  return {
    tasks: ids.tasks.map((id) => {
      const task = stillThere(Task.byIdentifier(id), id);
      return {
        id,
        name: task.name,
        note: task.note,
        flagged: task.flagged,
        dueDate: iso(task.dueDate),
        deferDate: iso(task.deferDate),
        completionDate: iso(task.completionDate),
        active: task.active,
        estimatedMinutes: task.estimatedMinutes,
        inInbox: task.inInbox,
        parentId: idOf(task.parent),
        projectId: idOf(task.containingProject),
        tagIds: task.tags.map(idOf),
        childIds: task.children.map(idOf),
      };
    }),
    projects: ids.projects.map((id) => {
      const project = stillThere(Project.byIdentifier(id), id);
      return {
        id,
        name: project.name,
        note: project.note,
        status: String(project.status),
        sequential: project.sequential,
        singleActions: project.containsSingletonActions,
        folderId: idOf(project.parentFolder),
        dueDate: iso(project.dueDate),
        deferDate: iso(project.deferDate),
        nextReviewDate: iso(project.nextReviewDate),
        lastReviewDate: iso(project.lastReviewDate),
        taskIds: project.flattenedTasks.map(idOf),
      };
    }),
    tags: ids.tags.map((id) => {
      const tag = stillThere(Tag.byIdentifier(id), id);
      return { id, name: tag.name, status: String(tag.status), parentId: idOf(tag.parent), remainingTaskIds: tag.remainingTasks.map(idOf) };
    }),
    folders: ids.folders.map((id) => {
      const folder = stillThere(Folder.byIdentifier(id), id);
      return { id, name: folder.name, parentId: idOf(folder.parent) };
    }),
  };
}

export function snapshotFixture(fixture: Fixture, except: Ref[] = []) {
  const idsOf = (refs: Ref[]) => refs.map((ref) => ref.id).filter((id) => !except.some((excluded) => excluded.id === id));
  return runProgramInOmniFocus(snapshotRunInsideOmniFocus, {
    tasks: idsOf(Object.values(fixture.tasks)),
    projects: idsOf(Object.values(fixture.projects)),
    tags: idsOf([fixture.tag, fixture.childTag]),
    folders: idsOf([fixture.folder, fixture.nestedFolder]),
  });
}
