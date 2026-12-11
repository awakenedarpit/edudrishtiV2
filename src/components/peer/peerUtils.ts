import { matchesBranch } from '../../services/apiClient';
import type {
  BranchItem,
  CollaborationStatus,
  KnowledgeLevel,
  LearningGoal,
  OpportunityStatus,
  OpportunityType,
  PeerAvailabilitySlot,
  PeerCompatibilityBand,
  PeerLearningFormat,
  PeerLearningMethod,
  PeerMatchRequest,
  PeerMatchStatus,
  SubjectItem,
} from '../../types';
import { getMatchExpiryInfo } from './timezoneUtils';

export const KNOWLEDGE_LEVELS: KnowledgeLevel[] = [
  'Beginner',
  'Intermediate',
  'Advanced',
];

export const LEARNING_GOALS: LearningGoal[] = [
  'Conceptual understanding',
  'Exam preparation',
  'Practice',
  'Project assistance',
  'Revision',
  'Interview preparation',
];

export const LEARNING_METHODS: PeerLearningMethod[] = [
  'Visual learning',
  'Practical learning',
  'Discussion',
  'Step-by-step explanations',
  'Practice questions',
];

export const LEARNING_FORMATS: PeerLearningFormat[] = [
  'Online',
  'In-Person',
  'Group',
  'One-to-one',
  'Hybrid',
];

export const TEACHING_CAPABILITY_PRESETS: string[] = [
  'Doubt clearing',
  'Concept walkthrough',
  'Problem solving',
  'Exam revision',
  'Project & code review',
  'Interview prep',
];

export const DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export const COMMON_TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Asia/Singapore',
];

export const BAND_BADGE_CLASSES: Record<PeerCompatibilityBand, string> = {
  'Excellent Match':
    'border-[var(--color-accent)]/50 bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]',
  'Strong Match':
    'border-[var(--color-primary)]/55 bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]',
  'Potential Match':
    'border-[var(--color-secondary)]/60 bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]',
  'Low Compatibility':
    'border-[var(--color-border)] bg-[var(--color-surface-container)] text-[var(--color-text-muted)]',
};

export const MATCH_STATUS_BADGE_CLASSES: Record<PeerMatchStatus, string> = {
  Pending:
    'border-[var(--color-warning)]/30 bg-[var(--color-warning-soft)] text-[var(--color-text-primary)]',
  Accepted:
    'border-[var(--color-accent)]/50 bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]',
  Declined:
    'border-[var(--color-error)]/30 bg-[var(--color-error-container)] text-[var(--color-on-error-container)]',
  Cancelled:
    'border-[var(--color-border)] bg-[var(--color-surface-container)] text-[var(--color-text-muted)]',
  Expired:
    'border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-[var(--color-text-muted)]',
};

export const COLLAB_STATUS_BADGE_CLASSES: Record<CollaborationStatus, string> = {
  Active:
    'border-[var(--color-accent)]/50 bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]',
  Paused:
    'border-[var(--color-warning)]/35 bg-[var(--color-warning-soft)] text-[var(--color-text-primary)]',
  Completed:
    'border-[var(--color-primary)]/50 bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]',
  Cancelled:
    'border-[var(--color-border)] bg-[var(--color-surface-container)] text-[var(--color-text-muted)]',
};

export const OPPORTUNITY_STATUS_BADGE_CLASSES: Record<OpportunityStatus, string> = {
  DRAFT:
    'border-[var(--color-border)] bg-[var(--color-surface-container)] text-[var(--color-text-secondary)]',
  ACTIVE:
    'border-[var(--color-accent)]/50 bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]',
  PAUSED:
    'border-[var(--color-warning)]/35 bg-[var(--color-warning-soft)] text-[var(--color-text-primary)]',
  FULFILLED:
    'border-[var(--color-primary)]/50 bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]',
  EXPIRED:
    'border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-[var(--color-text-muted)]',
  CANCELLED:
    'border-[var(--color-error)]/30 bg-[var(--color-error-container)]/70 text-[var(--color-on-error-container)]',
};

export const OPPORTUNITY_TYPE_LABELS: Record<OpportunityType, string> = {
  LOOKING_TO_LEARN: 'Looking to Learn',
  AVAILABLE_TO_TEACH: 'Available to Teach',
  MUTUAL_LEARNING: 'Mutual Learning',
};

export function getEffectiveMatchStatus(req: PeerMatchRequest): PeerMatchStatus {
  if (req.status === 'Pending' && getMatchExpiryInfo(req.expiresAt).isExpired) {
    return 'Expired';
  }
  return req.status;
}

export function minutesToTimeInput(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(1440, totalMinutes));
  const hours = Math.floor(clamped / 60);
  const mins = clamped % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function timeInputToMinutes(value: string): number {
  const [hStr, mStr] = value.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return Math.max(0, Math.min(1440, h * 60 + m));
}

export function formatSlotLabel(slot: PeerAvailabilitySlot): string {
  const day = DAY_NAMES[slot.dayOfWeek] ?? `Day ${slot.dayOfWeek}`;
  return `${day.slice(0, 3)} · ${minutesToTimeInput(slot.startMinute)}–${minutesToTimeInput(slot.endMinute)} (${slot.timezone})`;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function parseTopicTokens(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function addUniqueTokens(existing: string[], incoming: string[]): string[] {
  const seen = new Set(existing.map((t) => t.toLowerCase()));
  const next = [...existing];
  for (const token of incoming) {
    const clean = token.trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      next.push(clean);
    }
  }
  return next;
}

export function formatCriterionLabel(key: string): string {
  switch (key) {
    case 'subjectTopic':
      return 'Subject & Topics';
    case 'availability':
      return 'Schedule Overlap';
    case 'learningGoal':
      return 'Learning Goal';
    case 'knowledgeLevel':
      return 'Knowledge Fit';
    case 'preferences':
      return 'Study Methods';
    case 'language':
      return 'Language';
    case 'format':
      return 'Session Format';
    case 'reliability':
      return 'Reliability';
    default:
      return key;
  }
}

export function orderSubjectsForUser(
  subjects: SubjectItem[],
  branches: BranchItem[],
  userBranch?: string,
  userSemester?: number
): SubjectItem[] {
  return [...subjects].sort((a, b) => {
    const aMatchesBranch = userBranch
      ? matchesBranch(a, userBranch, branches)
      : false;
    const bMatchesBranch = userBranch
      ? matchesBranch(b, userBranch, branches)
      : false;
    const aExact =
      aMatchesBranch && userSemester ? a.semesterNumber === userSemester : false;
    const bExact =
      bMatchesBranch && userSemester ? b.semesterNumber === userSemester : false;
    if (aExact !== bExact) return aExact ? -1 : 1;
    if (aMatchesBranch !== bMatchesBranch) return aMatchesBranch ? -1 : 1;
    return a.semesterNumber - b.semesterNumber || a.name.localeCompare(b.name);
  });
}

export function toggleStringInList(list: string[], value: string): string[] {
  return list.includes(value)
    ? list.filter((item) => item !== value)
    : [...list, value];
}
