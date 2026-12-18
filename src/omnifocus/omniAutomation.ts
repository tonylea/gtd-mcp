export interface OmniIdentifier {
  primaryKey: string;
}

export interface OmniStatus {
  readonly omniStatusBrand: unique symbol;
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
}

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
  Status: Record<"Available" | "Blocked" | "Completed" | "Dropped" | "DueSoon" | "Next" | "Overdue", OmniStatus>;
  byIdentifier(id: string): OmniTask | null;
}

export interface OmniProjectClass {
  Status: Record<"Active" | "OnHold" | "Done" | "Dropped", OmniStatus>;
  byIdentifier(id: string): OmniProject | null;
}

export interface OmniTagClass {
  Status: Record<"Active" | "OnHold" | "Dropped", OmniStatus>;
  byIdentifier(id: string): OmniTag | null;
}
