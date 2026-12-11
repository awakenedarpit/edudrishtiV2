import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowUpRight,
  Ban,
  BookOpen,
  Calendar,
  CalendarClock,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  Filter,
  Handshake,
  Info,
  Loader2,
  MessageSquareHeart,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserCheck,
  UserCog,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  CollaborationDetailModal,
  formatShortDate,
  formatShortDateTime,
  getBrowserTimezone,
  getMatchExpiryInfo,
} from '../../components/peer';
import {
  ConfirmDialog,
  EmptyState,
  LoadingState,
  Modal,
  StatusBadge,
  SubjectBadge,
} from '../../components/ui';
import { useAppContext } from '../../context/AppContext';
import { apiClient, matchesBranch } from '../../services/apiClient';
import type {
  CollaborationStatus,
  CreatePeerRequestPayload,
  KnowledgeLevel,
  LearningGoal,
  PeerAvailabilitySlot,
  PeerCollaboration,
  PeerCompatibilityBand,
  PeerConnectProfile,
  PeerLearningFormat,
  PeerLearningMethod,
  PeerLearningRequest,
  PeerMatchRequest,
  PeerMatchStatus,
  PeerMatchesOverview,
  PeerRecommendationItem,
  PublicPeerProfile,
  SubjectItem,
  TeachTopicEntry,
  UpsertPeerProfilePayload,
} from '../../types';

type PeerConnectTab =
  | 'find'
  | 'recommendations'
  | 'requests'
  | 'collaborations'
  | 'profile';

type RequestCategoryFilter =
  | 'all'
  | 'received'
  | 'sent'
  | 'accepted'
  | 'declined'
  | 'cancelled_expired';

type CollaborationStatusFilter = 'all' | CollaborationStatus;

function isValidPeerConnectTab(value: string | null): value is PeerConnectTab {
  return (
    value === 'find' ||
    value === 'recommendations' ||
    value === 'requests' ||
    value === 'collaborations' ||
    value === 'profile'
  );
}

const KNOWLEDGE_LEVELS: KnowledgeLevel[] = [
  'Beginner',
  'Intermediate',
  'Advanced',
];

const LEARNING_GOALS: LearningGoal[] = [
  'Conceptual understanding',
  'Exam preparation',
  'Practice',
  'Project assistance',
  'Revision',
  'Interview preparation',
];

const LEARNING_METHODS: PeerLearningMethod[] = [
  'Visual learning',
  'Practical learning',
  'Discussion',
  'Step-by-step explanations',
  'Practice questions',
];

const LEARNING_FORMATS: PeerLearningFormat[] = [
  'Online',
  'In-Person',
  'Group',
  'One-to-one',
  'Hybrid',
];

const DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const COMMON_TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Asia/Singapore',
];

const BAND_BADGE_CLASSES: Record<PeerCompatibilityBand, string> = {
  'Excellent Match':
    'border-[var(--color-accent)]/50 bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]',
  'Strong Match':
    'border-[var(--color-primary)]/55 bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]',
  'Potential Match':
    'border-[var(--color-secondary)]/60 bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]',
  'Low Compatibility':
    'border-[var(--color-border)] bg-[var(--color-surface-container)] text-[var(--color-text-muted)]',
};

const MATCH_STATUS_BADGE_CLASSES: Record<PeerMatchStatus, string> = {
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

const COLLAB_STATUS_BADGE_CLASSES: Record<CollaborationStatus, string> = {
  Active:
    'border-[var(--color-accent)]/50 bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]',
  Paused:
    'border-[var(--color-warning)]/35 bg-[var(--color-warning-soft)] text-[var(--color-text-primary)]',
  Completed:
    'border-[var(--color-primary)]/50 bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]',
  Cancelled:
    'border-[var(--color-border)] bg-[var(--color-surface-container)] text-[var(--color-text-muted)]',
};

function getEffectiveMatchStatus(req: PeerMatchRequest): PeerMatchStatus {
  if (req.status === 'Pending' && getMatchExpiryInfo(req.expiresAt).isExpired) {
    return 'Expired';
  }
  return req.status;
}

function minutesToTimeInput(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(1440, totalMinutes));
  const hours = Math.floor(clamped / 60);
  const mins = clamped % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

function timeInputToMinutes(value: string): number {
  const [hStr, mStr] = value.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return Math.max(0, Math.min(1440, h * 60 + m));
}

function formatSlotLabel(slot: PeerAvailabilitySlot): string {
  const day = DAY_NAMES[slot.dayOfWeek] ?? `Day ${slot.dayOfWeek}`;
  return `${day.slice(0, 3)} · ${minutesToTimeInput(slot.startMinute)}–${minutesToTimeInput(slot.endMinute)} (${slot.timezone})`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function parseTopicTokens(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function addUniqueTokens(existing: string[], incoming: string[]): string[] {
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

function formatCriterionLabel(key: string): string {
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

interface EditableTeachTopicRow {
  localId: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  topicsInput: string;
  maxTeachLevel: KnowledgeLevel;
  goals: string[];
}

function toEditableTeachRows(
  entries: TeachTopicEntry[],
  subjects: SubjectItem[]
): EditableTeachTopicRow[] {
  return entries.map((entry, idx) => {
    const matchedSubject = subjects.find(
      (s) =>
        (entry.subjectId && s.id === entry.subjectId) ||
        (entry.subjectCode &&
          s.code.toLowerCase() === entry.subjectCode.toLowerCase()) ||
        s.name.toLowerCase() === entry.subjectName.toLowerCase()
    );
    return {
      localId: `teach-${idx}-${entry.subjectId ?? entry.subjectName}`,
      subjectId: matchedSubject?.id ?? entry.subjectId ?? '',
      subjectCode: matchedSubject?.code ?? entry.subjectCode ?? '',
      subjectName: matchedSubject?.name ?? entry.subjectName,
      topicsInput: entry.topics.join(', '),
      maxTeachLevel: entry.maxTeachLevel ?? 'Intermediate',
      goals: entry.goals ?? ['Conceptual understanding'],
    };
  });
}

export function PeerConnectPage() {
  const { currentUser, subjects, branches, isSandboxMode, addToast } =
    useAppContext();
  const [searchParams, setSearchParams] = useSearchParams();

  const urlTab = searchParams.get('tab');
  const urlMatchId = searchParams.get('matchId');
  const urlCollaborationId = searchParams.get('collaborationId');

  const activeTab: PeerConnectTab = urlCollaborationId
    ? 'collaborations'
    : urlMatchId && !isValidPeerConnectTab(urlTab)
      ? 'requests'
      : isValidPeerConnectTab(urlTab)
        ? urlTab
        : 'find';

  const [proposeOnOpen, setProposeOnOpen] = useState(false);
  const [requestFilter, setRequestFilter] =
    useState<RequestCategoryFilter>('all');
  const [collaborationFilter, setCollaborationFilter] =
    useState<CollaborationStatusFilter>('all');

  const setActiveTab = useCallback(
    (nextTab: PeerConnectTab) => {
      setProposeOnOpen(false);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('tab', nextTab);
          if (nextTab !== 'collaborations') {
            next.delete('collaborationId');
          }
          if (nextTab !== 'requests') {
            next.delete('matchId');
          }
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  const openCollaborationDetail = useCallback(
    (collaborationId: string, openPropose = false) => {
      setProposeOnOpen(openPropose);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('tab', 'collaborations');
          next.set('collaborationId', collaborationId);
          next.delete('matchId');
          return next;
        },
        { replace: false }
      );
    },
    [setSearchParams]
  );

  const closeCollaborationDetail = useCallback(() => {
    setProposeOnOpen(false);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('tab', 'collaborations');
        next.delete('collaborationId');
        return next;
      },
      { replace: true }
    );
  }, [setSearchParams]);

  const [initialLoading, setInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Core Peer Connect state
  const [peerProfile, setPeerProfile] = useState<PeerConnectProfile | null>(null);
  const [learningRequests, setLearningRequests] = useState<PeerLearningRequest[]>(
    []
  );
  const [selectedRequestId, setSelectedRequestId] = useState<string>('');
  const [recommendations, setRecommendations] = useState<
    PeerRecommendationItem[]
  >([]);
  const [recommendationsLoading, setRecommendationsLoading] = useState(false);
  const [recommendationsError, setRecommendationsError] = useState<
    string | null
  >(null);
  const [matchesOverview, setMatchesOverview] = useState<PeerMatchesOverview>({
    incoming: [],
    outgoing: [],
    activeCollaborations: [],
    blockedPeerIds: [],
  });
  const [collaborations, setCollaborations] = useState<PeerCollaboration[]>([]);
  const [collaborationsError, setCollaborationsError] = useState<string | null>(
    null
  );
  const [refreshingCollaborations, setRefreshingCollaborations] =
    useState(false);

  const handleCollaborationUpdated = useCallback((updated: PeerCollaboration) => {
    setCollaborations((prev) => {
      const exists = prev.some((c) => c.id === updated.id);
      return exists
        ? prev.map((c) => (c.id === updated.id ? updated : c))
        : [updated, ...prev];
    });
  }, []);

  // Sort subjects: student's branch & semester first, then rest of catalog
  const orderedSubjects = useMemo(() => {
    const userBranch = currentUser.branch;
    const userSem = currentUser.semester;
    return [...subjects].sort((a, b) => {
      const aMatchesBranch = userBranch
        ? matchesBranch(a, userBranch, branches)
        : false;
      const bMatchesBranch = userBranch
        ? matchesBranch(b, userBranch, branches)
        : false;
      const aExact = aMatchesBranch && userSem ? a.semesterNumber === userSem : false;
      const bExact = bMatchesBranch && userSem ? b.semesterNumber === userSem : false;
      if (aExact !== bExact) return aExact ? -1 : 1;
      if (aMatchesBranch !== bMatchesBranch) return aMatchesBranch ? -1 : 1;
      return a.semesterNumber - b.semesterNumber || a.name.localeCompare(b.name);
    });
  }, [branches, currentUser.branch, currentUser.semester, subjects]);

  // Tab 1: Find a Peer Form state
  const [reqSubjectId, setReqSubjectId] = useState<string>('');
  const [reqTopics, setReqTopics] = useState<string[]>([]);
  const [reqTopicDraft, setReqTopicDraft] = useState<string>('');
  const [reqGoal, setReqGoal] = useState<LearningGoal>('Conceptual understanding');
  const [reqKnowledgeLevel, setReqKnowledgeLevel] =
    useState<KnowledgeLevel>('Beginner');
  const [reqMethods, setReqMethods] = useState<string[]>([
    'Step-by-step explanations',
  ]);
  const [reqLanguage, setReqLanguage] = useState<string>('English');
  const [reqFormat, setReqFormat] = useState<PeerLearningFormat>('Online');
  const [reqMandatoryFormat, setReqMandatoryFormat] = useState<boolean>(true);
  const [reqDurationMins, setReqDurationMins] = useState<number>(60);
  const [reqDescription, setReqDescription] = useState<string>('');
  const [isCreatingRequest, setIsCreatingRequest] = useState(false);
  const [closingRequestId, setClosingRequestId] = useState<string | null>(null);

  // Derived subject selection (no setState-in-effect)
  const effectiveReqSubjectId = reqSubjectId || orderedSubjects[0]?.id || '';

  // Tab 5: My Peer Profile Editor state
  const [profileDiscoverable, setProfileDiscoverable] = useState(true);
  const [profileIntro, setProfileIntro] = useState('');
  const [profileKnowledgeLevel, setProfileKnowledgeLevel] =
    useState<KnowledgeLevel>('Intermediate');
  const [profileTeachRows, setProfileTeachRows] = useState<
    EditableTeachTopicRow[]
  >([]);
  const [profileLearnTopics, setProfileLearnTopics] = useState<string[]>([]);
  const [profileLearnDraft, setProfileLearnDraft] = useState('');
  const [profileMethods, setProfileMethods] = useState<string[]>([]);
  const [profileLanguages, setProfileLanguages] = useState<string[]>(['English']);
  const [profileLangDraft, setProfileLangDraft] = useState('');
  const [profileFormats, setProfileFormats] = useState<string[]>(['Online']);
  const [profileSlots, setProfileSlots] = useState<PeerAvailabilitySlot[]>([]);
  const [newSlotDay, setNewSlotDay] = useState<number>(1);
  const [newSlotStart, setNewSlotStart] = useState<string>('18:00');
  const [newSlotEnd, setNewSlotEnd] = useState<string>('20:00');
  const [newSlotTimezone, setNewSlotTimezone] = useState<string>(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
    } catch {
      return 'Asia/Kolkata';
    }
  });
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // Modals & Action states
  const [publicProfileModal, setPublicProfileModal] = useState<{
    isOpen: boolean;
    loading: boolean;
    error: string | null;
    profile: PublicPeerProfile | null;
  }>({
    isOpen: false,
    loading: false,
    error: null,
    profile: null,
  });

  const [matchRequestModal, setMatchRequestModal] = useState<{
    candidate: PeerRecommendationItem;
    note: string;
  } | null>(null);
  const [isSendingMatch, setIsSendingMatch] = useState(false);

  const [respondingMatchId, setRespondingMatchId] = useState<string | null>(
    null
  );

  const [blockTarget, setBlockTarget] = useState<{
    candidateId: string;
    displayName: string;
  } | null>(null);
  const [blockReason, setBlockReason] = useState('');
  const [unblockingId, setUnblockingId] = useState<string | null>(null);
  const [expandedCandidateId, setExpandedCandidateId] = useState<string | null>(
    null
  );

  const hydrateProfileForm = useCallback(
    (profile: PeerConnectProfile) => {
      setProfileDiscoverable(profile.discoverable);
      setProfileIntro(profile.learningIntro ?? '');
      setProfileKnowledgeLevel(profile.currentKnowledgeLevel ?? 'Intermediate');
      setProfileTeachRows(
        toEditableTeachRows(profile.teachTopics ?? [], orderedSubjects)
      );
      setProfileLearnTopics(profile.learnTopics ?? []);
      setProfileMethods(profile.preferredLearningMethods ?? []);
      setProfileLanguages(
        profile.languages && profile.languages.length > 0
          ? profile.languages
          : ['English']
      );
      setProfileFormats(
        profile.preferredFormats && profile.preferredFormats.length > 0
          ? profile.preferredFormats
          : ['Online']
      );
      setProfileSlots(profile.availabilitySlots ?? []);
    },
    [orderedSubjects]
  );

  const loadRecommendations = useCallback(
    async (requestId: string) => {
      if (!requestId) {
        setRecommendations([]);
        return;
      }
      if (isSandboxMode) {
        setRecommendations([]);
        return;
      }
      setRecommendationsLoading(true);
      setRecommendationsError(null);
      try {
        const items = await apiClient.getPeerRecommendations(requestId);
        setRecommendations(items);
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to fetch peer recommendations.';
        setRecommendationsError(message);
        setRecommendations([]);
      } finally {
        setRecommendationsLoading(false);
      }
    },
    [isSandboxMode]
  );

  const fetchWorkspaceData = useCallback(async () => {
    if (isSandboxMode) {
      return {
        sandbox: true as const,
      };
    }

    const [profileRes, requestsRes, matchesRes, collaborationsRes] =
      await Promise.allSettled([
        apiClient.getPeerProfile(),
        apiClient.listPeerLearningRequests(),
        apiClient.listPeerMatches(),
        apiClient.listPeerCollaborations(),
      ]);

    return {
      sandbox: false as const,
      profileRes,
      requestsRes,
      matchesRes,
      collaborationsRes,
    };
  }, [isSandboxMode]);

  const applyWorkspaceResult = useCallback(
    async (
      result: Awaited<ReturnType<typeof fetchWorkspaceData>>,
      isCancelled?: () => boolean
    ) => {
      if (isCancelled?.()) return;

      if (result.sandbox) {
        setLoadError(null);
        setCollaborationsError(null);
        setPeerProfile((prev) =>
          prev ?? {
            userId: currentUser.id,
            displayName: currentUser.name,
            branch: currentUser.branch,
            semester: currentUser.semester,
            discoverable: true,
            learningIntro: currentUser.bio ?? '',
            teachTopics: [],
            learnTopics: [],
            currentKnowledgeLevel: 'Intermediate',
            preferredLearningMethods: currentUser.studyPreferences ?? [],
            languages: ['English'],
            preferredFormats: [currentUser.studyMode ?? 'Online'],
            availabilitySlots: [],
          }
        );
        setInitialLoading(false);
        return;
      }

      const { profileRes, requestsRes, matchesRes, collaborationsRes } = result;
      const errors: string[] = [];

      if (profileRes.status === 'fulfilled') {
        setPeerProfile(profileRes.value);
        hydrateProfileForm(profileRes.value);
      } else {
        errors.push(
          profileRes.reason instanceof Error
            ? profileRes.reason.message
            : 'Failed to load peer profile.'
        );
      }

      let nextSelectedReq = '';
      if (requestsRes.status === 'fulfilled') {
        const sorted = [...requestsRes.value].sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt)
        );
        setLearningRequests(sorted);
        const preferred =
          sorted.find((r) => r.status === 'OPEN') ?? sorted[0] ?? null;
        nextSelectedReq = preferred?.id ?? '';
        setSelectedRequestId((prev) =>
          prev && sorted.some((r) => r.id === prev) ? prev : nextSelectedReq
        );
      } else {
        errors.push(
          requestsRes.reason instanceof Error
            ? requestsRes.reason.message
            : 'Failed to load learning requests.'
        );
      }

      const profileBlockedIds =
        profileRes.status === 'fulfilled'
          ? (profileRes.value.blockedUserIds ?? [])
          : [];

      if (matchesRes.status === 'fulfilled') {
        const mergedBlocked = Array.from(
          new Set([
            ...(matchesRes.value.blockedPeerIds ?? []),
            ...profileBlockedIds,
          ])
        );
        setMatchesOverview({
          ...matchesRes.value,
          blockedPeerIds: mergedBlocked,
        });
      } else {
        if (profileBlockedIds.length > 0) {
          setMatchesOverview((prev) => ({
            ...prev,
            blockedPeerIds: profileBlockedIds,
          }));
        }
        errors.push(
          matchesRes.reason instanceof Error
            ? matchesRes.reason.message
            : 'Failed to load peer matches.'
        );
      }

      if (collaborationsRes.status === 'fulfilled') {
        setCollaborations(collaborationsRes.value);
        setCollaborationsError(null);
      } else {
        const collabMsg =
          collaborationsRes.reason instanceof Error
            ? collaborationsRes.reason.message
            : 'Failed to load collaborations.';
        setCollaborationsError(collabMsg);
      }

      setLoadError(errors.length > 0 ? errors.join(' ') : null);
      setInitialLoading(false);

      if (nextSelectedReq && !isCancelled?.()) {
        await loadRecommendations(nextSelectedReq);
      }
    },
    [
      currentUser.bio,
      currentUser.branch,
      currentUser.id,
      currentUser.name,
      currentUser.semester,
      currentUser.studyMode,
      currentUser.studyPreferences,
      hydrateProfileForm,
      loadRecommendations,
    ]
  );

  const loadWorkspace = useCallback(async () => {
    setInitialLoading(true);
    setLoadError(null);
    const result = await fetchWorkspaceData();
    await applyWorkspaceResult(result);
  }, [applyWorkspaceResult, fetchWorkspaceData]);

  const reloadCollaborations = useCallback(async () => {
    if (isSandboxMode) return;
    setRefreshingCollaborations(true);
    setCollaborationsError(null);
    try {
      const items = await apiClient.listPeerCollaborations();
      setCollaborations(items);
    } catch (err) {
      setCollaborationsError(
        err instanceof Error
          ? err.message
          : 'Unable to refresh collaborations.'
      );
    } finally {
      setRefreshingCollaborations(false);
    }
  }, [isSandboxMode]);

  useEffect(() => {
    let cancelled = false;
    void fetchWorkspaceData().then((result) =>
      applyWorkspaceResult(result, () => cancelled)
    );
    return () => {
      cancelled = true;
    };
  }, [applyWorkspaceResult, fetchWorkspaceData]);

  useEffect(() => {
    if (initialLoading || activeTab !== 'requests' || !urlMatchId) return;
    const el = document.getElementById(`match-card-${urlMatchId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeTab, initialLoading, urlMatchId]);

  // Derived counts & categorized match requests
  const categorizedMatches = useMemo(() => {
    const incomingWithMeta = matchesOverview.incoming.map((m) => ({
      ...m,
      direction: 'incoming' as const,
      effectiveStatus: getEffectiveMatchStatus(m),
    }));
    const outgoingWithMeta = matchesOverview.outgoing.map((m) => ({
      ...m,
      direction: 'outgoing' as const,
      effectiveStatus: getEffectiveMatchStatus(m),
    }));
    const combined = [...incomingWithMeta, ...outgoingWithMeta].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );

    const received = incomingWithMeta
      .filter((m) => m.effectiveStatus === 'Pending')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const sent = outgoingWithMeta
      .filter((m) => m.effectiveStatus === 'Pending')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const accepted = combined.filter((m) => m.effectiveStatus === 'Accepted');
    const declined = combined.filter((m) => m.effectiveStatus === 'Declined');
    const cancelled = combined.filter((m) => m.effectiveStatus === 'Cancelled');
    const expired = combined.filter((m) => m.effectiveStatus === 'Expired');

    return {
      received,
      sent,
      accepted,
      declined,
      cancelled,
      expired,
      totalCount: combined.length,
    };
  }, [matchesOverview.incoming, matchesOverview.outgoing]);

  const pendingIncomingCount = categorizedMatches.received.length;

  const activeCollaborationsCount = useMemo(
    () => collaborations.filter((c) => c.status === 'Active').length,
    [collaborations]
  );

  const collaborationStatusCounts = useMemo(() => {
    const counts: Record<CollaborationStatusFilter, number> = {
      all: collaborations.length,
      Active: 0,
      Paused: 0,
      Completed: 0,
      Cancelled: 0,
    };
    for (const c of collaborations) {
      counts[c.status] += 1;
    }
    return counts;
  }, [collaborations]);

  const filteredCollaborations = useMemo(() => {
    const sorted = [...collaborations].sort((a, b) =>
      (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt)
    );
    if (collaborationFilter === 'all') return sorted;
    return sorted.filter((c) => c.status === collaborationFilter);
  }, [collaborationFilter, collaborations]);

  const selectedRequest = useMemo(
    () => learningRequests.find((r) => r.id === selectedRequestId) ?? null,
    [learningRequests, selectedRequestId]
  );

  // Handlers: Topic chip input helpers
  const commitDraftTopics = () => {
    const tokens = parseTopicTokens(reqTopicDraft);
    if (tokens.length > 0) {
      setReqTopics((prev) => addUniqueTokens(prev, tokens));
      setReqTopicDraft('');
    }
  };

  const handleReqTopicKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      commitDraftTopics();
    }
  };

  const toggleMethod = (
    method: string,
    list: string[],
    setter: (next: string[]) => void
  ) => {
    setter(
      list.includes(method)
        ? list.filter((m) => m !== method)
        : [...list, method]
    );
  };

  // Tab 1 Submit: Save & Find Peers
  const handleCreateLearningRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (isCreatingRequest) return;

    const chosenSubject = orderedSubjects.find(
      (s) => s.id === effectiveReqSubjectId
    );
    if (!chosenSubject) {
      addToast('Please select a subject from the academic catalog.', 'warning');
      return;
    }

    const pendingTokens = parseTopicTokens(reqTopicDraft);
    const finalTopics = addUniqueTokens(reqTopics, pendingTokens);
    if (pendingTokens.length > 0) {
      setReqTopics(finalTopics);
      setReqTopicDraft('');
    }

    if (finalTopics.length === 0) {
      addToast('Add at least one topic (e.g., Trees, Normalization).', 'warning');
      return;
    }

    if (reqDurationMins < 15 || reqDurationMins > 240) {
      addToast('Session duration must be between 15 and 240 minutes.', 'warning');
      return;
    }

    const payload: CreatePeerRequestPayload = {
      subjectId: chosenSubject.id,
      subjectName: chosenSubject.name,
      subjectCode: chosenSubject.code,
      selectedTopics: finalTopics,
      learningGoal: reqGoal,
      knowledgeLevel: reqKnowledgeLevel,
      preferredMethods: reqMethods,
      preferredLanguage: reqLanguage.trim() || 'English',
      learningFormat: reqFormat,
      mandatoryFormat: reqMandatoryFormat,
      sessionDurationMinutes: reqDurationMins,
      description: reqDescription.trim() || undefined,
    };

    if (isSandboxMode) {
      const localReq: PeerLearningRequest = {
        id: `req-${Date.now()}`,
        requesterId: currentUser.id,
        subjectId: payload.subjectId,
        subjectName: payload.subjectName,
        subjectCode: payload.subjectCode,
        selectedTopics: payload.selectedTopics,
        learningGoal: payload.learningGoal,
        knowledgeLevel: payload.knowledgeLevel,
        preferredMethods: payload.preferredMethods,
        preferredLanguage: payload.preferredLanguage,
        learningFormat: payload.learningFormat,
        mandatoryFormat: payload.mandatoryFormat,
        sessionDurationMinutes: payload.sessionDurationMinutes,
        description: payload.description,
        status: 'OPEN',
        createdAt: new Date().toISOString(),
      };
      setLearningRequests((prev) => [localReq, ...prev]);
      setSelectedRequestId(localReq.id);
      setActiveTab('recommendations');
      addToast(
        'Learning request saved locally (connect backend API to score live peers).',
        'info'
      );
      return;
    }

    setIsCreatingRequest(true);
    try {
      const created = await apiClient.createPeerLearningRequest(payload);
      setLearningRequests((prev) => [created, ...prev]);
      setSelectedRequestId(created.id);
      setActiveTab('recommendations');
      addToast('Learning request created! Loading compatible peers...', 'success');
      await loadRecommendations(created.id);
    } catch (err) {
      addToast(
        err instanceof Error
          ? err.message
          : 'Failed to create learning request.',
        'error'
      );
    } finally {
      setIsCreatingRequest(false);
    }
  };

  const handleSelectRequest = async (requestId: string) => {
    setSelectedRequestId(requestId);
    await loadRecommendations(requestId);
  };

  const handleCloseLearningRequest = async (requestId: string) => {
    if (closingRequestId) return;
    setClosingRequestId(requestId);
    try {
      if (!isSandboxMode) {
        const updated = await apiClient.closePeerLearningRequest(requestId);
        setLearningRequests((prev) =>
          prev.map((r) => (r.id === requestId ? updated : r))
        );
      } else {
        setLearningRequests((prev) =>
          prev.map((r) => (r.id === requestId ? { ...r, status: 'CLOSED' } : r))
        );
      }
      addToast('Learning request closed.', 'info');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to close request.',
        'error'
      );
    } finally {
      setClosingRequestId(null);
    }
  };

  // Public Peer Profile Modal
  const openPublicProfile = async (studentId: string) => {
    setPublicProfileModal({
      isOpen: true,
      loading: true,
      error: null,
      profile: null,
    });
    if (isSandboxMode) {
      setPublicProfileModal({
        isOpen: true,
        loading: false,
        error: 'Public peer profile preview requires backend API mode.',
        profile: null,
      });
      return;
    }
    try {
      const profile = await apiClient.getPublicPeerProfile(studentId);
      setPublicProfileModal({
        isOpen: true,
        loading: false,
        error: null,
        profile,
      });
    } catch (err) {
      setPublicProfileModal({
        isOpen: true,
        loading: false,
        error:
          err instanceof Error
            ? err.message
            : 'Unable to load public peer profile.',
        profile: null,
      });
    }
  };

  // Create Match Request
  const handleSendMatchRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!matchRequestModal || !selectedRequestId || isSendingMatch) return;
    setIsSendingMatch(true);
    try {
      const created = await apiClient.createPeerMatchRequest({
        candidateId: matchRequestModal.candidate.candidateId,
        learningRequestId: selectedRequestId,
        note: matchRequestModal.note.trim() || undefined,
      });
      setRecommendations((prev) =>
        prev.map((item) =>
          item.candidateId === matchRequestModal.candidate.candidateId
            ? {
                ...item,
                existingMatchStatus: created.status,
                existingMatchId: created.id,
              }
            : item
        )
      );
      const updatedMatches = await apiClient.listPeerMatches();
      setMatchesOverview(updatedMatches);
      addToast(
        `Match request sent to ${matchRequestModal.candidate.displayName}.`,
        'success'
      );
      setMatchRequestModal(null);
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to send match request.',
        'error'
      );
    } finally {
      setIsSendingMatch(false);
    }
  };

  // Respond to Match Request (Accept / Decline / Cancel)
  const handleRespondMatch = async (
    match: PeerMatchRequest,
    action: 'Accept' | 'Decline' | 'Cancel'
  ) => {
    if (respondingMatchId) return;
    setRespondingMatchId(match.id);
    try {
      await apiClient.respondPeerMatch(match.id, action);
      const updatedMatches = await apiClient.listPeerMatches();
      setMatchesOverview(updatedMatches);
      if (action === 'Accept') {
        void reloadCollaborations();
      }
      if (selectedRequestId) {
        void loadRecommendations(selectedRequestId);
      }
      const actionLabel =
        action === 'Accept'
          ? 'accepted'
          : action === 'Decline'
            ? 'declined'
            : 'cancelled';
      addToast(
        `Match request with ${match.peerDisplayName} ${actionLabel}.`,
        action === 'Accept' ? 'success' : 'info'
      );
    } catch (err) {
      addToast(
        err instanceof Error
          ? err.message
          : 'Unable to update match request.',
        'error'
      );
    } finally {
      setRespondingMatchId(null);
    }
  };

  // Block / Unblock Peer
  const handleConfirmBlock = async () => {
    if (!blockTarget) return;
    const { candidateId, displayName } = blockTarget;
    try {
      await apiClient.blockPeer(candidateId, blockReason.trim() || undefined);
      setRecommendations((prev) =>
        prev.filter((item) => item.candidateId !== candidateId)
      );
      setMatchesOverview((prev) => ({
        ...prev,
        blockedPeerIds: Array.from(
          new Set([...(prev.blockedPeerIds ?? []), candidateId])
        ),
      }));
      addToast(
        `${displayName} has been blocked from your peer recommendations.`,
        'info'
      );
      setBlockReason('');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to block peer.',
        'error'
      );
    }
  };

  const handleUnblockPeer = async (candidateId: string) => {
    if (unblockingId) return;
    setUnblockingId(candidateId);
    try {
      await apiClient.unblockPeer(candidateId);
      setMatchesOverview((prev) => ({
        ...prev,
        blockedPeerIds: (prev.blockedPeerIds ?? []).filter(
          (id) => id !== candidateId
        ),
      }));
      addToast('Peer unblocked.', 'success');
      if (selectedRequestId) {
        await loadRecommendations(selectedRequestId);
      }
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to unblock peer.',
        'error'
      );
    } finally {
      setUnblockingId(null);
    }
  };

  // Tab 5: Teach Topic Row & Availability Slot Editors
  const handleAddTeachRow = () => {
    const defaultSubj = orderedSubjects[0];
    setProfileTeachRows((prev) => [
      ...prev,
      {
        localId: `teach-${Date.now()}-${prev.length}`,
        subjectId: defaultSubj?.id ?? '',
        subjectCode: defaultSubj?.code ?? '',
        subjectName: defaultSubj?.name ?? '',
        topicsInput: '',
        maxTeachLevel: 'Intermediate',
        goals: ['Conceptual understanding'],
      },
    ]);
  };

  const handleUpdateTeachRowSubject = (localId: string, subjectId: string) => {
    const subj = orderedSubjects.find((s) => s.id === subjectId);
    setProfileTeachRows((prev) =>
      prev.map((row) =>
        row.localId === localId
          ? {
              ...row,
              subjectId: subj?.id ?? subjectId,
              subjectCode: subj?.code ?? '',
              subjectName: subj?.name ?? '',
            }
          : row
      )
    );
  };

  const handleAddAvailabilitySlot = () => {
    const startMinute = timeInputToMinutes(newSlotStart);
    const endMinute = timeInputToMinutes(newSlotEnd);
    if (endMinute <= startMinute) {
      addToast('End time must be after start time.', 'warning');
      return;
    }
    const tz = newSlotTimezone.trim() || 'Asia/Kolkata';
    setProfileSlots((prev) => [
      ...prev,
      {
        dayOfWeek: newSlotDay,
        startMinute,
        endMinute,
        timezone: tz,
        isActive: true,
      },
    ]);
  };

  const handleSavePeerProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (isSavingProfile) return;

    const teachTopics: TeachTopicEntry[] = profileTeachRows
      .filter((row) => row.subjectName.trim().length > 0)
      .map((row) => ({
        subjectId: row.subjectId || undefined,
        subjectCode: row.subjectCode || undefined,
        subjectName: row.subjectName.trim(),
        topics: parseTopicTokens(row.topicsInput),
        maxTeachLevel: row.maxTeachLevel,
        goals: row.goals,
      }));

    const finalLearnTopics = addUniqueTokens(
      profileLearnTopics,
      parseTopicTokens(profileLearnDraft)
    );
    if (profileLearnDraft.trim()) {
      setProfileLearnTopics(finalLearnTopics);
      setProfileLearnDraft('');
    }

    const finalLanguages = addUniqueTokens(
      profileLanguages,
      parseTopicTokens(profileLangDraft)
    );
    if (profileLangDraft.trim()) {
      setProfileLanguages(finalLanguages);
      setProfileLangDraft('');
    }

    const payload: UpsertPeerProfilePayload = {
      discoverable: profileDiscoverable,
      learningIntro: profileIntro.trim(),
      teachTopics,
      learnTopics: finalLearnTopics,
      currentKnowledgeLevel: profileKnowledgeLevel,
      preferredLearningMethods: profileMethods,
      languages: finalLanguages.length > 0 ? finalLanguages : ['English'],
      preferredFormats:
        profileFormats.length > 0 ? profileFormats : ['Online'],
      availabilitySlots: profileSlots,
    };

    if (isSandboxMode) {
      addToast(
        'Peer profile updated locally (connect backend API to persist to Neon).',
        'info'
      );
      return;
    }

    setIsSavingProfile(true);
    try {
      const updated = await apiClient.updatePeerProfile(payload);
      setPeerProfile(updated);
      hydrateProfileForm(updated);
      addToast('Smart Peer Connect profile saved!', 'success');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to save peer profile.',
        'error'
      );
    } finally {
      setIsSavingProfile(false);
    }
  };

  const tabs: Array<{
    id: PeerConnectTab;
    label: string;
    count?: number;
  }> = [
    { id: 'find', label: 'Find a Peer' },
    {
      id: 'recommendations',
      label: 'Recommended Peers',
      count: recommendations.length > 0 ? recommendations.length : undefined,
    },
    {
      id: 'requests',
      label: 'My Match Requests',
      count: pendingIncomingCount > 0 ? pendingIncomingCount : undefined,
    },
    {
      id: 'collaborations',
      label: 'Active Collaborations',
      count:
        activeCollaborationsCount > 0 ? activeCollaborationsCount : undefined,
    },
    { id: 'profile', label: 'My Peer Profile' },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--color-primary)]/45 bg-[var(--color-primary-container)] px-3 py-1 text-xs font-semibold text-[var(--color-on-primary-container)]">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Explainable Peer Matching</span>
          </div>
          <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-[var(--color-text-primary)] sm:text-[28px]">
            Smart Peer Connect
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Describe what you want to learn, review compatibility explanations,
            and collaborate with peers who fit your schedule and learning style.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold ${
              profileDiscoverable
                ? 'border-[var(--color-accent)]/45 bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]'
                : 'border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-muted)]'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                profileDiscoverable
                  ? 'bg-[var(--color-accent)]'
                  : 'bg-[var(--color-text-muted)]'
              }`}
            />
            {profileDiscoverable ? 'Discoverable to Peers' : 'Discovery Paused'}
          </span>

          <button
            type="button"
            onClick={() => void loadWorkspace()}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] shadow-[var(--shadow-xs)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-bg-subtle)] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Tab Navigation */}
      <nav
        aria-label="Smart Peer Connect sections"
        className="flex flex-wrap items-center gap-2 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-2 shadow-[var(--shadow-card)]"
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-colors duration-[120ms] ease-out cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)] ${
                isActive
                  ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)] shadow-[var(--shadow-xs)]'
                  : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span
                  className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 tabular-nums text-[11px] font-bold ${
                    isActive
                      ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)]'
                      : 'bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Initial Load / Error Banner */}
      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[var(--color-warning)]/35 bg-[var(--color-warning-soft)] px-4 py-3 text-sm text-[var(--color-text-primary)]"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle
              className="h-4 w-4 shrink-0 text-[var(--color-warning)]"
              aria-hidden="true"
            />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadWorkspace()}
            className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {initialLoading ? (
        <LoadingState count={3} variant="cards" />
      ) : (
        <>
          {/* TAB 1: FIND A PEER */}
          {activeTab === 'find' && (
            <div className="grid gap-6 lg:grid-cols-12">
              <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] sm:p-6 lg:col-span-8">
                <div className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-border)] pb-4">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                      Guided Learning Request
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                      Tell us your subject, topics, and preferences to compute
                      ranked peer compatibility.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-secondary-container)] px-3 py-1 text-[11px] font-semibold text-[var(--color-on-secondary-container)]">
                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    {orderedSubjects.length} catalog subjects
                  </span>
                </div>

                {orderedSubjects.length === 0 ? (
                  <EmptyState
                    icon={<BookOpen className="h-6 w-6" />}
                    title="Academic catalog has no subjects yet"
                    description="Ask your department administrator to configure subjects for your branch and semester before creating a peer request."
                  />
                ) : (
                  <form
                    onSubmit={handleCreateLearningRequest}
                    className="space-y-5"
                  >
                    {/* Subject + Goal */}
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="peer-req-subject"
                          className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                        >
                          Subject <span className="text-[var(--color-error)]">*</span>
                        </label>
                        <select
                          id="peer-req-subject"
                          value={effectiveReqSubjectId}
                          onChange={(e) => setReqSubjectId(e.target.value)}
                          className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2.5 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                        >
                          {orderedSubjects.map((subj) => (
                            <option key={subj.id} value={subj.id}>
                              {subj.code} — {subj.name} (Sem {subj.semesterNumber}
                              {subj.branchCode ? ` · ${subj.branchCode}` : ''})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="peer-req-goal"
                          className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                        >
                          Learning Goal
                        </label>
                        <select
                          id="peer-req-goal"
                          value={reqGoal}
                          onChange={(e) =>
                            setReqGoal(e.target.value as LearningGoal)
                          }
                          className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2.5 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                        >
                          {LEARNING_GOALS.map((goal) => (
                            <option key={goal} value={goal}>
                              {goal}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Topics Tag/Comma input */}
                    <div>
                      <label
                        htmlFor="peer-req-topics"
                        className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                      >
                        Topics <span className="text-[var(--color-error)]">*</span>
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="peer-req-topics"
                          type="text"
                          value={reqTopicDraft}
                          onChange={(e) => setReqTopicDraft(e.target.value)}
                          onKeyDown={handleReqTopicKeyDown}
                          onBlur={commitDraftTopics}
                          placeholder="Type a topic (e.g. Binary Trees, Normalization) and press Enter or comma"
                          className="flex-1 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                        />
                        <button
                          type="button"
                          onClick={commitDraftTopics}
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Add</span>
                        </button>
                      </div>
                      {reqTopics.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {reqTopics.map((topic) => (
                            <span
                              key={topic}
                              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-primary)]/45 bg-[var(--color-primary-container)] px-3 py-1 text-xs font-medium text-[var(--color-on-primary-container)]"
                            >
                              <span>{topic}</span>
                              <button
                                type="button"
                                aria-label={`Remove ${topic}`}
                                onClick={() =>
                                  setReqTopics((prev) =>
                                    prev.filter((t) => t !== topic)
                                  )
                                }
                                className="rounded-full p-0.5 hover:bg-[var(--color-bg-surface)]/70 cursor-pointer"
                              >
                                <X className="h-3 w-3" aria-hidden="true" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Knowledge Level + Duration + Language */}
                    <div className="grid gap-4 sm:grid-cols-3">
                      <div>
                        <span className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]">
                          Current Knowledge Level
                        </span>
                        <div className="grid grid-cols-3 gap-1.5">
                          {KNOWLEDGE_LEVELS.map((level) => (
                            <button
                              key={level}
                              type="button"
                              onClick={() => setReqKnowledgeLevel(level)}
                              aria-pressed={reqKnowledgeLevel === level}
                              className={`rounded-[var(--radius-input)] border px-2 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                                reqKnowledgeLevel === level
                                  ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                                  : 'border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-container)]'
                              }`}
                            >
                              {level}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="peer-req-language"
                          className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                        >
                          Preferred Language
                        </label>
                        <input
                          id="peer-req-language"
                          type="text"
                          value={reqLanguage}
                          onChange={(e) => setReqLanguage(e.target.value)}
                          placeholder="English"
                          className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="peer-req-duration"
                          className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                        >
                          Duration (15–240 mins)
                        </label>
                        <input
                          id="peer-req-duration"
                          type="number"
                          min={15}
                          max={240}
                          step={15}
                          value={reqDurationMins}
                          onChange={(e) =>
                            setReqDurationMins(Number(e.target.value) || 60)
                          }
                          className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                        />
                      </div>
                    </div>

                    {/* Preferred Learning Methods */}
                    <div>
                      <span className="mb-2 block text-xs font-semibold text-[var(--color-text-primary)]">
                        Preferred Learning Methods
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {LEARNING_METHODS.map((method) => {
                          const checked = reqMethods.includes(method);
                          return (
                            <label
                              key={method}
                              className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                                checked
                                  ? 'border-[var(--color-accent)]/60 bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]'
                                  : 'border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-container)]'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  toggleMethod(method, reqMethods, setReqMethods)
                                }
                                className="h-3.5 w-3.5 rounded accent-[var(--color-accent)]"
                              />
                              <span>{method}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    {/* Format + Mandatory toggle */}
                    <div className="grid gap-4 sm:grid-cols-2 sm:items-end">
                      <div>
                        <label
                          htmlFor="peer-req-format"
                          className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                        >
                          Learning Format
                        </label>
                        <select
                          id="peer-req-format"
                          value={reqFormat}
                          onChange={(e) =>
                            setReqFormat(e.target.value as PeerLearningFormat)
                          }
                          className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2.5 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                        >
                          {LEARNING_FORMATS.map((fmt) => (
                            <option key={fmt} value={fmt}>
                              {fmt}
                            </option>
                          ))}
                        </select>
                      </div>

                      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3.5 py-2.5">
                        <div>
                          <p className="text-xs font-semibold text-[var(--color-text-primary)]">
                            Mandatory format filter
                          </p>
                          <p className="text-[11px] text-[var(--color-text-muted)]">
                            Only show peers who support this format
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          checked={reqMandatoryFormat}
                          onChange={(e) =>
                            setReqMandatoryFormat(e.target.checked)
                          }
                          className="h-4 w-4 rounded accent-[var(--color-primary)]"
                        />
                      </label>
                    </div>

                    {/* Optional Description */}
                    <div>
                      <label
                        htmlFor="peer-req-desc"
                        className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                      >
                        Optional Description
                      </label>
                      <textarea
                        id="peer-req-desc"
                        rows={3}
                        value={reqDescription}
                        onChange={(e) => setReqDescription(e.target.value)}
                        placeholder="Share what you want to cover, exam deadline, or how you like to structure study sessions..."
                        className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] pt-4">
                      <p className="flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
                        <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          Uses your {profileSlots.length} saved availability{' '}
                          {profileSlots.length === 1 ? 'slot' : 'slots'} from{' '}
                          <button
                            type="button"
                            onClick={() => setActiveTab('profile')}
                            className="font-semibold text-[var(--color-info)] underline cursor-pointer"
                          >
                            My Peer Profile
                          </button>
                          .
                        </span>
                      </p>

                      <button
                        type="submit"
                        disabled={isCreatingRequest}
                        className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-5 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
                      >
                        {isCreatingRequest ? (
                          <Loader2
                            className="h-4 w-4 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <Sparkles className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>Save & Find Peers</span>
                      </button>
                    </div>
                  </form>
                )}
              </section>

              {/* Sidebar: Recent Learning Requests */}
              <aside className="space-y-4 lg:col-span-4">
                <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)]">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-base font-bold text-[var(--color-text-primary)]">
                      Your Learning Requests
                    </h2>
                    <span className="rounded-full bg-[var(--color-surface-container)] px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[var(--color-text-secondary)]">
                      {learningRequests.length}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                    Select any request to inspect ranked peer recommendations.
                  </p>

                  {learningRequests.length === 0 ? (
                    <div className="mt-4 rounded-[var(--radius-input)] border border-dashed border-[var(--color-border-strong)] bg-[var(--color-bg-subtle)] p-4 text-center text-xs text-[var(--color-text-muted)]">
                      No learning requests created yet. Submit the form to get
                      ranked matches.
                    </div>
                  ) : (
                    <div className="mt-4 space-y-3">
                      {learningRequests.map((req) => (
                        <div
                          key={req.id}
                          className={`rounded-[var(--radius-input)] border p-3.5 transition-colors ${
                            selectedRequestId === req.id
                              ? 'border-[var(--color-primary)] bg-[var(--color-primary-container)]/35'
                              : 'border-[var(--color-border)] bg-[var(--color-bg-subtle)]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-[var(--color-text-primary)]">
                                {req.subjectCode
                                  ? `${req.subjectCode} · `
                                  : ''}
                                {req.subjectName}
                              </p>
                              <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                                {req.learningGoal} · {req.knowledgeLevel}
                              </p>
                            </div>
                            <StatusBadge status={req.status} />
                          </div>

                          {req.selectedTopics.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1">
                              {req.selectedTopics.slice(0, 3).map((topic) => (
                                <SubjectBadge
                                  key={topic}
                                  label={topic}
                                  size="sm"
                                />
                              ))}
                              {req.selectedTopics.length > 3 && (
                                <span className="text-[11px] text-[var(--color-text-muted)]">
                                  +{req.selectedTopics.length - 3} more
                                </span>
                              )}
                            </div>
                          )}

                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                void handleSelectRequest(req.id);
                                setActiveTab('recommendations');
                              }}
                              className="inline-flex items-center gap-1 rounded-full bg-[var(--color-primary)] px-3 py-1 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] cursor-pointer"
                            >
                              <Sparkles className="h-3 w-3" aria-hidden="true" />
                              <span>View Peers</span>
                            </button>

                            {req.status === 'OPEN' && (
                              <button
                                type="button"
                                disabled={closingRequestId === req.id}
                                onClick={() =>
                                  void handleCloseLearningRequest(req.id)
                                }
                                className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1 text-xs font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-container)] cursor-pointer"
                              >
                                {closingRequestId === req.id
                                  ? 'Closing...'
                                  : 'Close'}
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </aside>
            </div>
          )}

          {/* TAB 2: RECOMMENDED PEERS */}
          {activeTab === 'recommendations' && (
            <div className="space-y-5">
              {/* Request Selector Bar */}
              <section className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                  <label
                    htmlFor="rec-request-select"
                    className="shrink-0 text-xs font-semibold text-[var(--color-text-primary)]"
                  >
                    Learning Request:
                  </label>
                  {learningRequests.length > 0 ? (
                    <select
                      id="rec-request-select"
                      value={selectedRequestId}
                      onChange={(e) => void handleSelectRequest(e.target.value)}
                      className="w-full max-w-xl rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                    >
                      {learningRequests.map((req) => (
                        <option key={req.id} value={req.id}>
                          {req.subjectCode ? `${req.subjectCode} · ` : ''}
                          {req.subjectName} — {req.learningGoal} ({req.status})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="text-sm text-[var(--color-text-muted)]">
                      No learning requests yet
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {selectedRequest && (
                    <button
                      type="button"
                      onClick={() => void loadRecommendations(selectedRequest.id)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3.5 py-2 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-surface-container)] cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Recompute</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTab('find')}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>New Request</span>
                  </button>
                </div>
              </section>

              {/* Compatibility Note */}
              <div className="flex items-start gap-2.5 rounded-[var(--radius-input)] border border-[var(--color-primary)]/35 bg-[var(--color-primary-soft)] px-4 py-3 text-xs text-[var(--color-text-secondary)]">
                <Info
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-info)]"
                  aria-hidden="true"
                />
                <span>
                  Compatibility percentages reflect weighted topic, schedule,
                  learning goal, knowledge level, and preference alignment. Only
                  privacy-safe public peer details are displayed.
                </span>
              </div>

              {!selectedRequest ? (
                <EmptyState
                  icon={<Sparkles className="h-6 w-6" />}
                  title="Create a learning request first"
                  description="Pick a subject and topics in Find a Peer to see ranked peer recommendations with transparent match explanations."
                  actionLabel="Create Learning Request"
                  onAction={() => setActiveTab('find')}
                />
              ) : recommendationsLoading ? (
                <LoadingState count={3} variant="cards" />
              ) : recommendationsError ? (
                <EmptyState
                  icon={<AlertCircle className="h-6 w-6" />}
                  title="Could not load peer recommendations"
                  description={recommendationsError}
                  actionLabel="Retry"
                  onAction={() => void loadRecommendations(selectedRequest.id)}
                />
              ) : recommendations.length === 0 ? (
                <EmptyState
                  icon={<Users className="h-6 w-6" />}
                  title="No eligible peers found yet"
                  description="No discoverable peers matched this subject/format right now. Try relaxing the mandatory format filter or updating your availability slots."
                  actionLabel="Adjust Request"
                  onAction={() => setActiveTab('find')}
                />
              ) : (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {recommendations.map((candidate) => {
                    const isExpanded =
                      expandedCandidateId === candidate.candidateId;
                    const alreadyRequested = Boolean(
                      candidate.existingMatchStatus &&
                        candidate.existingMatchStatus !== 'Declined' &&
                        candidate.existingMatchStatus !== 'Cancelled' &&
                        candidate.existingMatchStatus !== 'Expired'
                    );

                    return (
                      <article
                        key={candidate.candidateId}
                        className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] transition-colors hover:border-[var(--color-border-strong)]"
                      >
                        <div>
                          {/* Score & Compatibility Band */}
                          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-input)] border border-[var(--color-secondary)]/45 bg-[linear-gradient(135deg,rgba(154,208,255,0.22),rgba(199,210,254,0.34))] px-3 py-2">
                            <div className="flex items-center gap-2">
                              <Sparkles
                                className="h-4 w-4 shrink-0 text-[var(--color-text-primary)]"
                                aria-hidden="true"
                              />
                              <span className="text-xs font-semibold text-[var(--color-text-primary)]">
                                Compatibility:{' '}
                                <span className="tabular-nums font-bold">
                                  {candidate.score}%
                                </span>
                              </span>
                            </div>
                            <span
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${BAND_BADGE_CLASSES[candidate.band]}`}
                            >
                              {candidate.band}
                            </span>
                          </div>

                          {/* Privacy-Safe Identity */}
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-3">
                              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,rgba(154,208,255,0.45),rgba(199,210,254,0.55))] text-sm font-bold text-[var(--color-text-primary)] ring-1 ring-[var(--color-primary)]/40">
                                {getInitials(candidate.displayName)}
                              </div>
                              <div className="min-w-0">
                                <h3 className="truncate text-base font-semibold text-[var(--color-text-primary)]">
                                  {candidate.displayName}
                                </h3>
                                {(candidate.branch || candidate.semester) && (
                                  <p className="text-xs font-medium text-[var(--color-text-muted)]">
                                    {[
                                      candidate.branch,
                                      candidate.semester
                                        ? `Semester ${candidate.semester}`
                                        : null,
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </p>
                                )}
                              </div>
                            </div>

                            {candidate.existingMatchStatus && (
                              <span
                                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${MATCH_STATUS_BADGE_CLASSES[candidate.existingMatchStatus]}`}
                              >
                                {candidate.existingMatchStatus}
                              </span>
                            )}
                          </div>

                          {/* Availability Overlap Summary */}
                          <div className="mt-3.5 flex items-center gap-2 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-xs text-[var(--color-text-secondary)]">
                            <Clock
                              className="h-3.5 w-3.5 shrink-0 text-[var(--color-info)]"
                              aria-hidden="true"
                            />
                            <span>{candidate.overlapSummary}</span>
                          </div>

                          {/* Matched Expertise Topics */}
                          {(candidate.matchedTopics.length > 0 ||
                            candidate.relatedTopicsMatched.length > 0) && (
                            <div className="mt-3.5">
                              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                                Relevant Topics
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {candidate.matchedTopics.map((topic) => (
                                  <SubjectBadge
                                    key={`exact-${topic}`}
                                    label={topic}
                                    size="sm"
                                  />
                                ))}
                                {candidate.relatedTopicsMatched.map((topic) => (
                                  <SubjectBadge
                                    key={`rel-${topic}`}
                                    label={`${topic} (related)`}
                                    size="sm"
                                    active={false}
                                  />
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Reasons (2-3) */}
                          {candidate.reasons.length > 0 && (
                            <div className="mt-3.5 space-y-1.5">
                              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                                Why you match
                              </p>
                              <ul className="space-y-1">
                                {candidate.reasons.slice(0, 3).map((reason) => (
                                  <li
                                    key={reason}
                                    className="flex items-start gap-1.5 text-xs text-[var(--color-text-secondary)]"
                                  >
                                    <CheckCircle2
                                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-success)]"
                                      aria-hidden="true"
                                    />
                                    <span>{reason}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {/* Limitations */}
                          {candidate.limitations.length > 0 && (
                            <div className="mt-3 rounded-[var(--radius-input)] border border-[var(--color-warning)]/25 bg-[var(--color-warning-soft)]/60 px-3 py-2">
                              <p className="text-[11px] font-semibold text-[var(--color-warning)]">
                                Notes / Limitations
                              </p>
                              <ul className="mt-1 space-y-0.5 text-[11px] text-[var(--color-text-secondary)]">
                                {candidate.limitations.map((note) => (
                                  <li key={note}>• {note}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {/* Optional Criterion Breakdown Toggle */}
                          <div className="mt-3">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedCandidateId(
                                  isExpanded ? null : candidate.candidateId
                                )
                              }
                              className="text-[11px] font-semibold text-[var(--color-info)] hover:underline cursor-pointer"
                            >
                              {isExpanded
                                ? 'Hide score breakdown'
                                : 'View score breakdown'}
                            </button>

                            {isExpanded && (
                              <div className="mt-2 grid grid-cols-2 gap-2 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-2.5 text-[11px]">
                                {Object.entries(candidate.criterionScores).map(
                                  ([key, val]) => (
                                    <div
                                      key={key}
                                      className="flex items-center justify-between gap-1"
                                    >
                                      <span className="truncate text-[var(--color-text-muted)]">
                                        {formatCriterionLabel(key)}
                                      </span>
                                      <span className="tabular-nums font-semibold text-[var(--color-text-primary)]">
                                        {val !== null ? `${val}%` : 'N/A'}
                                      </span>
                                    </div>
                                  )
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Actions */}
                        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-3.5">
                          <button
                            type="button"
                            onClick={() =>
                              void openPublicProfile(candidate.candidateId)
                            }
                            className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-2 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>View Profile</span>
                          </button>

                          <button
                            type="button"
                            disabled={alreadyRequested}
                            onClick={() =>
                              setMatchRequestModal({ candidate, note: '' })
                            }
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--color-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer"
                          >
                            <Send className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {alreadyRequested
                                ? candidate.existingMatchStatus
                                : 'Request Match'}
                            </span>
                          </button>

                          <button
                            type="button"
                            title="Block peer from recommendations"
                            aria-label={`Block ${candidate.displayName}`}
                            onClick={() => {
                              setBlockReason('');
                              setBlockTarget({
                                candidateId: candidate.candidateId,
                                displayName: candidate.displayName,
                              });
                            }}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-muted)] hover:border-[var(--color-error)]/40 hover:bg-[var(--color-error-container)] hover:text-[var(--color-error)] cursor-pointer"
                          >
                            <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {/* Blocked Peers Management (when any blocked) */}
              {(matchesOverview.blockedPeerIds?.length ?? 0) > 0 && (
                <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldAlert
                        className="h-4 w-4 text-[var(--color-text-muted)]"
                        aria-hidden="true"
                      />
                      <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">
                        Blocked Peers ({matchesOverview.blockedPeerIds?.length})
                      </h3>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {matchesOverview.blockedPeerIds?.map((blockedId) => (
                        <button
                          key={blockedId}
                          type="button"
                          disabled={unblockingId === blockedId}
                          onClick={() => void handleUnblockPeer(blockedId)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-1 text-xs font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-container)] cursor-pointer"
                        >
                          <span>
                            {unblockingId === blockedId
                              ? 'Unblocking...'
                              : `Unblock ${blockedId.slice(0, 10)}`}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </section>
              )}
            </div>
          )}

          {/* TAB 3: MY MATCH REQUESTS */}
          {activeTab === 'requests' && (
            <div className="space-y-6">
              {/* Sub-tab Category Filter */}
              <div className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                    Match Request Lifecycle
                  </h2>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Review incoming invitations, manage pending sent requests, and track accepted or historical matches.
                  </p>
                </div>

                <div
                  role="tablist"
                  aria-label="Filter match requests by category"
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {(
                    [
                      {
                        id: 'all',
                        label: 'All',
                        count: categorizedMatches.totalCount,
                      },
                      {
                        id: 'received',
                        label: 'Received',
                        count: categorizedMatches.received.length,
                      },
                      {
                        id: 'sent',
                        label: 'Sent',
                        count: categorizedMatches.sent.length,
                      },
                      {
                        id: 'accepted',
                        label: 'Accepted',
                        count: categorizedMatches.accepted.length,
                      },
                      {
                        id: 'declined',
                        label: 'Declined',
                        count: categorizedMatches.declined.length,
                      },
                      {
                        id: 'cancelled_expired',
                        label: 'Cancelled & Expired',
                        count:
                          categorizedMatches.cancelled.length +
                          categorizedMatches.expired.length,
                      },
                    ] as const
                  ).map((pill) => {
                    const selected = requestFilter === pill.id;
                    return (
                      <button
                        key={pill.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => setRequestFilter(pill.id)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          selected
                            ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                            : 'border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-container)]'
                        }`}
                      >
                        <span>{pill.label}</span>
                        <span className="rounded-full bg-[var(--color-bg-surface)]/80 px-1.5 py-0.2 text-[10px] tabular-nums text-[var(--color-text-primary)]">
                          {pill.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {categorizedMatches.totalCount === 0 ? (
                <EmptyState
                  icon={<Handshake className="h-6 w-6" />}
                  title="No match requests yet"
                  description="Browse your Recommended Peers to send a match invitation, or keep your profile discoverable to receive incoming requests."
                  actionLabel="View Recommendations"
                  onAction={() => setActiveTab('recommendations')}
                />
              ) : (
                <div className="space-y-6">
                  {(
                    [
                      {
                        key: 'received',
                        title: 'Received Requests',
                        subtitle:
                          'Pending peer invitations awaiting your response.',
                        items: categorizedMatches.received,
                        visible:
                          requestFilter === 'all' ||
                          requestFilter === 'received',
                        emptyTitle: 'No pending received requests',
                        emptyDescription:
                          'New incoming invitations from classmates will appear here.',
                      },
                      {
                        key: 'sent',
                        title: 'Sent Requests',
                        subtitle:
                          'Pending invitations you have sent to peers.',
                        items: categorizedMatches.sent,
                        visible:
                          requestFilter === 'all' || requestFilter === 'sent',
                        emptyTitle: 'No pending sent requests',
                        emptyDescription:
                          'Browse Recommended Peers to send a new collaboration request.',
                      },
                      {
                        key: 'accepted',
                        title: 'Accepted Requests',
                        subtitle:
                          'Confirmed matches that have an active or historical collaboration workspace.',
                        items: categorizedMatches.accepted,
                        visible:
                          requestFilter === 'all' ||
                          requestFilter === 'accepted',
                        emptyTitle: 'No accepted requests yet',
                        emptyDescription:
                          'Accepted match requests appear here with quick access to their collaboration.',
                      },
                      {
                        key: 'declined',
                        title: 'Declined Requests',
                        subtitle: 'Requests that were declined.',
                        items: categorizedMatches.declined,
                        visible:
                          requestFilter === 'all' ||
                          requestFilter === 'declined',
                        emptyTitle: 'No declined requests',
                        emptyDescription: 'Declined match history appears here.',
                      },
                      {
                        key: 'cancelled',
                        title: 'Cancelled Requests',
                        subtitle:
                          'Invitations cancelled by the sender before acceptance.',
                        items: categorizedMatches.cancelled,
                        visible:
                          requestFilter === 'all' ||
                          requestFilter === 'cancelled_expired',
                        emptyTitle: 'No cancelled requests',
                        emptyDescription:
                          'Cancelled match requests appear here.',
                      },
                      {
                        key: 'expired',
                        title: 'Expired Requests',
                        subtitle:
                          'Pending invitations whose response window elapsed.',
                        items: categorizedMatches.expired,
                        visible:
                          requestFilter === 'all' ||
                          requestFilter === 'cancelled_expired',
                        emptyTitle: 'No expired requests',
                        emptyDescription: 'Expired match history appears here.',
                      },
                    ] as const
                  )
                    .filter((section) => {
                      if (!section.visible) return false;
                      if (requestFilter === 'all') {
                        return (
                          section.items.length > 0 ||
                          section.key === 'received' ||
                          section.key === 'sent'
                        );
                      }
                      return true;
                    })
                    .map((section) => (
                      <section key={section.key} className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h3 className="font-display text-base font-bold text-[var(--color-text-primary)]">
                              {section.title}
                            </h3>
                            <p className="text-xs text-[var(--color-text-muted)]">
                              {section.subtitle}
                            </p>
                          </div>
                          <span className="rounded-full bg-[var(--color-secondary-container)] px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[var(--color-on-secondary-container)]">
                            {section.items.length}
                          </span>
                        </div>

                        {section.items.length === 0 ? (
                          <EmptyState
                            icon={<Handshake className="h-5 w-5" />}
                            title={section.emptyTitle}
                            description={section.emptyDescription}
                          />
                        ) : (
                          <div className="grid gap-4 md:grid-cols-2">
                            {section.items.map((req) => {
                              const isHighlighted = urlMatchId === req.id;
                              const isIncoming = req.direction === 'incoming';
                              const targetPeerId =
                                req.peerId ||
                                (isIncoming
                                  ? req.requesterId
                                  : req.candidateId);
                              const expiryInfo = getMatchExpiryInfo(
                                req.expiresAt
                              );
                              const effectiveStatus = req.effectiveStatus;
                              const linkedCollaboration = collaborations.find(
                                (c) => c.matchId === req.id
                              );

                              return (
                                <article
                                  key={req.id}
                                  id={`match-card-${req.id}`}
                                  className={`flex flex-col justify-between rounded-[var(--radius-card)] border bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)] transition-shadow ${
                                    isHighlighted
                                      ? 'border-[var(--color-primary)] ring-2 ring-[var(--color-primary-ring)]'
                                      : 'border-[var(--color-border)]'
                                  }`}
                                >
                                  <div>
                                    <div className="flex flex-wrap items-start justify-between gap-2">
                                      <div>
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <h4 className="text-base font-semibold text-[var(--color-text-primary)]">
                                            {req.peerDisplayName}
                                          </h4>
                                          <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--color-text-muted)]">
                                            {isIncoming ? 'Incoming' : 'Sent'}
                                          </span>
                                          {isHighlighted && (
                                            <span className="rounded-full bg-[var(--color-primary-container)] px-2 py-0.5 text-[10px] font-semibold text-[var(--color-on-primary-container)]">
                                              Selected
                                            </span>
                                          )}
                                        </div>
                                        <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                                          {[
                                            req.peerBranch,
                                            req.peerSemester
                                              ? `Sem ${req.peerSemester}`
                                              : null,
                                            req.subjectCode
                                              ? `${req.subjectCode} · ${req.subjectName ?? ''}`
                                              : req.subjectName,
                                          ]
                                            .filter(Boolean)
                                            .join(' · ')}
                                        </p>
                                      </div>

                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {req.compatibilityScore > 0 && (
                                          <span
                                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${BAND_BADGE_CLASSES[req.compatibilityBand]}`}
                                          >
                                            {req.compatibilityScore}% ·{' '}
                                            {req.compatibilityBand}
                                          </span>
                                        )}
                                        <span
                                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${MATCH_STATUS_BADGE_CLASSES[effectiveStatus]}`}
                                        >
                                          {effectiveStatus}
                                        </span>
                                      </div>
                                    </div>

                                    {(req.learningGoal ||
                                      req.learningFormat ||
                                      (req.selectedTopics &&
                                        req.selectedTopics.length > 0)) && (
                                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                                        {req.learningGoal && (
                                          <SubjectBadge
                                            label={req.learningGoal}
                                            size="sm"
                                            active={false}
                                          />
                                        )}
                                        {req.learningFormat && (
                                          <StatusBadge
                                            status={req.learningFormat}
                                          />
                                        )}
                                        {req.selectedTopics?.map((topic) => (
                                          <SubjectBadge
                                            key={topic}
                                            label={topic}
                                            size="sm"
                                          />
                                        ))}
                                      </div>
                                    )}

                                    {req.note && (
                                      <p className="mt-2.5 rounded-[var(--radius-input)] bg-[var(--color-bg-subtle)] px-3 py-2 text-xs text-[var(--color-text-secondary)]">
                                        “{req.note}”
                                      </p>
                                    )}

                                    {req.explanationReasons.length > 0 && (
                                      <ul className="mt-2.5 space-y-1">
                                        {req.explanationReasons
                                          .slice(0, 3)
                                          .map((reason) => (
                                            <li
                                              key={reason}
                                              className="flex items-start gap-1.5 text-xs text-[var(--color-text-secondary)]"
                                            >
                                              <CheckCircle2
                                                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-success)]"
                                                aria-hidden="true"
                                              />
                                              <span>{reason}</span>
                                            </li>
                                          ))}
                                      </ul>
                                    )}

                                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] tabular-nums text-[var(--color-text-muted)]">
                                      <span className="inline-flex items-center gap-1">
                                        <Calendar
                                          className="h-3 w-3"
                                          aria-hidden="true"
                                        />
                                        Requested{' '}
                                        {formatShortDateTime(req.createdAt)}
                                      </span>
                                      {req.status === 'Pending' && (
                                        <span
                                          className={`inline-flex items-center gap-1 font-medium ${
                                            expiryInfo.isExpired
                                              ? 'text-[var(--color-error)]'
                                              : 'text-[var(--color-warning)]'
                                          }`}
                                        >
                                          <Clock
                                            className="h-3 w-3"
                                            aria-hidden="true"
                                          />
                                          {expiryInfo.label}
                                        </span>
                                      )}
                                      {req.respondedAt &&
                                        req.status !== 'Pending' && (
                                          <span>
                                            Updated{' '}
                                            {formatShortDateTime(
                                              req.respondedAt
                                            )}
                                          </span>
                                        )}
                                    </div>
                                  </div>

                                  <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-3">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void openPublicProfile(targetPeerId)
                                      }
                                      className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] cursor-pointer"
                                    >
                                      <Eye
                                        className="h-3.5 w-3.5"
                                        aria-hidden="true"
                                      />
                                      <span>View Profile</span>
                                    </button>

                                    {isIncoming &&
                                      effectiveStatus === 'Pending' && (
                                        <>
                                          <button
                                            type="button"
                                            disabled={
                                              respondingMatchId === req.id
                                            }
                                            onClick={() =>
                                              void handleRespondMatch(
                                                req,
                                                'Accept'
                                              )
                                            }
                                            className="inline-flex items-center gap-1 rounded-full bg-[var(--color-accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-on-tertiary)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                                          >
                                            <Check
                                              className="h-3.5 w-3.5"
                                              aria-hidden="true"
                                            />
                                            <span>Accept</span>
                                          </button>
                                          <button
                                            type="button"
                                            disabled={
                                              respondingMatchId === req.id
                                            }
                                            onClick={() =>
                                              void handleRespondMatch(
                                                req,
                                                'Decline'
                                              )
                                            }
                                            className="inline-flex items-center gap-1 rounded-full border border-[var(--color-error)]/30 bg-[var(--color-error-container)]/70 px-3.5 py-1.5 text-xs font-semibold text-[var(--color-on-error-container)] hover:bg-[var(--color-error-container)] disabled:opacity-50 cursor-pointer"
                                          >
                                            <X
                                              className="h-3.5 w-3.5"
                                              aria-hidden="true"
                                            />
                                            <span>Decline</span>
                                          </button>
                                        </>
                                      )}

                                    {!isIncoming &&
                                      effectiveStatus === 'Pending' && (
                                        <button
                                          type="button"
                                          disabled={
                                            respondingMatchId === req.id
                                          }
                                          onClick={() =>
                                            void handleRespondMatch(
                                              req,
                                              'Cancel'
                                            )
                                          }
                                          className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-container)] disabled:opacity-50 cursor-pointer"
                                        >
                                          <XCircle
                                            className="h-3.5 w-3.5"
                                            aria-hidden="true"
                                          />
                                          <span>Cancel Request</span>
                                        </button>
                                      )}

                                    {effectiveStatus === 'Accepted' && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (linkedCollaboration) {
                                            openCollaborationDetail(
                                              linkedCollaboration.id
                                            );
                                          } else {
                                            setActiveTab('collaborations');
                                            void reloadCollaborations();
                                          }
                                        }}
                                        className="inline-flex items-center gap-1 rounded-full bg-[var(--color-primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-xs)] hover:bg-[var(--color-primary-hover)] cursor-pointer"
                                      >
                                        <span>Open Collaboration</span>
                                        <ArrowUpRight
                                          className="h-3.5 w-3.5"
                                          aria-hidden="true"
                                        />
                                      </button>
                                    )}
                                  </div>
                                </article>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: ACTIVE COLLABORATIONS */}
          {activeTab === 'collaborations' && (
            <div className="space-y-5">
              {/* Filter Toolbar */}
              <div className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                    Peer Collaborations
                  </h2>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Manage active study partnerships, schedule sessions, and share post-collaboration feedback.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div
                    role="tablist"
                    aria-label="Filter collaborations by status"
                    className="flex flex-wrap items-center gap-1.5"
                  >
                    <Filter
                      className="mr-0.5 h-3.5 w-3.5 text-[var(--color-text-muted)]"
                      aria-hidden="true"
                    />
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'Active', label: 'Active' },
                        { id: 'Paused', label: 'Paused' },
                        { id: 'Completed', label: 'Completed' },
                        { id: 'Cancelled', label: 'Cancelled' },
                      ] as const
                    ).map((filterOption) => {
                      const active = collaborationFilter === filterOption.id;
                      const count = collaborationStatusCounts[filterOption.id];
                      return (
                        <button
                          key={filterOption.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() =>
                            setCollaborationFilter(filterOption.id)
                          }
                          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                            active
                              ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                              : 'border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-container)]'
                          }`}
                        >
                          <span>{filterOption.label}</span>
                          <span className="rounded-full bg-[var(--color-bg-surface)]/80 px-1.5 py-0.2 text-[10px] tabular-nums text-[var(--color-text-primary)]">
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    disabled={refreshingCollaborations}
                    onClick={() => void reloadCollaborations()}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${refreshingCollaborations ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>Sync</span>
                  </button>
                </div>
              </div>

              {collaborationsError && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)]/65 px-4 py-3 text-sm text-[var(--color-on-error-container)]"
                >
                  <div className="flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{collaborationsError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void reloadCollaborations()}
                    className="rounded-full border border-[var(--color-error)]/35 bg-[var(--color-bg-surface)] px-3 py-1 text-xs font-semibold text-[var(--color-error)] cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              )}

              {filteredCollaborations.length === 0 ? (
                <EmptyState
                  icon={<UserCheck className="h-6 w-6" />}
                  title={
                    collaborations.length === 0
                      ? 'No peer collaborations yet'
                      : `No ${collaborationFilter.toLowerCase()} collaborations`
                  }
                  description={
                    collaborations.length === 0
                      ? 'Accepted match requests become collaborations where you can schedule sessions and exchange feedback.'
                      : 'Try selecting another status filter to view your other collaborations.'
                  }
                  actionLabel={
                    collaborations.length === 0
                      ? 'View Match Requests'
                      : 'Show All Collaborations'
                  }
                  onAction={() =>
                    collaborations.length === 0
                      ? setActiveTab('requests')
                      : setCollaborationFilter('all')
                  }
                />
              ) : (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {filteredCollaborations.map((collab) => {
                    const targetPeerId =
                      collab.peerId ??
                      (collab.requesterId === currentUser.id
                        ? collab.candidateId
                        : collab.requesterId);
                    const myRole =
                      collab.requesterId === currentUser.id
                        ? 'Requester'
                        : 'Candidate';
                    const needsFeedback =
                      collab.status === 'Completed' &&
                      !collab.myFeedbackSubmitted;

                    return (
                      <article
                        key={collab.id}
                        className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)]"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-3">
                              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--color-accent-soft)] text-sm font-bold text-[var(--color-on-tertiary-container)] ring-1 ring-[var(--color-accent)]/40">
                                {getInitials(collab.peerDisplayName)}
                              </div>
                              <div className="min-w-0">
                                <h3 className="truncate text-base font-semibold text-[var(--color-text-primary)]">
                                  {collab.peerDisplayName}
                                </h3>
                                <p className="text-xs text-[var(--color-text-muted)]">
                                  {[
                                    collab.peerBranch,
                                    collab.peerSemester
                                      ? `Semester ${collab.peerSemester}`
                                      : null,
                                    myRole,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </p>
                              </div>
                            </div>
                            <span
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${COLLAB_STATUS_BADGE_CLASSES[collab.status]}`}
                            >
                              {collab.status}
                            </span>
                          </div>

                          <div className="mt-4 space-y-2 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3 text-xs">
                            {collab.subjectName && (
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[var(--color-text-muted)]">
                                  Subject
                                </span>
                                <span className="text-right font-semibold text-[var(--color-text-primary)]">
                                  {collab.subjectCode
                                    ? `${collab.subjectCode} · `
                                    : ''}
                                  {collab.subjectName}
                                </span>
                              </div>
                            )}
                            {collab.learningGoal && (
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[var(--color-text-muted)]">
                                  Goal
                                </span>
                                <span className="text-right font-medium text-[var(--color-text-primary)]">
                                  {collab.learningGoal}
                                </span>
                              </div>
                            )}
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[var(--color-text-muted)]">
                                Started
                              </span>
                              <span className="tabular-nums font-medium text-[var(--color-text-primary)]">
                                {formatShortDate(
                                  collab.startedAt ?? collab.createdAt
                                )}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[var(--color-text-muted)]">
                                Next Session
                              </span>
                              <span className="text-right tabular-nums font-medium text-[var(--color-text-primary)]">
                                {collab.upcomingSessionAt
                                  ? formatShortDateTime(
                                      collab.upcomingSessionAt,
                                      getBrowserTimezone()
                                    )
                                  : 'None scheduled'}
                              </span>
                            </div>
                            {collab.sessionsCount !== undefined && (
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[var(--color-text-muted)]">
                                  Sessions
                                </span>
                                <span className="tabular-nums font-medium text-[var(--color-text-primary)]">
                                  {collab.completedSessionsCount ?? 0} completed
                                  {' · '}
                                  {collab.sessionsCount} total
                                </span>
                              </div>
                            )}
                          </div>

                          {collab.selectedTopics &&
                            collab.selectedTopics.length > 0 && (
                              <div className="mt-3 flex flex-wrap gap-1.5">
                                {collab.selectedTopics.map((topic) => (
                                  <SubjectBadge
                                    key={topic}
                                    label={topic}
                                    size="sm"
                                  />
                                ))}
                              </div>
                            )}
                        </div>

                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                openCollaborationDetail(collab.id, false)
                              }
                              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-xs)] hover:bg-[var(--color-primary-hover)] cursor-pointer"
                            >
                              <Handshake
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              <span>View Details</span>
                            </button>

                            {collab.status === 'Active' && (
                              <button
                                type="button"
                                onClick={() =>
                                  openCollaborationDetail(collab.id, true)
                                }
                                className="inline-flex items-center gap-1 rounded-full border border-[var(--color-accent)]/50 bg-[var(--color-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-tertiary-container)] hover:opacity-90 cursor-pointer"
                              >
                                <CalendarPlus
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>Propose Session</span>
                              </button>
                            )}

                            {needsFeedback && (
                              <button
                                type="button"
                                onClick={() =>
                                  openCollaborationDetail(collab.id, false)
                                }
                                className="inline-flex items-center gap-1 rounded-full border border-[var(--color-secondary)] bg-[var(--color-secondary-container)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-secondary-container)] hover:opacity-90 cursor-pointer"
                              >
                                <MessageSquareHeart
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>Leave Feedback</span>
                              </button>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => void openPublicProfile(targetPeerId)}
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Profile</span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 5: MY PEER PROFILE */}
          {activeTab === 'profile' && (
            <form onSubmit={handleSavePeerProfile} className="space-y-6">
              <div className="grid gap-6 lg:grid-cols-12">
                {/* Left Column: Discovery, Intro, Methods, Formats, Languages */}
                <section className="space-y-5 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] sm:p-6 lg:col-span-6">
                  <div className="flex items-center gap-2.5 border-b border-[var(--color-border)] pb-3">
                    <UserCog
                      className="h-5 w-5 text-[var(--color-info)]"
                      aria-hidden="true"
                    />
                    <div>
                      <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                        Learning & Discovery Profile
                      </h2>
                      <p className="text-xs text-[var(--color-text-muted)]">
                        Controls how Smart Peer Connect recommends you to peers.
                      </p>
                    </div>
                  </div>

                  {/* Opt-in Discoverable */}
                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-4 py-3">
                    <div>
                      <p className="text-sm font-semibold text-[var(--color-text-primary)]">
                        Discoverable in Peer Connect
                      </p>
                      <p className="text-xs text-[var(--color-text-muted)]">
                        Opt in so classmates can find you when your topics and
                        schedules align.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={profileDiscoverable}
                      onChange={(e) => setProfileDiscoverable(e.target.checked)}
                      className="h-4 w-4 rounded accent-[var(--color-accent)]"
                    />
                  </label>

                  {/* Learning Intro */}
                  <div>
                    <label
                      htmlFor="peer-profile-intro"
                      className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                    >
                      Learning Intro
                    </label>
                    <textarea
                      id="peer-profile-intro"
                      rows={3}
                      value={profileIntro}
                      onChange={(e) => setProfileIntro(e.target.value)}
                      placeholder="Introduce your study strengths, how you explain concepts, and what you're currently focusing on..."
                      className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                    />
                  </div>

                  {/* Current Knowledge Level */}
                  <div>
                    <span className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]">
                      Current Knowledge Level
                    </span>
                    <div className="grid grid-cols-3 gap-2">
                      {KNOWLEDGE_LEVELS.map((level) => (
                        <button
                          key={level}
                          type="button"
                          onClick={() => setProfileKnowledgeLevel(level)}
                          aria-pressed={profileKnowledgeLevel === level}
                          className={`rounded-[var(--radius-input)] border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                            profileKnowledgeLevel === level
                              ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                              : 'border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-container)]'
                          }`}
                        >
                          {level}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Topics I Want to Learn */}
                  <div>
                    <label
                      htmlFor="peer-profile-learn"
                      className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                    >
                      Topics I Want to Learn
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="peer-profile-learn"
                        type="text"
                        value={profileLearnDraft}
                        onChange={(e) => setProfileLearnDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ',') {
                            e.preventDefault();
                            const tokens = parseTopicTokens(profileLearnDraft);
                            if (tokens.length > 0) {
                              setProfileLearnTopics((prev) =>
                                addUniqueTokens(prev, tokens)
                              );
                              setProfileLearnDraft('');
                            }
                          }
                        }}
                        placeholder="Add topic (e.g. Graph Algorithms) + Enter"
                        className="flex-1 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const tokens = parseTopicTokens(profileLearnDraft);
                          if (tokens.length > 0) {
                            setProfileLearnTopics((prev) =>
                              addUniqueTokens(prev, tokens)
                            );
                            setProfileLearnDraft('');
                          }
                        }}
                        className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] cursor-pointer"
                      >
                        Add
                      </button>
                    </div>
                    {profileLearnTopics.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {profileLearnTopics.map((topic) => (
                          <span
                            key={topic}
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--color-secondary)]/55 bg-[var(--color-secondary-container)] px-2.5 py-1 text-xs font-medium text-[var(--color-on-secondary-container)]"
                          >
                            <span>{topic}</span>
                            <button
                              type="button"
                              aria-label={`Remove ${topic}`}
                              onClick={() =>
                                setProfileLearnTopics((prev) =>
                                  prev.filter((t) => t !== topic)
                                )
                              }
                              className="cursor-pointer"
                            >
                              <X className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Preferred Learning Methods */}
                  <div>
                    <span className="mb-2 block text-xs font-semibold text-[var(--color-text-primary)]">
                      Preferred Learning Methods
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {LEARNING_METHODS.map((method) => {
                        const checked = profileMethods.includes(method);
                        return (
                          <label
                            key={method}
                            className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                              checked
                                ? 'border-[var(--color-accent)]/60 bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]'
                                : 'border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-[var(--color-text-secondary)]'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                toggleMethod(
                                  method,
                                  profileMethods,
                                  setProfileMethods
                                )
                              }
                              className="h-3.5 w-3.5 rounded accent-[var(--color-accent)]"
                            />
                            <span>{method}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {/* Preferred Formats */}
                  <div>
                    <span className="mb-2 block text-xs font-semibold text-[var(--color-text-primary)]">
                      Preferred Session Formats
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {LEARNING_FORMATS.map((fmt) => {
                        const checked = profileFormats.includes(fmt);
                        return (
                          <label
                            key={fmt}
                            className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                              checked
                                ? 'border-[var(--color-primary)] bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]'
                                : 'border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-[var(--color-text-secondary)]'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                toggleMethod(
                                  fmt,
                                  profileFormats,
                                  setProfileFormats
                                )
                              }
                              className="h-3.5 w-3.5 rounded accent-[var(--color-primary)]"
                            />
                            <span>{fmt}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {/* Languages */}
                  <div>
                    <label
                      htmlFor="peer-profile-langs"
                      className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                    >
                      Languages
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="peer-profile-langs"
                        type="text"
                        value={profileLangDraft}
                        onChange={(e) => setProfileLangDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ',') {
                            e.preventDefault();
                            const tokens = parseTopicTokens(profileLangDraft);
                            if (tokens.length > 0) {
                              setProfileLanguages((prev) =>
                                addUniqueTokens(prev, tokens)
                              );
                              setProfileLangDraft('');
                            }
                          }
                        }}
                        placeholder="Add language (e.g. Hindi, English)"
                        className="flex-1 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const tokens = parseTopicTokens(profileLangDraft);
                          if (tokens.length > 0) {
                            setProfileLanguages((prev) =>
                              addUniqueTokens(prev, tokens)
                            );
                            setProfileLangDraft('');
                          }
                        }}
                        className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] cursor-pointer"
                      >
                        Add
                      </button>
                    </div>
                    {profileLanguages.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {profileLanguages.map((lang) => (
                          <span
                            key={lang}
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--color-text-primary)]"
                          >
                            <span>{lang}</span>
                            {profileLanguages.length > 1 && (
                              <button
                                type="button"
                                aria-label={`Remove ${lang}`}
                                onClick={() =>
                                  setProfileLanguages((prev) =>
                                    prev.filter((l) => l !== lang)
                                  )
                                }
                                className="cursor-pointer"
                              >
                                <X className="h-3 w-3" aria-hidden="true" />
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </section>

                {/* Right Column: Teach Topics + Weekly Availability Slot Editor */}
                <section className="space-y-6 lg:col-span-6">
                  {/* Teach Subjects & Topics */}
                  <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] sm:p-6">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] pb-3">
                      <div>
                        <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                          Subjects & Topics I Can Help With
                        </h2>
                        <p className="text-xs text-[var(--color-text-muted)]">
                          Declared subjects, topics, max teaching level, and
                          supported goals.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={orderedSubjects.length === 0}
                        onClick={handleAddTeachRow}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-secondary-container)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-on-secondary-container)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Add Subject</span>
                      </button>
                    </div>

                    {profileTeachRows.length === 0 ? (
                      <div className="rounded-[var(--radius-input)] border border-dashed border-[var(--color-border-strong)] bg-[var(--color-bg-subtle)] p-4 text-center text-xs text-[var(--color-text-muted)]">
                        No teach subjects added yet. Click &ldquo;Add Subject&rdquo;
                        to declare topics you can help peers with.
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {profileTeachRows.map((row) => (
                          <div
                            key={row.localId}
                            className="space-y-3 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex-1">
                                <label className="mb-1 block text-[11px] font-semibold text-[var(--color-text-muted)]">
                                  Academic Subject
                                </label>
                                <select
                                  value={row.subjectId}
                                  onChange={(e) =>
                                    handleUpdateTeachRowSubject(
                                      row.localId,
                                      e.target.value
                                    )
                                  }
                                  className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-2 text-xs text-[var(--color-text-primary)]"
                                >
                                  {orderedSubjects.map((s) => (
                                    <option key={s.id} value={s.id}>
                                      {s.code} — {s.name} (Sem {s.semesterNumber}
                                      )
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <button
                                type="button"
                                aria-label="Remove subject entry"
                                onClick={() =>
                                  setProfileTeachRows((prev) =>
                                    prev.filter((r) => r.localId !== row.localId)
                                  )
                                }
                                className="mt-5 inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--color-error)] hover:bg-[var(--color-error-container)] cursor-pointer"
                              >
                                <Trash2
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                              </button>
                            </div>

                            <div className="grid gap-3 sm:grid-cols-2">
                              <div>
                                <label className="mb-1 block text-[11px] font-semibold text-[var(--color-text-muted)]">
                                  Topics (comma-separated)
                                </label>
                                <input
                                  type="text"
                                  value={row.topicsInput}
                                  onChange={(e) =>
                                    setProfileTeachRows((prev) =>
                                      prev.map((r) =>
                                        r.localId === row.localId
                                          ? { ...r, topicsInput: e.target.value }
                                          : r
                                      )
                                    )
                                  }
                                  placeholder="e.g. Trees, Graphs, DP"
                                  className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs text-[var(--color-text-primary)]"
                                />
                              </div>

                              <div>
                                <label className="mb-1 block text-[11px] font-semibold text-[var(--color-text-muted)]">
                                  Max Teaching Level
                                </label>
                                <select
                                  value={row.maxTeachLevel}
                                  onChange={(e) =>
                                    setProfileTeachRows((prev) =>
                                      prev.map((r) =>
                                        r.localId === row.localId
                                          ? {
                                              ...r,
                                              maxTeachLevel: e.target
                                                .value as KnowledgeLevel,
                                            }
                                          : r
                                      )
                                    )
                                  }
                                  className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs text-[var(--color-text-primary)]"
                                >
                                  {KNOWLEDGE_LEVELS.map((lvl) => (
                                    <option key={lvl} value={lvl}>
                                      {lvl}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>

                            <div>
                              <span className="mb-1 block text-[11px] font-semibold text-[var(--color-text-muted)]">
                                Supported Goals
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {LEARNING_GOALS.map((goal) => {
                                  const checked = row.goals.includes(goal);
                                  return (
                                    <label
                                      key={goal}
                                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                                        checked
                                          ? 'border-[var(--color-primary)] bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]'
                                          : 'border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-muted)]'
                                      }`}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() =>
                                          setProfileTeachRows((prev) =>
                                            prev.map((r) =>
                                              r.localId === row.localId
                                                ? {
                                                    ...r,
                                                    goals: checked
                                                      ? r.goals.filter(
                                                          (g) => g !== goal
                                                        )
                                                      : [...r.goals, goal],
                                                  }
                                                : r
                                            )
                                          )
                                        }
                                        className="h-3 w-3 accent-[var(--color-primary)]"
                                      />
                                      <span>{goal}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Weekly Availability Slot Editor */}
                  <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] sm:p-6">
                    <div className="mb-4 border-b border-[var(--color-border)] pb-3">
                      <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                        Weekly Availability Slots
                      </h2>
                      <p className="text-xs text-[var(--color-text-muted)]">
                        Used for timezone-aware continuous overlap calculation.
                      </p>
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="slot-day"
                          className="mb-1 block text-[11px] font-semibold text-[var(--color-text-muted)]"
                        >
                          Day of Week
                        </label>
                        <select
                          id="slot-day"
                          value={newSlotDay}
                          onChange={(e) => setNewSlotDay(Number(e.target.value))}
                          className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-xs text-[var(--color-text-primary)]"
                        >
                          {DAY_NAMES.map((day, idx) => (
                            <option key={day} value={idx}>
                              {day}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="slot-tz"
                          className="mb-1 block text-[11px] font-semibold text-[var(--color-text-muted)]"
                        >
                          Timezone
                        </label>
                        <select
                          id="slot-tz"
                          value={
                            COMMON_TIMEZONES.includes(newSlotTimezone)
                              ? newSlotTimezone
                              : 'custom'
                          }
                          onChange={(e) => {
                            if (e.target.value !== 'custom') {
                              setNewSlotTimezone(e.target.value);
                            }
                          }}
                          className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-xs text-[var(--color-text-primary)]"
                        >
                          {COMMON_TIMEZONES.map((tz) => (
                            <option key={tz} value={tz}>
                              {tz}
                            </option>
                          ))}
                          {!COMMON_TIMEZONES.includes(newSlotTimezone) && (
                            <option value="custom">{newSlotTimezone}</option>
                          )}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="slot-start"
                          className="mb-1 block text-[11px] font-semibold text-[var(--color-text-muted)]"
                        >
                          Start Time
                        </label>
                        <input
                          id="slot-start"
                          type="time"
                          value={newSlotStart}
                          onChange={(e) => setNewSlotStart(e.target.value)}
                          className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-xs text-[var(--color-text-primary)]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="slot-end"
                          className="mb-1 block text-[11px] font-semibold text-[var(--color-text-muted)]"
                        >
                          End Time
                        </label>
                        <input
                          id="slot-end"
                          type="time"
                          value={newSlotEnd}
                          onChange={(e) => setNewSlotEnd(e.target.value)}
                          className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-xs text-[var(--color-text-primary)]"
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleAddAvailabilitySlot}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-surface-container)] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Add Availability Slot</span>
                    </button>

                    {profileSlots.length > 0 && (
                      <div className="mt-4 space-y-2">
                        {profileSlots.map((slot, index) => (
                          <div
                            key={`${slot.dayOfWeek}-${slot.startMinute}-${slot.endMinute}-${index}`}
                            className="flex items-center justify-between gap-2 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-xs"
                          >
                            <span className="font-medium tabular-nums text-[var(--color-text-primary)]">
                              {formatSlotLabel(slot)}
                            </span>
                            <button
                              type="button"
                              aria-label="Remove availability slot"
                              onClick={() =>
                                setProfileSlots((prev) =>
                                  prev.filter((_, i) => i !== index)
                                )
                              }
                              className="rounded-full p-1 text-[var(--color-error)] hover:bg-[var(--color-error-container)] cursor-pointer"
                            >
                              <Trash2
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              </div>

              {/* Save Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-5 py-4 shadow-[var(--shadow-card)]">
                <p className="text-xs text-[var(--color-text-muted)]">
                  {peerProfile?.completedCollaborations
                    ? `Completed collaborations: ${peerProfile.completedCollaborations}`
                    : 'Saving updates your live matching profile immediately.'}
                </p>

                <button
                  type="submit"
                  disabled={isSavingProfile}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-6 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
                >
                  {isSavingProfile ? (
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Check className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>Save Peer Profile</span>
                </button>
              </div>
            </form>
          )}
        </>
      )}

      {/* Modal: Privacy-Safe Public Peer Profile */}
      <Modal
        isOpen={publicProfileModal.isOpen}
        onClose={() =>
          setPublicProfileModal({
            isOpen: false,
            loading: false,
            error: null,
            profile: null,
          })
        }
        title={publicProfileModal.profile?.displayName ?? 'Peer Profile'}
        subtitle={
          publicProfileModal.profile
            ? [
                publicProfileModal.profile.branch,
                publicProfileModal.profile.semester
                  ? `Semester ${publicProfileModal.profile.semester}`
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')
            : undefined
        }
        maxWidth="lg"
      >
        {publicProfileModal.loading ? (
          <LoadingState count={1} variant="detail" />
        ) : publicProfileModal.error ? (
          <EmptyState
            icon={<AlertCircle className="h-6 w-6" />}
            title="Unable to load peer profile"
            description={publicProfileModal.error}
          />
        ) : publicProfileModal.profile ? (
          <div className="space-y-4">
            {(publicProfileModal.profile.learningIntro ||
              publicProfileModal.profile.bio) && (
              <p className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3.5 text-sm leading-relaxed text-[var(--color-text-secondary)]">
                {publicProfileModal.profile.learningIntro ||
                  publicProfileModal.profile.bio}
              </p>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-[var(--radius-input)] border border-[var(--color-border)] p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                  Formats & Languages
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {publicProfileModal.profile.preferredFormats.map((fmt) => (
                    <StatusBadge key={fmt} status={fmt} />
                  ))}
                  {publicProfileModal.profile.languages.map((lang) => (
                    <SubjectBadge
                      key={lang}
                      label={lang}
                      size="sm"
                      active={false}
                    />
                  ))}
                </div>
              </div>

              <div className="rounded-[var(--radius-input)] border border-[var(--color-border)] p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                  Preferred Learning Methods
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {publicProfileModal.profile.preferredLearningMethods.length >
                  0 ? (
                    publicProfileModal.profile.preferredLearningMethods.map(
                      (m) => <SubjectBadge key={m} label={m} size="sm" />
                    )
                  ) : (
                    <span className="text-xs text-[var(--color-text-muted)]">
                      Not specified
                    </span>
                  )}
                </div>
              </div>
            </div>

            {publicProfileModal.profile.teachTopics.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                  Subjects & Topics Offered
                </p>
                <div className="space-y-2">
                  {publicProfileModal.profile.teachTopics.map((entry, idx) => (
                    <div
                      key={`${entry.subjectName}-${idx}`}
                      className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[var(--color-text-primary)]">
                          {entry.subjectCode ? `${entry.subjectCode} · ` : ''}
                          {entry.subjectName}
                        </span>
                        {entry.maxTeachLevel && (
                          <SubjectBadge
                            label={`Up to ${entry.maxTeachLevel}`}
                            size="sm"
                          />
                        )}
                      </div>
                      {entry.topics.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {entry.topics.map((topic) => (
                            <SubjectBadge
                              key={topic}
                              label={topic}
                              size="sm"
                              active={false}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {publicProfileModal.profile.availabilitySlots.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                  Weekly Availability
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {publicProfileModal.profile.availabilitySlots.map(
                    (slot, idx) => (
                      <span
                        key={`${slot.dayOfWeek}-${slot.startMinute}-${idx}`}
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2.5 py-1 text-xs tabular-nums text-[var(--color-text-secondary)]"
                      >
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {formatSlotLabel(slot)}
                      </span>
                    )
                  )}
                </div>
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      {/* Modal: Send Match Request */}
      <Modal
        isOpen={Boolean(matchRequestModal)}
        onClose={() => setMatchRequestModal(null)}
        title={`Request Match with ${matchRequestModal?.candidate.displayName ?? ''}`}
        subtitle={
          matchRequestModal
            ? `${matchRequestModal.candidate.score}% compatibility · ${matchRequestModal.candidate.band}`
            : undefined
        }
        maxWidth="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setMatchRequestModal(null)}
              className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-sm font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="send-peer-match-form"
              disabled={isSendingMatch}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
            >
              {isSendingMatch ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Send Match Request</span>
            </button>
          </>
        }
      >
        <form
          id="send-peer-match-form"
          onSubmit={handleSendMatchRequest}
          className="space-y-4"
        >
          <div>
            <label
              htmlFor="match-request-note"
              className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
            >
              Introduction Note (optional)
            </label>
            <textarea
              id="match-request-note"
              rows={3}
              value={matchRequestModal?.note ?? ''}
              onChange={(e) =>
                setMatchRequestModal((prev) =>
                  prev ? { ...prev, note: e.target.value } : null
                )
              }
              placeholder="Say hi and share what topics or schedule window you have in mind..."
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            />
          </div>
        </form>
      </Modal>

      {/* Collaboration Detail, Sessions & Feedback Modal */}
      <CollaborationDetailModal
        key={urlCollaborationId ?? 'closed'}
        isOpen={Boolean(urlCollaborationId)}
        collaborationId={urlCollaborationId}
        currentUserId={currentUser.id}
        currentUserName={currentUser.name}
        currentUserBranch={currentUser.branch}
        currentUserSemester={currentUser.semester}
        isSandboxMode={isSandboxMode}
        initialOpenPropose={proposeOnOpen}
        onClose={closeCollaborationDetail}
        onCollaborationUpdated={handleCollaborationUpdated}
        onNotify={addToast}
      />

      {/* Confirm Dialog: Block Peer */}
      <ConfirmDialog
        isOpen={Boolean(blockTarget)}
        onClose={() => setBlockTarget(null)}
        onConfirm={() => void handleConfirmBlock()}
        title={`Block ${blockTarget?.displayName ?? 'Peer'}?`}
        message="Blocking hides this student from your Smart Peer Connect recommendations and prevents new match invitations between you. You can unblock them later."
        confirmLabel="Block Peer"
        variant="danger"
      />
    </div>
  );
}
