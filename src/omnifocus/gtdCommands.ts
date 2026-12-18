import type {
  OmniFolder,
  OmniFolderClass,
  OmniInbox,
  OmniLibrary,
  OmniLibraryPosition,
  OmniTag,
  OmniTags,
  OmniTagsPosition,
  OmniProject,
  OmniProjectClass,
  OmniTagClass,
  OmniTask,
  OmniTaskClass,
  OmniTaskPosition,
} from './omniAutomation.ts';

declare const Task: OmniTaskClass;
declare const Project: OmniProjectClass;
declare const Tag: OmniTagClass;
declare const Folder: OmniFolderClass;
declare const inbox: OmniInbox;
declare const library: OmniLibrary;
declare const tags: OmniTags;
declare function moveTasks(tasks: OmniTask[], position: OmniTaskPosition): void;
declare function moveSections(sections: (OmniProject | OmniFolder)[], position: OmniFolder | OmniLibraryPosition): void;
declare function moveTags(tagsToMove: OmniTag[], position: OmniTag | OmniTagsPosition): void;

export type ProjectStatusName = 'active' | 'onHold' | 'done' | 'dropped';
export type ProjectTypeName = 'parallel' | 'sequential' | 'singleActions';
export type TagStatusName = 'active' | 'onHold' | 'dropped';

export interface TaskFields {
  name?: string;
  note?: string;
  flagged?: boolean;
}

export interface CreateTaskArgs extends TaskFields {
  name: string;
  dueDate?: string;
  deferDate?: string;
  estimatedMinutes?: number;
  tagIds?: string[];
  projectId?: string;
  parentTaskId?: string;
}

export interface UpdateTaskArgs extends TaskFields {
  id: string;
  dueDate?: string | null;
  deferDate?: string | null;
  estimatedMinutes?: number | null;
  addTagIds?: string[];
  removeTagIds?: string[];
}

export interface TaskIdArgs {
  id: string;
}

export interface MoveTaskArgs {
  id: string;
  projectId?: string;
  parentTaskId?: string;
  inbox?: true;
}

export interface CreateProjectArgs {
  name: string;
  note?: string;
  folderId?: string;
  type?: ProjectTypeName;
  dueDate?: string;
  deferDate?: string;
}

export interface UpdateProjectArgs {
  id: string;
  name?: string;
  note?: string;
  status?: ProjectStatusName;
  type?: ProjectTypeName;
  folderId?: string | null;
  dueDate?: string | null;
  deferDate?: string | null;
  markReviewed?: true;
}

export interface CreateFolderArgs {
  name: string;
  parentFolderId?: string;
}

export interface UpdateFolderArgs {
  id: string;
  name?: string;
  parentFolderId?: string | null;
}

export interface CreateTagArgs {
  name: string;
  parentTagId?: string;
}

export interface UpdateTagArgs {
  id: string;
  name?: string;
  parentTagId?: string | null;
  status?: TagStatusName;
}

export function gtdCommandsRunInsideOmniFocus() {
  const projectStatuses = {
    active: Project.Status.Active,
    onHold: Project.Status.OnHold,
    done: Project.Status.Done,
    dropped: Project.Status.Dropped,
  };
  const projectTypeValues = {
    parallel: { sequential: false, containsSingletonActions: false },
    sequential: { sequential: true, containsSingletonActions: false },
    singleActions: { sequential: false, containsSingletonActions: true },
  };
  const tagStatuses = {
    active: Tag.Status.Active,
    onHold: Tag.Status.OnHold,
    dropped: Tag.Status.Dropped,
  };

  const requireFound = <T>(found: T | null, label: string, id: string): T => {
    if (found === null) throw new Error(`${label} not found: ${id}`);
    return found;
  };
  const requireTask = (id: string) => {
    const task = Task.byIdentifier(id);
    return requireFound(task !== null && task.project === null ? task : null, 'Task', id);
  };
  const requireProject = (id: string) => requireFound(Project.byIdentifier(id), 'Project', id);
  const requireFolder = (id: string) => requireFound(Folder.byIdentifier(id), 'Folder', id);
  const requireTag = (id: string) => requireFound(Tag.byIdentifier(id), 'Tag', id);
  const requireTags = (ids: string[]) => ids.map(requireTag);

  const parseDate = (iso: string) => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) throw new Error(`Not a valid date: ${iso}`);
    return date;
  };
  const dateChange = (iso: string | null | undefined) => (iso === undefined || iso === null ? iso : parseDate(iso));

  const assignDefined = <T extends object>(target: T, values: Partial<T>) => {
    for (const key of Object.keys(values) as (keyof T)[]) {
      const value = values[key];
      if (value !== undefined) target[key] = value as T[keyof T];
    }
  };

  const requireAtMostOne = (supplied: unknown[], message: string) => {
    if (supplied.filter((value) => value !== undefined).length > 1) throw new Error(message);
  };
  const requireAChange = (args: object) => {
    if (Object.keys(args).filter((key) => key !== 'id' && (args as Record<string, unknown>)[key] !== undefined).length === 0) {
      throw new Error('Supply at least one field to change');
    }
  };

  const taskFieldValues = (args: UpdateTaskArgs | CreateTaskArgs) => ({
    name: args.name,
    note: args.note,
    flagged: args.flagged,
    dueDate: dateChange(args.dueDate),
    deferDate: dateChange(args.deferDate),
    estimatedMinutes: args.estimatedMinutes,
  });

  const createTask = (args: CreateTaskArgs) => {
    requireAtMostOne([args.projectId, args.parentTaskId], 'Give either projectId or parentTaskId, not both');
    const position: OmniTaskPosition =
      args.projectId !== undefined
        ? requireProject(args.projectId)
        : args.parentTaskId !== undefined
          ? requireTask(args.parentTaskId)
          : inbox.ending;
    const tags = requireTags(args.tagIds ?? []);
    const fieldValues = taskFieldValues(args);

    const task = new Task(args.name, position);
    assignDefined(task, fieldValues);
    for (const tag of tags) task.addTag(tag);
    return task.id.primaryKey;
  };

  const updateTask = (args: UpdateTaskArgs) => {
    requireAChange(args);
    const addIds = args.addTagIds ?? [];
    const removeIds = args.removeTagIds ?? [];
    const overlap = addIds.filter((id) => removeIds.includes(id));
    if (overlap.length > 0) throw new Error(`Cannot add and remove the same tag: ${overlap.join(', ')}`);
    const task = requireTask(args.id);
    const tagsToAdd = requireTags(addIds);
    const tagsToRemove = requireTags(removeIds);
    const fieldValues = taskFieldValues(args);

    assignDefined(task, fieldValues);
    for (const tag of tagsToAdd) task.addTag(tag);
    for (const tag of tagsToRemove) task.removeTag(tag);
    return task.id.primaryKey;
  };

  const completeTask = (args: TaskIdArgs) => {
    const task = requireTask(args.id);
    task.markComplete();
    return task.id.primaryKey;
  };

  const dropTask = (args: TaskIdArgs) => {
    const task = requireTask(args.id);
    task.drop(false);
    return task.id.primaryKey;
  };

  const reopenTask = (args: TaskIdArgs) => {
    const task = requireTask(args.id);
    if (task.taskStatus === Task.Status.Completed) task.markIncomplete();
    if (task.taskStatus === Task.Status.Dropped) task.active = true;
    return task.id.primaryKey;
  };

  const isSameOrDescendantOf = <T extends { id: { primaryKey: string }; parent: T | null }>(candidate: T, ancestor: T) => {
    for (let current: T | null = candidate; current; current = current.parent) {
      if (current.id.primaryKey === ancestor.id.primaryKey) return true;
    }
    return false;
  };

  const moveTask = (args: MoveTaskArgs) => {
    const destinations = [args.projectId, args.parentTaskId, args.inbox];
    if (destinations.filter((destination) => destination !== undefined).length !== 1) {
      throw new Error('Give exactly one destination: projectId, parentTaskId or inbox');
    }
    const task = requireTask(args.id);
    const parent = args.parentTaskId === undefined ? null : requireTask(args.parentTaskId);
    if (parent !== null && isSameOrDescendantOf(parent, task)) {
      throw new Error(`Cannot move task ${args.id} under itself or one of its own subtasks: ${args.parentTaskId}`);
    }
    const position: OmniTaskPosition =
      parent ?? (args.projectId === undefined ? inbox.ending : requireProject(args.projectId));

    moveTasks([task], position);
    return task.id.primaryKey;
  };

  const createProject = (args: CreateProjectArgs) => {
    const folder = args.folderId === undefined ? undefined : requireFolder(args.folderId);
    const fieldValues = {
      note: args.note,
      ...(args.type === undefined ? {} : projectTypeValues[args.type]),
      dueDate: dateChange(args.dueDate),
      deferDate: dateChange(args.deferDate),
    };

    const project = folder === undefined ? new Project(args.name) : new Project(args.name, folder);
    assignDefined(project, fieldValues);
    return project.id.primaryKey;
  };

  const recordReview = (project: OmniProject) => {
    project.lastReviewDate = new Date();
  };

  const updateProject = (args: UpdateProjectArgs) => {
    requireAChange(args);
    const project = requireProject(args.id);
    const folder = typeof args.folderId === 'string' ? requireFolder(args.folderId) : args.folderId;
    const fieldValues = {
      name: args.name,
      note: args.note,
      status: args.status === undefined ? undefined : projectStatuses[args.status],
      ...(args.type === undefined ? {} : projectTypeValues[args.type]),
      dueDate: dateChange(args.dueDate),
      deferDate: dateChange(args.deferDate),
    };

    assignDefined(project, fieldValues);
    if (folder !== undefined) moveSections([project], folder ?? library.ending);
    if (args.markReviewed) recordReview(project);
    return project.id.primaryKey;
  };

  const createFolder = (args: CreateFolderArgs) => {
    const parent = args.parentFolderId === undefined ? undefined : requireFolder(args.parentFolderId);
    const folder = parent === undefined ? new Folder(args.name) : new Folder(args.name, parent);
    return folder.id.primaryKey;
  };

  const updateFolder = (args: UpdateFolderArgs) => {
    requireAChange(args);
    const folder = requireFolder(args.id);
    const parent = typeof args.parentFolderId === 'string' ? requireFolder(args.parentFolderId) : args.parentFolderId;
    if (parent && isSameOrDescendantOf(parent, folder)) {
      throw new Error(`Cannot move folder ${args.id} into itself or one of its own subfolders: ${args.parentFolderId}`);
    }

    assignDefined(folder, { name: args.name });
    if (parent !== undefined) moveSections([folder], parent ?? library.ending);
    return folder.id.primaryKey;
  };

  const createTag = (args: CreateTagArgs) => {
    const parent = args.parentTagId === undefined ? undefined : requireTag(args.parentTagId);
    const tag = parent === undefined ? new Tag(args.name) : new Tag(args.name, parent);
    return tag.id.primaryKey;
  };

  const updateTag = (args: UpdateTagArgs) => {
    requireAChange(args);
    const tag = requireTag(args.id);
    const parent = typeof args.parentTagId === 'string' ? requireTag(args.parentTagId) : args.parentTagId;
    if (parent && isSameOrDescendantOf(parent, tag)) {
      throw new Error(`Cannot move tag ${args.id} under itself or one of its own child tags: ${args.parentTagId}`);
    }
    const status = args.status === undefined ? undefined : tagStatuses[args.status];

    assignDefined(tag, { name: args.name, status });
    if (parent !== undefined) moveTags([tag], parent ?? tags.ending);
    return tag.id.primaryKey;
  };

  return {
    createTask,
    updateTask,
    completeTask,
    dropTask,
    reopenTask,
    moveTask,
    createProject,
    updateProject,
    createFolder,
    updateFolder,
    createTag,
    updateTag,
  };
}

export type GtdCommands = ReturnType<typeof gtdCommandsRunInsideOmniFocus>;
