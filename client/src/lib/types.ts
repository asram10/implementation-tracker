export type Role = 'VIEWER' | 'EDITOR' | 'ADMIN';
export type Rag = 'GREEN' | 'AMBER' | 'RED' | 'DONE' | 'CLOSED';
export type StageKind = 'ACTIVE' | 'COMPLETED' | 'ON_HOLD' | 'DROPPED';
export type DateField =
  | 'discussionStarted'
  | 'approvalPlanned'
  | 'approvalActual'
  | 'implStartPlanned'
  | 'implStartActual'
  | 'completionPlanned'
  | 'completionActual';

export const DATE_FIELDS: DateField[] = [
  'discussionStarted',
  'approvalPlanned',
  'approvalActual',
  'implStartPlanned',
  'implStartActual',
  'completionPlanned',
  'completionActual',
];
export const DATE_LABELS: Record<DateField, string> = {
  discussionStarted: 'Discussion started',
  approvalPlanned: 'Approval planned',
  approvalActual: 'Approval actual',
  implStartPlanned: 'Impl. start planned',
  implStartActual: 'Impl. start actual',
  completionPlanned: 'Completion planned',
  completionActual: 'Completion actual',
};

export interface Me {
  id: number;
  name: string;
  username: string;
  email: string | null;
  role: Role;
  mustChangePassword: boolean;
}

export interface UserRef {
  id: number;
  name: string;
  username?: string;
  role?: Role;
}

export interface Stage {
  id: number;
  name: string;
  kind: StageKind;
  sortOrder: number;
  progressPercent: number;
  entryCriteria: string;
  exitCriteria: string;
  targetDateField: DateField | null;
  daysFromField: DateField | null;
  entryDateField: DateField | null;
  requiredDateField: DateField | null;
  adminCanOverride: boolean;
  color: string;
  active: boolean;
}

export interface Module {
  id: number;
  name: string;
  sortOrder: number;
  active: boolean;
  aliases: { id: number; alias: string }[];
}

export type ModuleStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'UAT' | 'LIVE';

export interface Customer {
  id: number;
  code: string;
  name: string;
  hasLogo: boolean;
  segment: string | null;
  stage: { id: number; name: string; kind: StageKind; color: string; sortOrder: number };
  rag: Rag;
  ragReasons: string[];
  stageTargetDate: string | null;
  daysInStage: number | null;
  progress: number;
  progressOverride: number | null;
  progressOverrideReason: string | null;
  internalOwner: UserRef | null;
  salesOwner: UserRef | null;
  nextAction: string | null;
  nextActionOwner: UserRef | null;
  nextActionOwnerText: string | null;
  nextActionDue: string | null;
  nextActionOverdue: boolean;
  discussionStarted: string | null;
  approvalPlanned: string | null;
  approvalActual: string | null;
  implStartPlanned: string | null;
  implStartActual: string | null;
  completionPlanned: string | null;
  completionActual: string | null;
  locations: { id: number; plantName: string | null; city: string; state: string | null }[];
  location: string;
  modules: { id: number; name: string; status: ModuleStatus }[];
  dealValue: number | null;
  currency: string;
  poNumber: string | null;
  poDate: string | null;
  remarks: string | null;
  onHoldReason: string | null;
  restartDate: string | null;
  droppedReason: string | null;
  latestUpdate: { id: number; date: string; rag: Rag; summary: string; nextSteps: string | null; author: UserRef } | null;
  deletedAt: string | null;
  updatedAt: string;
  canEdit: boolean;
}

export interface Contact {
  id: number;
  name: string;
  role: string | null;
  phone: string | null;
  email: string | null;
  isSponsor: boolean;
  isPrimary: boolean;
}

export interface CustomerDetail extends Customer {
  stageInfo: Stage;
  contacts: Contact[];
  members: (UserRef & { roleLabel: string | null })[];
  isFollowing: boolean;
  counts: { openTasks: number; openIssues: number; documents: number };
}

export interface StageHistoryRow {
  id: number;
  changeDate: string;
  note: string;
  reason: string | null;
  isBackward: boolean;
  isOverride: boolean;
  fromStage: { id: number; name: string } | null;
  toStage: { id: number; name: string };
  changedBy: UserRef | null;
  changedByText: string | null;
  createdAt: string;
}

export type TaskStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'BLOCKED' | 'DONE';
export type Priority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export interface Task {
  id: number;
  title: string;
  description: string | null;
  phase: string | null;
  isMilestone: boolean;
  owner: UserRef | null;
  ownerId: number | null;
  startDate: string | null;
  dueDate: string | null;
  status: TaskStatus;
  priority: Priority;
  dependsOnId: number | null;
  dependsOn: { id: number; title: string; status: TaskStatus } | null;
}

export type IssueType = 'ISSUE' | 'BLOCKER' | 'RISK';
export type IssueStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
export interface Issue {
  id: number;
  type: IssueType;
  title: string;
  description: string | null;
  severity: Priority;
  status: IssueStatus;
  owner: UserRef | null;
  ownerId: number | null;
  raisedBy: UserRef | null;
  dueDate: string | null;
  resolutionNotes: string | null;
  createdAt: string;
}

export interface StatusUpdate {
  id: number;
  updateDate: string;
  summary: string;
  rag: 'GREEN' | 'AMBER' | 'RED';
  nextSteps: string | null;
  author: UserRef;
  authorId: number;
  createdAt: string;
}

export interface DocumentRow {
  id: number;
  kind: 'FILE' | 'LINK';
  category: string;
  title: string;
  url: string | null;
  originalName: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  uploadedBy: UserRef;
  createdAt: string;
}

export interface CommentRow {
  id: number;
  parentId: number | null;
  body: string;
  author: UserRef;
  authorId: number;
  deletedAt: string | null;
  createdAt: string;
}

export interface AuditRow {
  id: number;
  entityType: string;
  entityId: string;
  customerId: number | null;
  action: string;
  field: string | null;
  oldValue: string | null;
  newValue: string | null;
  createdAt: string;
  user: UserRef | null;
}

export interface Notification {
  id: number;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export type Settings = Record<string, string>;
