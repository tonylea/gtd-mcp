import type { OmniFolder, OmniProject, OmniProjectClass, OmniStatus, OmniTag, OmniTagClass, OmniTask, OmniTaskClass } from './omniAutomation.ts';

declare const flattenedTasks: OmniTask[];
declare const flattenedProjects: OmniProject[];
declare const flattenedTags: OmniTag[];
declare const Task: OmniTaskClass;
declare const Project: OmniProjectClass;
declare const Tag: OmniTagClass;

export type TaskAvailability = 'available' | 'remaining' | 'completed' | 'dropped' | 'any';
export type ProjectStatusFilter = 'active' | 'onHold' | 'done' | 'dropped' | 'any';

export interface ListTasksFilter {
  availability: TaskAvailability;
  inbox?: boolean;
  flagged?: boolean;
  projectId?: string;
  tagId?: string;
  dueBefore?: string;
  search?: string;
  limit: number;
}

export interface GetTaskArgs {
  id: string;
}

export interface ListProjectsFilter {
  status: ProjectStatusFilter;
  reviewDue?: boolean;
  stalled?: boolean;
  limit: number;
}

export function gtdQueriesRunInsideOmniFocus() {
  const taskStatusNames = new Map<OmniStatus, string>([
    [Task.Status.Available, 'available'],
    [Task.Status.Blocked, 'blocked'],
    [Task.Status.Completed, 'completed'],
    [Task.Status.Dropped, 'dropped'],
    [Task.Status.DueSoon, 'dueSoon'],
    [Task.Status.Next, 'next'],
    [Task.Status.Overdue, 'overdue'],
  ]);
  const projectStatusNames = new Map<OmniStatus, string>([
    [Project.Status.Active, 'active'],
    [Project.Status.OnHold, 'onHold'],
    [Project.Status.Done, 'done'],
    [Project.Status.Dropped, 'dropped'],
  ]);
  const tagStatusNames = new Map<OmniStatus, string>([
    [Tag.Status.Active, 'active'],
    [Tag.Status.OnHold, 'onHold'],
    [Tag.Status.Dropped, 'dropped'],
  ]);
  const availableTaskStatuses = new Set<OmniStatus>([
    Task.Status.Available,
    Task.Status.Next,
    Task.Status.DueSoon,
    Task.Status.Overdue,
  ]);

  const isoOrNull = (date: Date | null) => (date ? date.toISOString() : null);
  const isActionable = (task: OmniTask) => task.project === null;
  const isAvailable = (task: OmniTask) => availableTaskStatuses.has(task.taskStatus);
  const isRemaining = (task: OmniTask) => task.taskStatus !== Task.Status.Completed && task.taskStatus !== Task.Status.Dropped;

  const availabilityTests: Record<string, (task: OmniTask) => boolean> = {
    available: isAvailable,
    remaining: isRemaining,
    completed: (task) => task.taskStatus === Task.Status.Completed,
    dropped: (task) => task.taskStatus === Task.Status.Dropped,
    any: () => true,
  };

  const requireFound = <T>(found: T | null, label: string, id: string): T => {
    if (found === null) throw new Error(`${label} not found: ${id}`);
    return found;
  };

  const summariseTask = (task: OmniTask) => {
    const project = task.containingProject;
    return {
      id: task.id.primaryKey,
      name: task.name,
      status: taskStatusNames.get(task.taskStatus) ?? 'unknown',
      flagged: task.flagged,
      inInbox: task.inInbox,
      hasChildren: task.hasChildren,
      dueDate: isoOrNull(task.dueDate),
      deferDate: isoOrNull(task.deferDate),
      projectId: project ? project.id.primaryKey : null,
      projectName: project ? project.name : null,
      tagNames: task.tags.map((tag) => tag.name),
    };
  };

  const folderPath = (project: OmniProject) => {
    const names: string[] = [];
    let folder: OmniFolder | null = project.parentFolder;
    while (folder) {
      names.unshift(folder.name);
      folder = folder.parent;
    }
    return names.length > 0 ? names.join(' / ') : null;
  };

  const projectTasks = (project: OmniProject) => project.flattenedTasks.filter(isActionable);

  const taskCounts = (project: OmniProject) => {
    const tasks = projectTasks(project);
    return {
      remainingTaskCount: tasks.filter(isRemaining).length,
      availableTaskCount: tasks.filter(isAvailable).length,
    };
  };

  const summariseProject = (project: OmniProject, counts: ReturnType<typeof taskCounts>) => ({
    id: project.id.primaryKey,
    name: project.name,
    status: projectStatusNames.get(project.status) ?? 'unknown',
    folderPath: folderPath(project),
    sequential: project.sequential,
    singleActions: project.containsSingletonActions,
    dueDate: isoOrNull(project.dueDate),
    nextReviewDate: isoOrNull(project.nextReviewDate),
    ...counts,
  });

  const matchesText = (task: OmniTask, needle: string) =>
    task.name.toLowerCase().includes(needle) || task.note.toLowerCase().includes(needle);

  const listTasks = (filter: ListTasksFilter) => {
    const project = filter.projectId === undefined ? null : requireFound(Project.byIdentifier(filter.projectId), 'Project', filter.projectId);
    const tag = filter.tagId === undefined ? null : requireFound(Tag.byIdentifier(filter.tagId), 'Tag', filter.tagId);
    const dueBefore = filter.dueBefore === undefined ? null : new Date(filter.dueBefore);
    const needle = filter.search === undefined ? null : filter.search.toLowerCase();
    const availabilityTest = availabilityTests[filter.availability];
    if (!availabilityTest) throw new Error(`Unknown availability: ${filter.availability}`);

    const candidates = project ? projectTasks(project) : flattenedTasks.filter(isActionable);

    const matches = candidates.filter(
      (task) =>
        availabilityTest(task) &&
        (filter.inbox === undefined || task.inInbox === filter.inbox) &&
        (filter.flagged === undefined || task.flagged === filter.flagged) &&
        (tag === null || task.tags.some((taskTag) => taskTag.id.primaryKey === tag.id.primaryKey)) &&
        (dueBefore === null || (task.dueDate !== null && task.dueDate < dueBefore)) &&
        (needle === null || matchesText(task, needle)),
    );
    return { total: matches.length, tasks: matches.slice(0, filter.limit).map(summariseTask) };
  };

  const getTask = (args: GetTaskArgs) => {
    const task = requireFound(Task.byIdentifier(args.id), 'Task', args.id);
    return {
      ...summariseTask(task),
      note: task.note,
      completionDate: isoOrNull(task.completionDate),
      estimatedMinutes: task.estimatedMinutes,
      parentTaskId: task.parent && task.parent.project === null ? task.parent.id.primaryKey : null,
      children: task.children.map(summariseTask),
    };
  };

  const projectStatusTests: Record<string, (project: OmniProject) => boolean> = {
    active: (project) => project.status === Project.Status.Active,
    onHold: (project) => project.status === Project.Status.OnHold,
    done: (project) => project.status === Project.Status.Done,
    dropped: (project) => project.status === Project.Status.Dropped,
    any: () => true,
  };

  const listProjects = (filter: ListProjectsFilter) => {
    const statusTest = projectStatusTests[filter.status];
    if (!statusTest) throw new Error(`Unknown status: ${filter.status}`);
    const now = new Date();

    const rows = flattenedProjects
      .filter(statusTest)
      .filter((project) => !filter.reviewDue || (project.nextReviewDate !== null && project.nextReviewDate <= now))
      .map((project) => ({ project, counts: taskCounts(project) }))
      .filter(({ project, counts }) => {
        if (filter.stalled === undefined) return true;
        const stalled = project.status === Project.Status.Active && counts.availableTaskCount === 0;
        return stalled === filter.stalled;
      });
    return {
      total: rows.length,
      projects: rows.slice(0, filter.limit).map(({ project, counts }) => summariseProject(project, counts)),
    };
  };

  const listTags = () =>
    flattenedTags.map((tag) => ({
      id: tag.id.primaryKey,
      name: tag.name,
      status: tagStatusNames.get(tag.status) ?? 'unknown',
      parentName: tag.parent ? tag.parent.name : null,
      availableTaskCount: tag.availableTasks.length,
    }));

  return { listTasks, getTask, listProjects, listTags };
}

export type GtdQueries = ReturnType<typeof gtdQueriesRunInsideOmniFocus>;
