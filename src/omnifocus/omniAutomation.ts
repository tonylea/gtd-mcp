export interface OmniIdentifier {
  primaryKey: string;
}

export interface OmniStatus {
  readonly omniStatusBrand: unique symbol;
}

export interface OmniInboxPosition {
  readonly omniInboxPositionBrand: unique symbol;
}

export interface OmniInbox {
  ending: OmniInboxPosition;
}

export interface OmniLibraryPosition {
  readonly omniLibraryPositionBrand: unique symbol;
}

export interface OmniLibrary {
  ending: OmniLibraryPosition;
}

export interface OmniTagsPosition {
  readonly omniTagsPositionBrand: unique symbol;
}

export interface OmniTags {
  ending: OmniTagsPosition;
}

export interface OmniFolder {
  id: OmniIdentifier;
  name: string;
  parent: OmniFolder | null;
}

export interface OmniTag {
  id: OmniIdentifier;
  name: string;
  status: OmniStatus;
  parent: OmniTag | null;
  availableTasks: OmniTask[];
  remainingTasks: OmniTask[];
}

export interface OmniTask {
  id: OmniIdentifier;
  name: string;
  note: string;
  taskStatus: OmniStatus;
  flagged: boolean;
  inInbox: boolean;
  active: boolean;
  hasChildren: boolean;
  dueDate: Date | null;
  deferDate: Date | null;
  completionDate: Date | null;
  estimatedMinutes: number | null;
  project: OmniProject | null;
  containingProject: OmniProject | null;
  parent: OmniTask | null;
  children: OmniTask[];
  tags: OmniTag[];
  markComplete(): void;
  markIncomplete(): void;
  drop(allOccurrences: boolean): void;
  addTag(tag: OmniTag): void;
  removeTag(tag: OmniTag): void;
}

export type OmniTaskPosition = OmniProject | OmniTask | OmniInboxPosition;

export interface OmniProject {
  id: OmniIdentifier;
  name: string;
  note: string;
  status: OmniStatus;
  sequential: boolean;
  containsSingletonActions: boolean;
  dueDate: Date | null;
  deferDate: Date | null;
  nextReviewDate: Date | null;
  lastReviewDate: Date | null;
  parentFolder: OmniFolder | null;
  nextTask: OmniTask | null;
  flattenedTasks: OmniTask[];
}

export interface OmniTaskClass {
  new (name: string, position: OmniTaskPosition): OmniTask;
  Status: Record<'Available' | 'Blocked' | 'Completed' | 'Dropped' | 'DueSoon' | 'Next' | 'Overdue', OmniStatus>;
  byIdentifier(id: string): OmniTask | null;
}

export interface OmniProjectClass {
  new (name: string, folder?: OmniFolder): OmniProject;
  Status: Record<'Active' | 'OnHold' | 'Done' | 'Dropped', OmniStatus>;
  byIdentifier(id: string): OmniProject | null;
}

export interface OmniTagClass {
  new (name: string, parent?: OmniTag): OmniTag;
  Status: Record<'Active' | 'OnHold' | 'Dropped', OmniStatus>;
  byIdentifier(id: string): OmniTag | null;
}

export interface OmniFolderClass {
  new (name: string, parent?: OmniFolder): OmniFolder;
  byIdentifier(id: string): OmniFolder | null;
}
