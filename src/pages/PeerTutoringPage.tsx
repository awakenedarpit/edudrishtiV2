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
  ArrowLeftRight,
  Award,
  BookOpen,
  CalendarClock,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  Filter,
  GraduationCap,
  Handshake,
  Inbox,
  Languages,
  Loader2,
  MessageSquareHeart,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  UserCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  BAND_BADGE_CLASSES,
  COLLAB_STATUS_BADGE_CLASSES,
  CollaborationDetailModal,
  KNOWLEDGE_LEVELS,
  LEARNING_FORMATS,
  LEARNING_METHODS,
  MATCH_STATUS_BADGE_CLASSES,
  OPPORTUNITY_STATUS_BADGE_CLASSES,
  OPPORTUNITY_TYPE_LABELS,
  PublicPeerProfileModal,
  SharedPeerProfileForm,
  SubjectTopicSelector,
  TEACHING_CAPABILITY_PRESETS,
  UnifiedRecommendationCard,
  addUniqueTokens,
  formatShortDate,
  formatShortDateTime,
  formatSlotLabel,
  getBrowserTimezone,
  getEffectiveMatchStatus,
  getInitials,
  orderSubjectsForUser,
  parseTopicTokens,
  toggleStringInList,
  useSubjectTopicsCatalog,
} from '../components/peer';
import {
  ConfirmDialog,
  EmptyState,
  LoadingState,
  Modal,
  SubjectBadge,
} from '../components/ui';
import { useAppContext } from '../context/AppContext';
import { apiClient } from '../services/apiClient';
import type {
  ApprovedTutorDirectoryEntry,
  CollaborationStatus,
  CreateLearningOpportunityPayload,
  InterestedStudentItem,
  KnowledgeLevel,
  LearningOpportunity,
  OpportunityStatus,
  PeerCollaboration,
  PeerConnectProfile,
  PeerLearningFormat,
  PeerMatchRequest,
  PeerMatchesOverview,
  PeerRecommendationItem,
  PublicPeerProfile,
  RecommendationBundle,
} from '../types';

type TutoringTab =
  | 'discover'
  | 'approved-tutors'
  | 'publish'
  | 'my-opportunities'
  | 'interested'
  | 'collaborations'
  | 'profile';

type CollaborationStatusFilter = 'all' | CollaborationStatus;

const DEFAULT_SCORE_DISCLAIMER =
  'Subject assessment quiz results measure multiple-choice accuracy only and are not a guarantee of teaching ability.';

const SANDBOX_APPROVED_TUTORS: ApprovedTutorDirectoryEntry[] = [
  {
    id: 'sandbox-tutor-1',
    studentId: 'stu-tutor-1',
    name: 'Ananya Sharma',
    avatarInitials: 'AS',
    branch: 'CSE',
    semester: 6,
    qualification: 'B.Tech CSE (3rd Year), Teaching Assistant for Data Structures Lab',
    experience: '2 semesters mentoring first-year and second-year peers',
    academicLevels: ['Undergraduate', 'Diploma / Polytechnic'],
    preferredLanguages: ['English', 'Hindi'],
    tutoringMode: 'BOTH',
    bio: 'Focused on intuitive problem-solving in algorithms, recursion, and graph theory.',
    subjects: [
      {
        subjectName: 'Data Structures & Algorithms',
        academicLevel: 'Undergraduate',
        topics: ['Trees & Graphs', 'Dynamic Programming', 'Sorting & Searching'],
      },
      {
        subjectName: 'Database Management Systems',
        academicLevel: 'Undergraduate',
        topics: ['SQL Joins', 'Normalization', 'Indexing'],
      },
    ],
    verifiedQualificationNotes:
      'Transcript & TA appointment verified by EduDrishti Administrator.',
    assessmentScore: 92,
    assessmentDate: '2026-11-18T10:30:00.000Z',
    assessmentStatus: 'Passed subject assessment',
    verifiedFeedback: [
      {
        id: 'fb-1',
        rating: 5,
        comment: 'Explained DP state transitions with clear dry runs.',
        createdAt: '2026-11-25T14:20:00.000Z',
      },
      {
        id: 'fb-2',
        rating: 4.8,
        comment: 'Very patient during graph traversal practice.',
        createdAt: '2026-12-01T09:15:00.000Z',
      },
    ],
    averageRating: 4.9,
    feedbackCount: 2,
    scoreDisclaimer: DEFAULT_SCORE_DISCLAIMER,
    approvalStatus: 'APPROVED',
    isDiscoverable: true,
    approvedAt: '2026-11-19T08:00:00.000Z',
  },
  {
    id: 'sandbox-tutor-2',
    studentId: 'stu-tutor-2',
    name: 'Rohan Kulkarni',
    avatarInitials: 'RK',
    branch: 'ECE',
    semester: 7,
    qualification: 'B.Tech ECE (4th Year), Peer Mentor for Signals & Linear Algebra',
    experience: '1.5 years running small-group exam prep pods',
    academicLevels: ['Undergraduate', 'High School'],
    preferredLanguages: ['English', 'Marathi', 'Hindi'],
    tutoringMode: 'GROUP',
    bio: 'Breaks down abstract transforms and linear algebra into visual step-by-step examples.',
    subjects: [
      {
        subjectName: 'Engineering Mathematics',
        academicLevel: 'Undergraduate',
        topics: ['Linear Algebra', 'Laplace Transforms', 'Probability'],
      },
    ],
    verifiedQualificationNotes:
      'Academic standing and peer mentor endorsement verified.',
    assessmentScore: 85,
    assessmentDate: '2026-11-22T16:00:00.000Z',
    assessmentStatus: 'Passed subject assessment',
    verifiedFeedback: [
      {
        id: 'fb-3',
        rating: 4.7,
        comment: 'Great worked examples for eigenvalues and eigenvectors.',
        createdAt: '2026-12-03T11:45:00.000Z',
      },
    ],
    averageRating: 4.7,
    feedbackCount: 1,
    scoreDisclaimer: DEFAULT_SCORE_DISCLAIMER,
    approvalStatus: 'APPROVED',
    isDiscoverable: true,
    approvedAt: '2026-11-23T10:00:00.000Z',
  },
];

function isValidTutoringTab(value: string | null): value is TutoringTab {
  return (
    value === 'discover' ||
    value === 'approved-tutors' ||
    value === 'publish' ||
    value === 'my-opportunities' ||
    value === 'interested' ||
    value === 'collaborations' ||
    value === 'profile'
  );
}

function buildExpiryIso(days: string): string | null {
  if (!days || days === 'none') return null;
  const num = Number(days);
  if (!Number.isFinite(num) || num <= 0) return null;
  return new Date(Date.now() + num * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * Resolves teaching vs learning subject/topics for an opportunity.
 * For MUTUAL_LEARNING, the shared contract stores the wanted-to-learn side
 * in subjectId/selectedTopics and the offered-to-teach side in reverse*.
 */
function getOpportunitySubjectInfo(opp: LearningOpportunity) {
  const isMutual = opp.opportunityType === 'MUTUAL_LEARNING';
  const hasReverseTeach =
    isMutual &&
    Boolean(
      opp.reverseSubjectName?.trim() ||
        opp.reverseSubjectId ||
        opp.reverseSubjectCode ||
        opp.reverseTopics.length > 0 ||
        opp.reverseTopicIds.length > 0
    );

  return {
    isMutual,
    teachSubjectId: hasReverseTeach ? opp.reverseSubjectId : opp.subjectId,
    teachSubjectCode: hasReverseTeach ? opp.reverseSubjectCode : opp.subjectCode,
    teachSubjectName: hasReverseTeach
      ? (opp.reverseSubjectName ?? '')
      : opp.subjectName,
    teachTopicIds: hasReverseTeach ? opp.reverseTopicIds : opp.topicIds,
    teachTopics: hasReverseTeach ? opp.reverseTopics : opp.selectedTopics,
    learnSubjectId: opp.subjectId,
    learnSubjectCode: opp.subjectCode,
    learnSubjectName: opp.subjectName,
    learnTopicIds: opp.topicIds,
    learnTopics: opp.selectedTopics,
  };
}

export function PeerTutoringPage() {
  const { currentUser, subjects, branches, isSandboxMode, addToast } =
    useAppContext();
  const [searchParams, setSearchParams] = useSearchParams();

  const urlTab = searchParams.get('tab');
  const urlCollaborationId = searchParams.get('collaborationId');
  const urlMatchId = searchParams.get('matchId');

  const activeTab: TutoringTab = urlCollaborationId
    ? 'collaborations'
    : urlMatchId && !isValidTutoringTab(urlTab)
      ? 'interested'
      : isValidTutoringTab(urlTab)
        ? urlTab
        : 'discover';

  const [proposeOnOpen, setProposeOnOpen] = useState(false);

  const setActiveTab = useCallback(
    (nextTab: TutoringTab) => {
      setProposeOnOpen(false);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('tab', nextTab);
          if (nextTab !== 'collaborations') {
            next.delete('collaborationId');
          }
          if (nextTab !== 'interested') {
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

  const orderedSubjects = useMemo(
    () =>
      orderSubjectsForUser(
        subjects,
        branches,
        currentUser.branch,
        currentUser.semester
      ),
    [branches, currentUser.branch, currentUser.semester, subjects]
  );

  const { topicsBySubject, loadingSubjectId, ensureSubjectTopics } =
    useSubjectTopicsCatalog(isSandboxMode);

  // Core Shared State
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [peerProfile, setPeerProfile] = useState<PeerConnectProfile | null>(null);
  const [discoverOpportunities, setDiscoverOpportunities] = useState<
    LearningOpportunity[]
  >([]);
  const [myTeachingOpportunities, setMyTeachingOpportunities] = useState<
    LearningOpportunity[]
  >([]);
  const [myLearningOpportunities, setMyLearningOpportunities] = useState<
    LearningOpportunity[]
  >([]);
  const [interestedStudents, setInterestedStudents] = useState<
    InterestedStudentItem[]
  >([]);
  const [matchesOverview, setMatchesOverview] = useState<PeerMatchesOverview>({
    incoming: [],
    outgoing: [],
    activeCollaborations: [],
    blockedPeerIds: [],
  });
  const [collaborations, setCollaborations] = useState<PeerCollaboration[]>([]);
  const [approvedTutors, setApprovedTutors] = useState<
    ApprovedTutorDirectoryEntry[]
  >([]);
  const [approvedTutorQuery, setApprovedTutorQuery] = useState('');
  const [approvedTutorSubjectFilter, setApprovedTutorSubjectFilter] =
    useState('ALL');
  const [collaborationFilter, setCollaborationFilter] =
    useState<CollaborationStatusFilter>('all');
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

  // Tab 1: Discover Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterSubjectId, setFilterSubjectId] = useState('ALL');
  const [filterTopic, setFilterTopic] = useState('');
  const [filterType, setFilterType] = useState<
    'ALL' | 'AVAILABLE_TO_TEACH' | 'MUTUAL_LEARNING'
  >('ALL');
  const [filterFormat, setFilterFormat] = useState<string>('ALL');

  // Tab 2: Publish / Edit Teaching Opportunity Form State
  const [editingOppId, setEditingOppId] = useState<string | null>(null);
  const [oppType, setOppType] = useState<
    'AVAILABLE_TO_TEACH' | 'MUTUAL_LEARNING'
  >('AVAILABLE_TO_TEACH');
  const [subjectId, setSubjectId] = useState<string>('');
  const [topicIds, setTopicIds] = useState<string[]>([]);
  const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
  const [reverseSubjectId, setReverseSubjectId] = useState<string>('');
  const [reverseTopicIds, setReverseTopicIds] = useState<string[]>([]);
  const [reverseTopics, setReverseTopics] = useState<string[]>([]);
  const [expertiseLevel, setExpertiseLevel] =
    useState<KnowledgeLevel>('Intermediate');
  const [capabilities, setCapabilities] = useState<string[]>([
    'Doubt clearing',
    'Concept walkthrough',
  ]);
  const [capabilityDraft, setCapabilityDraft] = useState('');
  const [methods, setMethods] = useState<string[]>([
    'Step-by-step explanations',
  ]);
  const [languagesInput, setLanguagesInput] = useState('English');
  const [learningFormat, setLearningFormat] =
    useState<PeerLearningFormat>('Online');
  const [mandatoryFormat, setMandatoryFormat] = useState(false);
  const [durationMins, setDurationMins] = useState<number>(60);
  const [limitCapacity, setLimitCapacity] = useState(false);
  const [maxCollaborations, setMaxCollaborations] = useState('5');
  const [expiryDays, setExpiryDays] = useState('30');
  const [description, setDescription] = useState('');
  const [confirmedPublish, setConfirmedPublish] = useState(false);
  const [isSavingOpp, setIsSavingOpp] = useState(false);

  const effectiveSubjectId = subjectId || orderedSubjects[0]?.id || '';
  const effectiveReverseSubjectId =
    reverseSubjectId ||
    orderedSubjects[1]?.id ||
    orderedSubjects[0]?.id ||
    '';

  useEffect(() => {
    if (effectiveSubjectId) {
      void ensureSubjectTopics(effectiveSubjectId);
    }
  }, [effectiveSubjectId, ensureSubjectTopics]);

  useEffect(() => {
    if (oppType === 'MUTUAL_LEARNING' && effectiveReverseSubjectId) {
      void ensureSubjectTopics(effectiveReverseSubjectId);
    }
  }, [effectiveReverseSubjectId, ensureSubjectTopics, oppType]);

  // Lifecycle & Modals
  const [updatingOppId, setUpdatingOppId] = useState<string | null>(null);
  const [cancelOppTarget, setCancelOppTarget] =
    useState<LearningOpportunity | null>(null);
  const [respondingMatchId, setRespondingMatchId] = useState<string | null>(
    null
  );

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

  const [matchModal, setMatchModal] = useState<{
    candidateId: string;
    displayName: string;
    subjectLabel: string;
    targetOpportunityId?: string;
    defaultOpportunityId?: string;
    linkedOpportunityId: string;
    note: string;
  } | null>(null);
  const [isSendingMatch, setIsSendingMatch] = useState(false);

  const [learnersModal, setLearnersModal] = useState<{
    opp: LearningOpportunity;
    loading: boolean;
    error: string | null;
    bundle: RecommendationBundle;
  } | null>(null);
  const [expandedRecKey, setExpandedRecKey] = useState<string | null>(null);

  const fetchWorkspaceData = useCallback(async () => {
    if (isSandboxMode) {
      return { sandbox: true as const };
    }

    const [
      profileRes,
      feedRes,
      myOppsRes,
      matchesRes,
      collaborationsRes,
      approvedTutorsRes,
    ] = await Promise.allSettled([
      apiClient.getPeerProfile(),
      apiClient.listTeachingOpportunities(),
      apiClient.listLearningOpportunities({ mine: true, limit: 100 }),
      apiClient.listPeerMatches(),
      apiClient.listPeerCollaborations(),
      apiClient.listApprovedTutors(),
    ]);

    return {
      sandbox: false as const,
      profileRes,
      feedRes,
      myOppsRes,
      matchesRes,
      collaborationsRes,
      approvedTutorsRes,
    };
  }, [isSandboxMode]);

  const applyWorkspaceResult = useCallback(
    (
      result: Awaited<ReturnType<typeof fetchWorkspaceData>>,
      isCancelled?: () => boolean
    ) => {
      if (isCancelled?.()) return;

      if (result.sandbox) {
        setLoadError(null);
        setApprovedTutors(SANDBOX_APPROVED_TUTORS);
        setPeerProfile((prev) =>
          prev ?? {
            userId: currentUser.id,
            displayName: currentUser.name,
            branch: currentUser.branch,
            semester: currentUser.semester,
            discoverable: true,
            isAvailable: true,
            learningIntro: currentUser.bio ?? '',
            teachTopics: [],
            learnTopics: [],
            learnTopicsStructured: [],
            currentKnowledgeLevel: 'Intermediate',
            preferredLearningMethods: currentUser.studyPreferences ?? [],
            languages: ['English'],
            preferredFormats: [currentUser.studyMode ?? 'Online'],
            availabilitySlots: [],
            maxActiveCollaborations: null,
          }
        );
        setInitialLoading(false);
        return;
      }

      const {
        profileRes,
        feedRes,
        myOppsRes,
        matchesRes,
        collaborationsRes,
        approvedTutorsRes,
      } = result;
      const errors: string[] = [];

      if (profileRes.status === 'fulfilled') {
        setPeerProfile(profileRes.value);
      } else {
        errors.push(
          profileRes.reason instanceof Error
            ? profileRes.reason.message
            : 'Failed to load shared peer profile.'
        );
      }

      if (feedRes.status === 'fulfilled') {
        setDiscoverOpportunities(
          feedRes.value.opportunities.filter(
            (o) => o.studentId !== currentUser.id
          )
        );
        setMyTeachingOpportunities(
          [...feedRes.value.myOpportunities].sort((a, b) =>
            b.createdAt.localeCompare(a.createdAt)
          )
        );
        setInterestedStudents(feedRes.value.interestedStudents);
      } else {
        errors.push(
          feedRes.reason instanceof Error
            ? feedRes.reason.message
            : 'Failed to load teaching opportunities.'
        );
      }

      if (myOppsRes.status === 'fulfilled') {
        setMyLearningOpportunities(
          myOppsRes.value.items.filter(
            (o) =>
              o.opportunityType === 'LOOKING_TO_LEARN' ||
              o.opportunityType === 'MUTUAL_LEARNING'
          )
        );
      }

      if (matchesRes.status === 'fulfilled') {
        setMatchesOverview(matchesRes.value);
      }

      if (collaborationsRes.status === 'fulfilled') {
        setCollaborations(collaborationsRes.value);
      }

      if (approvedTutorsRes.status === 'fulfilled') {
        setApprovedTutors(approvedTutorsRes.value);
      } else {
        setApprovedTutors([]);
      }

      setLoadError(errors.length > 0 ? errors.join(' ') : null);
      setInitialLoading(false);
    },
    [
      currentUser.bio,
      currentUser.branch,
      currentUser.id,
      currentUser.name,
      currentUser.semester,
      currentUser.studyMode,
      currentUser.studyPreferences,
    ]
  );

  const loadWorkspace = useCallback(async () => {
    setInitialLoading(true);
    setLoadError(null);
    const result = await fetchWorkspaceData();
    applyWorkspaceResult(result);
  }, [applyWorkspaceResult, fetchWorkspaceData]);

  useEffect(() => {
    let cancelled = false;
    void fetchWorkspaceData().then((result) =>
      applyWorkspaceResult(result, () => cancelled)
    );
    return () => {
      cancelled = true;
    };
  }, [applyWorkspaceResult, fetchWorkspaceData]);

  const reloadCollaborations = useCallback(async () => {
    if (isSandboxMode) return;
    setRefreshingCollaborations(true);
    try {
      const items = await apiClient.listPeerCollaborations();
      setCollaborations(items);
    } catch (err) {
      addToast(
        err instanceof Error
          ? err.message
          : 'Unable to refresh collaborations.',
        'error'
      );
    } finally {
      setRefreshingCollaborations(false);
    }
  }, [addToast, isSandboxMode]);

  // Filtered Discover Opportunities
  const filteredDiscoverOpportunities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const topicQ = filterTopic.trim().toLowerCase();
    return discoverOpportunities.filter((opp) => {
      const { teachSubjectId } = getOpportunitySubjectInfo(opp);
      if (filterType !== 'ALL' && opp.opportunityType !== filterType) {
        return false;
      }
      if (filterSubjectId !== 'ALL' && teachSubjectId !== filterSubjectId) {
        return false;
      }
      if (filterFormat !== 'ALL' && opp.learningFormat !== filterFormat) {
        return false;
      }
      if (
        topicQ &&
        !opp.selectedTopics.some((t) => t.toLowerCase().includes(topicQ)) &&
        !opp.reverseTopics.some((t) => t.toLowerCase().includes(topicQ))
      ) {
        return false;
      }
      if (q) {
        const hit =
          (opp.studentDisplayName ?? '').toLowerCase().includes(q) ||
          opp.subjectName.toLowerCase().includes(q) ||
          (opp.subjectCode ?? '').toLowerCase().includes(q) ||
          opp.selectedTopics.some((t) => t.toLowerCase().includes(q)) ||
          (opp.reverseSubjectName ?? '').toLowerCase().includes(q) ||
          (opp.reverseSubjectCode ?? '').toLowerCase().includes(q) ||
          opp.reverseTopics.some((t) => t.toLowerCase().includes(q)) ||
          opp.teachingCapabilities.some((c) => c.toLowerCase().includes(q)) ||
          opp.description.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [
    discoverOpportunities,
    filterFormat,
    filterSubjectId,
    filterTopic,
    filterType,
    searchQuery,
  ]);

  // Incoming pending match requests targeting my teaching/mutual opportunities
  const myTeachingOppIds = useMemo(
    () => new Set(myTeachingOpportunities.map((o) => o.id)),
    [myTeachingOpportunities]
  );

  const incomingTeachingMatches = useMemo(() => {
    return matchesOverview.incoming.filter((m) => {
      const eff = getEffectiveMatchStatus(m);
      if (eff !== 'Pending') return false;
      if (myTeachingOppIds.size === 0) return true;
      return (
        !m.targetOpportunityId ||
        myTeachingOppIds.has(m.targetOpportunityId) ||
        (m.opportunityId ? myTeachingOppIds.has(m.opportunityId) : false)
      );
    });
  }, [matchesOverview.incoming, myTeachingOppIds]);

  // Collaborations relevant to teaching / mutual opportunities (or all if user is participant)
  const teachingCollaborations = useMemo(() => {
    const sorted = [...collaborations].sort((a, b) =>
      (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt)
    );
    const relevant = sorted.filter((c) => {
      if (c.collaborationMode === 'RECIPROCAL') return true;
      if (c.targetOpportunityId && myTeachingOppIds.has(c.targetOpportunityId)) {
        return true;
      }
      if (c.opportunityId && myTeachingOppIds.has(c.opportunityId)) {
        return true;
      }
      return c.candidateId === currentUser.id;
    });
    const base = relevant.length > 0 ? relevant : sorted;
    if (collaborationFilter === 'all') return base;
    return base.filter((c) => c.status === collaborationFilter);
  }, [
    collaborationFilter,
    collaborations,
    currentUser.id,
    myTeachingOppIds,
  ]);

  // Reset / Load Edit form helpers
  const resetPublishForm = () => {
    setEditingOppId(null);
    setOppType('AVAILABLE_TO_TEACH');
    setSubjectId(orderedSubjects[0]?.id ?? '');
    setTopicIds([]);
    setSelectedTopics([]);
    setReverseSubjectId(orderedSubjects[1]?.id ?? orderedSubjects[0]?.id ?? '');
    setReverseTopicIds([]);
    setReverseTopics([]);
    setExpertiseLevel('Intermediate');
    setCapabilities(['Doubt clearing', 'Concept walkthrough']);
    setCapabilityDraft('');
    setMethods(['Step-by-step explanations']);
    setLanguagesInput(
      (peerProfile?.languages ?? ['English']).join(', ') || 'English'
    );
    setLearningFormat('Online');
    setMandatoryFormat(false);
    setDurationMins(60);
    setLimitCapacity(false);
    setMaxCollaborations('5');
    setExpiryDays('30');
    setDescription('');
    setConfirmedPublish(false);
  };

  const handleEditOpportunity = (opp: LearningOpportunity) => {
    const {
      isMutual,
      teachSubjectId,
      teachTopicIds,
      teachTopics,
      learnSubjectId,
      learnTopicIds,
      learnTopics,
    } = getOpportunitySubjectInfo(opp);
    setEditingOppId(opp.id);
    setOppType(isMutual ? 'MUTUAL_LEARNING' : 'AVAILABLE_TO_TEACH');
    setSubjectId(teachSubjectId ?? orderedSubjects[0]?.id ?? '');
    setTopicIds(teachTopicIds ?? []);
    setSelectedTopics(teachTopics ?? []);
    setReverseSubjectId(
      (isMutual ? learnSubjectId : opp.reverseSubjectId) ??
        orderedSubjects[1]?.id ??
        orderedSubjects[0]?.id ??
        ''
    );
    setReverseTopicIds((isMutual ? learnTopicIds : opp.reverseTopicIds) ?? []);
    setReverseTopics((isMutual ? learnTopics : opp.reverseTopics) ?? []);
    setExpertiseLevel(opp.expertiseLevel ?? opp.currentKnowledgeLevel ?? 'Intermediate');
    setCapabilities(
      opp.teachingCapabilities.length > 0
        ? opp.teachingCapabilities
        : ['Doubt clearing']
    );
    setMethods(opp.preferredLearningMethods ?? ['Step-by-step explanations']);
    setLanguagesInput((opp.languages ?? ['English']).join(', '));
    setLearningFormat(
      (opp.learningFormat as PeerLearningFormat) || 'Online'
    );
    setMandatoryFormat(Boolean(opp.mandatoryFormat));
    setDurationMins(opp.sessionDurationMinutes || 60);
    setLimitCapacity(
      opp.maxCollaborations !== null && opp.maxCollaborations !== undefined
    );
    setMaxCollaborations(
      opp.maxCollaborations != null ? String(opp.maxCollaborations) : '5'
    );
    setExpiryDays('30');
    setDescription(opp.description ?? '');
    setConfirmedPublish(opp.status === 'ACTIVE');
    setActiveTab('publish');
  };

  const handleAddCapability = () => {
    const tokens = parseTopicTokens(capabilityDraft);
    if (tokens.length > 0) {
      setCapabilities((prev) => addUniqueTokens(prev, tokens));
      setCapabilityDraft('');
    }
  };

  const handleCapabilityKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      handleAddCapability();
    }
  };

  // Publish or Save Draft Teaching Opportunity
  const submitTeachingOpportunity = async (publishAsActive: boolean) => {
    if (isSavingOpp) return;

    const chosenSubject = orderedSubjects.find(
      (s) => s.id === effectiveSubjectId
    );
    if (!chosenSubject) {
      addToast('Please select a subject from the catalog.', 'warning');
      return;
    }

    if (selectedTopics.length === 0) {
      addToast(
        'Select or add at least one topic you can teach.',
        'warning'
      );
      return;
    }

    let reverseSubj = null;
    if (oppType === 'MUTUAL_LEARNING') {
      reverseSubj = orderedSubjects.find(
        (s) => s.id === effectiveReverseSubjectId
      );
      if (!reverseSubj || reverseTopics.length === 0) {
        addToast(
          'Select a subject and at least one topic you want to learn in return.',
          'warning'
        );
        return;
      }
    }

    if (durationMins < 15 || durationMins > 240) {
      addToast('Session duration must be between 15 and 240 minutes.', 'warning');
      return;
    }

    let maxCollabsValue: number | null = null;
    if (limitCapacity) {
      const parsed = Number(maxCollaborations);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50) {
        addToast(
          'Maximum collaborations must be a whole number between 1 and 50.',
          'warning'
        );
        return;
      }
      maxCollabsValue = parsed;
    }

    if (publishAsActive && !confirmedPublish) {
      addToast(
        'Please check the explicit confirmation box before publishing your teaching opportunity.',
        'warning'
      );
      return;
    }

    const parsedLanguages = parseTopicTokens(languagesInput);
    const finalCapabilities = addUniqueTokens(
      capabilities,
      parseTopicTokens(capabilityDraft)
    );
    if (capabilityDraft.trim()) {
      setCapabilities(finalCapabilities);
      setCapabilityDraft('');
    }

    const subjectFields =
      oppType === 'MUTUAL_LEARNING' && reverseSubj
        ? {
            subjectId: reverseSubj.id,
            subjectName: reverseSubj.name,
            subjectCode: reverseSubj.code,
            topicIds: reverseTopicIds,
            selectedTopics: reverseTopics,
            reverseSubjectId: chosenSubject.id,
            reverseSubjectName: chosenSubject.name,
            reverseSubjectCode: chosenSubject.code,
            reverseTopicIds: topicIds,
            reverseTopics: selectedTopics,
          }
        : {
            subjectId: chosenSubject.id,
            subjectName: chosenSubject.name,
            subjectCode: chosenSubject.code,
            topicIds,
            selectedTopics,
          };

    const payload: CreateLearningOpportunityPayload = {
      opportunityType: oppType,
      ...subjectFields,
      learningGoal: 'Conceptual understanding',
      currentKnowledgeLevel: expertiseLevel,
      expertiseLevel,
      teachingCapabilities: finalCapabilities,
      preferredLearningMethods: methods,
      languages: parsedLanguages.length > 0 ? parsedLanguages : ['English'],
      learningFormat,
      mandatoryFormat,
      availabilitySlots: peerProfile?.availabilitySlots ?? [],
      sessionDurationMinutes: durationMins,
      description: description.trim() || undefined,
      discoverable: true,
      maxCollaborations: maxCollabsValue,
      expiresAt: buildExpiryIso(expiryDays),
      status: publishAsActive ? 'ACTIVE' : 'DRAFT',
      confirmed: publishAsActive,
    };

    if (isSandboxMode) {
      addToast(
        publishAsActive
          ? 'Teaching opportunity saved locally (connect backend API to publish to Neon).'
          : 'Teaching draft saved locally.',
        'info'
      );
      resetPublishForm();
      setActiveTab('my-opportunities');
      return;
    }

    setIsSavingOpp(true);
    try {
      if (editingOppId) {
        const updated = await apiClient.updateLearningOpportunity(
          editingOppId,
          payload
        );
        setMyTeachingOpportunities((prev) =>
          prev.map((o) => (o.id === editingOppId ? updated : o))
        );
        addToast(
          publishAsActive
            ? 'Teaching opportunity updated and active!'
            : 'Teaching opportunity draft updated.',
          'success'
        );
      } else {
        const res = await apiClient.createLearningOpportunity(payload);
        setMyTeachingOpportunities((prev) => [res.opportunity, ...prev]);
        addToast(
          publishAsActive
            ? 'Teaching opportunity published! Eligible learners can now discover it.'
            : 'Saved as Draft. Publish it anytime from My Teaching Opportunities.',
          publishAsActive ? 'success' : 'info'
        );
      }
      resetPublishForm();
      setActiveTab('my-opportunities');
    } catch (err) {
      addToast(
        err instanceof Error
          ? err.message
          : 'Unable to save teaching opportunity.',
        'error'
      );
    } finally {
      setIsSavingOpp(false);
    }
  };

  const handlePublishFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await submitTeachingOpportunity(true);
  };

  const handleOpportunityStatusChange = async (
    opp: LearningOpportunity,
    nextStatus: OpportunityStatus,
    confirmed?: boolean
  ) => {
    if (updatingOppId) return;
    setUpdatingOppId(opp.id);
    try {
      if (isSandboxMode) {
        setMyTeachingOpportunities((prev) =>
          prev.map((item) =>
            item.id === opp.id ? { ...item, status: nextStatus } : item
          )
        );
        return;
      }

      const updated = await apiClient.updateLearningOpportunityStatus(
        opp.id,
        nextStatus,
        confirmed
      );
      setMyTeachingOpportunities((prev) =>
        prev.map((item) => (item.id === opp.id ? updated : item))
      );
      if (nextStatus === 'CANCELLED' || nextStatus === 'PAUSED') {
        const refreshedMatches = await apiClient.listPeerMatches();
        setMatchesOverview(refreshedMatches);
      }
      addToast(
        nextStatus === 'ACTIVE'
          ? 'Teaching opportunity is now ACTIVE.'
          : nextStatus === 'PAUSED'
            ? 'Teaching opportunity paused.'
            : 'Teaching opportunity cancelled.',
        nextStatus === 'ACTIVE' ? 'success' : 'info'
      );
    } catch (err) {
      addToast(
        err instanceof Error
          ? err.message
          : 'Unable to update opportunity status.',
        'error'
      );
    } finally {
      setUpdatingOppId(null);
      setCancelOppTarget(null);
    }
  };

  const openMatchingLearners = async (opp: LearningOpportunity) => {
    setLearnersModal({
      opp,
      loading: true,
      error: null,
      bundle: {
        directRecommendations: [],
        reciprocalRecommendations: [],
        recommendations: [],
      },
    });
    if (isSandboxMode) {
      setLearnersModal((prev) =>
        prev
          ? {
              ...prev,
              loading: false,
              error: 'Live learner matching requires backend API mode.',
            }
          : null
      );
      return;
    }
    try {
      const bundle = await apiClient.getOpportunityRecommendations(opp.id);
      setLearnersModal((prev) =>
        prev ? { ...prev, loading: false, bundle } : null
      );
    } catch (err) {
      setLearnersModal((prev) =>
        prev
          ? {
              ...prev,
              loading: false,
              error:
                err instanceof Error
                  ? err.message
                  : 'Unable to load matching learners.',
            }
          : null
      );
    }
  };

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

  const handleSendMatchRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!matchModal || isSendingMatch) return;
    if (isSandboxMode) {
      addToast('Match requests require backend API mode.', 'info');
      setMatchModal(null);
      return;
    }
    setIsSendingMatch(true);
    try {
      const chosenOpp = myLearningOpportunities.find(
        (o) => o.id === matchModal.linkedOpportunityId
      );
      const effectiveOpportunityId =
        matchModal.linkedOpportunityId ||
        matchModal.defaultOpportunityId ||
        undefined;

      await apiClient.createPeerMatchRequest({
        candidateId: matchModal.candidateId,
        opportunityId: effectiveOpportunityId,
        targetOpportunityId: matchModal.targetOpportunityId,
        learningRequestId: chosenOpp?.legacyLearningRequestId ?? undefined,
        note: matchModal.note.trim() || undefined,
      });

      const [updatedMatches, updatedFeed] = await Promise.all([
        apiClient.listPeerMatches(),
        apiClient.listTeachingOpportunities(),
      ]);
      setMatchesOverview(updatedMatches);
      setInterestedStudents(updatedFeed.interestedStudents);

      addToast(`Match request sent to ${matchModal.displayName}.`, 'success');
      setMatchModal(null);
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to send match request.',
        'error'
      );
    } finally {
      setIsSendingMatch(false);
    }
  };

  const handleRespondMatch = async (
    matchId: string,
    peerName: string,
    action: 'Accept' | 'Decline'
  ) => {
    if (respondingMatchId) return;
    setRespondingMatchId(matchId);
    try {
      await apiClient.respondPeerMatch(matchId, action);
      const [updatedMatches, updatedFeed] = await Promise.all([
        apiClient.listPeerMatches(),
        apiClient.listTeachingOpportunities(),
      ]);
      setMatchesOverview(updatedMatches);
      setInterestedStudents(updatedFeed.interestedStudents);
      if (action === 'Accept') {
        void reloadCollaborations();
      }
      addToast(
        `Match request from ${peerName} ${action === 'Accept' ? 'accepted' : 'declined'}.`,
        action === 'Accept' ? 'success' : 'info'
      );
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to respond to match request.',
        'error'
      );
    } finally {
      setRespondingMatchId(null);
    }
  };

  const activeLearningOpps = useMemo(
    () => myLearningOpportunities.filter((o) => o.status === 'ACTIVE'),
    [myLearningOpportunities]
  );

  const pendingInterestedCount = incomingTeachingMatches.length;

  const approvedTutorSubjects = useMemo(() => {
    const names = new Set<string>();
    approvedTutors.forEach((tutor) => {
      tutor.subjects.forEach((subj) => {
        if (subj.subjectName?.trim()) names.add(subj.subjectName.trim());
      });
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [approvedTutors]);

  const filteredApprovedTutors = useMemo(() => {
    const q = approvedTutorQuery.trim().toLowerCase();
    return approvedTutors.filter((tutor) => {
      if (
        approvedTutorSubjectFilter !== 'ALL' &&
        !tutor.subjects.some(
          (s) => s.subjectName === approvedTutorSubjectFilter
        )
      ) {
        return false;
      }
      if (!q) return true;
      return (
        tutor.name.toLowerCase().includes(q) ||
        (tutor.branch ?? '').toLowerCase().includes(q) ||
        (tutor.qualification ?? '').toLowerCase().includes(q) ||
        (tutor.bio ?? '').toLowerCase().includes(q) ||
        tutor.preferredLanguages.some((lang) =>
          lang.toLowerCase().includes(q)
        ) ||
        tutor.academicLevels.some((lvl) => lvl.toLowerCase().includes(q)) ||
        tutor.subjects.some(
          (s) =>
            s.subjectName.toLowerCase().includes(q) ||
            s.topics.some((t) => t.toLowerCase().includes(q))
        )
      );
    });
  }, [approvedTutorQuery, approvedTutorSubjectFilter, approvedTutors]);

  const tabs: Array<{
    id: TutoringTab;
    label: string;
    count?: number;
  }> = [
    {
      id: 'discover',
      label: 'Discover Teaching Opportunities',
      count:
        discoverOpportunities.length > 0
          ? discoverOpportunities.length
          : undefined,
    },
    {
      id: 'approved-tutors',
      label: 'Approved Tutors',
      count: approvedTutors.length > 0 ? approvedTutors.length : undefined,
    },
    {
      id: 'publish',
      label: editingOppId
        ? 'Edit Teaching Opportunity'
        : 'Publish Teaching Opportunity',
    },
    {
      id: 'my-opportunities',
      label: 'My Teaching Opportunities',
      count:
        myTeachingOpportunities.length > 0
          ? myTeachingOpportunities.length
          : undefined,
    },
    {
      id: 'interested',
      label: 'Students Interested in My Topics',
      count: pendingInterestedCount > 0 ? pendingInterestedCount : undefined,
    },
    {
      id: 'collaborations',
      label: 'Teaching Collaborations',
      count:
        teachingCollaborations.length > 0
          ? teachingCollaborations.length
          : undefined,
    },
    { id: 'profile', label: 'Shared Profile' },
  ];

  const profileSlots = peerProfile?.availabilitySlots ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--color-secondary)]/55 bg-[var(--color-secondary-container)] px-3 py-1 text-xs font-semibold text-[var(--color-on-secondary-container)]">
            <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Unified Peer-to-Teach</span>
          </div>
          <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-[var(--color-text-primary)] sm:text-[28px]">
            Peer-to-Teach &amp; Mentorship
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Discover peer mentors, publish structured teaching or mutual
            learning opportunities, and manage sessions on one shared engine.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-primary)]/45 bg-[var(--color-primary-container)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-on-primary-container)] hover:opacity-90 cursor-pointer"
          >
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Shared Profile</span>
          </button>

          <button
            type="button"
            onClick={() => void loadWorkspace()}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] shadow-[var(--shadow-xs)] hover:bg-[var(--color-bg-subtle)] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Tab Navigation */}
      <nav
        aria-label="Peer-to-Teach sections"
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
              className={`inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold transition-colors duration-[120ms] ease-out cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)] ${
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

      {/* Error Banner */}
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
            className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1 text-xs font-semibold text-[var(--color-text-primary)] cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {initialLoading ? (
        <LoadingState count={3} variant="cards" />
      ) : (
        <>
          {/* TAB 1: DISCOVER TEACHING OPPORTUNITIES */}
          {activeTab === 'discover' && (
            <div className="space-y-5">
              {/* Filter Bar */}
              <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)]">
                <div className="grid gap-3 md:grid-cols-5">
                  <div className="relative md:col-span-2">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-muted)]"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search mentor, subject, topic, or capability..."
                      className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] py-2 pl-9 pr-3 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                    />
                  </div>

                  <select
                    value={filterSubjectId}
                    onChange={(e) => setFilterSubjectId(e.target.value)}
                    aria-label="Filter by subject"
                    className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)]"
                  >
                    <option value="ALL">All Subjects</option>
                    {orderedSubjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.name}
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    value={filterTopic}
                    onChange={(e) => setFilterTopic(e.target.value)}
                    placeholder="Topic filter..."
                    className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                  />

                  <div className="flex gap-2">
                    <select
                      value={filterType}
                      onChange={(e) =>
                        setFilterType(
                          e.target.value as
                            | 'ALL'
                            | 'AVAILABLE_TO_TEACH'
                            | 'MUTUAL_LEARNING'
                        )
                      }
                      aria-label="Filter by opportunity type"
                      className="flex-1 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2.5 py-2 text-xs font-medium text-[var(--color-text-primary)]"
                    >
                      <option value="ALL">All Types</option>
                      <option value="AVAILABLE_TO_TEACH">
                        Available to Teach
                      </option>
                      <option value="MUTUAL_LEARNING">Mutual Learning</option>
                    </select>

                    <select
                      value={filterFormat}
                      onChange={(e) => setFilterFormat(e.target.value)}
                      aria-label="Filter by format"
                      className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2.5 py-2 text-xs font-medium text-[var(--color-text-primary)]"
                    >
                      <option value="ALL">Any Format</option>
                      {LEARNING_FORMATS.map((fmt) => (
                        <option key={fmt} value={fmt}>
                          {fmt}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </section>

              {filteredDiscoverOpportunities.length === 0 ? (
                <EmptyState
                  icon={<GraduationCap className="h-6 w-6" />}
                  title="No active teaching opportunities match your filters"
                  description="Try clearing a filter or publish your own teaching opportunity so peers can find you."
                  actionLabel="Publish Teaching Opportunity"
                  onAction={() => setActiveTab('publish')}
                />
              ) : (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {filteredDiscoverOpportunities.map((opp) => {
                    const {
                      isMutual,
                      teachSubjectId,
                      teachSubjectCode,
                      teachSubjectName,
                      teachTopics,
                      learnSubjectCode,
                      learnSubjectName,
                      learnTopics,
                    } = getOpportunitySubjectInfo(opp);
                    const capacityLabel =
                      opp.maxCollaborations != null
                        ? `${opp.activeCollaborationsCount}/${opp.maxCollaborations} spots filled`
                        : 'Open capacity';

                    return (
                      <article
                        key={opp.id}
                        className={`flex flex-col justify-between rounded-[var(--radius-card)] border bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] ${
                          isMutual
                            ? 'border-[var(--color-secondary)]/70'
                            : 'border-[var(--color-border)]'
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-3">
                              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--color-secondary-container)] text-sm font-bold text-[var(--color-on-secondary-container)]">
                                {getInitials(
                                  opp.studentDisplayName ?? 'Peer Mentor'
                                )}
                              </div>
                              <div className="min-w-0">
                                <h2 className="truncate text-base font-semibold text-[var(--color-text-primary)]">
                                  {opp.studentDisplayName ?? 'Peer Mentor'}
                                </h2>
                                {(opp.branch || opp.semester) && (
                                  <p className="text-xs text-[var(--color-text-muted)]">
                                    {[
                                      opp.branch,
                                      opp.semester
                                        ? `Semester ${opp.semester}`
                                        : null,
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </p>
                                )}
                              </div>
                            </div>

                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                                isMutual
                                  ? 'border-[var(--color-secondary)]/60 bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]'
                                  : 'border-[var(--color-accent)]/50 bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]'
                              }`}
                            >
                              {isMutual && (
                                <ArrowLeftRight
                                  className="h-2.5 w-2.5"
                                  aria-hidden="true"
                                />
                              )}
                              <span>
                                {OPPORTUNITY_TYPE_LABELS[opp.opportunityType]}
                              </span>
                            </span>
                          </div>

                          <div className="mt-3.5 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-sm font-bold text-[var(--color-text-primary)]">
                                {isMutual && (
                                  <span className="mr-1.5 text-xs font-semibold text-[var(--color-text-secondary)]">
                                    Teaches:
                                  </span>
                                )}
                                {teachSubjectCode ? `${teachSubjectCode} · ` : ''}
                                {teachSubjectName}
                              </p>
                              {opp.expertiseLevel && (
                                <SubjectBadge
                                  label={`${opp.expertiseLevel} Mentor`}
                                  size="sm"
                                />
                              )}
                            </div>

                            {teachTopics.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {teachTopics.map((topic) => (
                                  <SubjectBadge
                                    key={topic}
                                    label={topic}
                                    size="sm"
                                  />
                                ))}
                              </div>
                            )}

                            {isMutual && learnSubjectName && (
                              <div className="mt-2.5 border-t border-[var(--color-border)] pt-2 text-xs text-[var(--color-on-secondary-container)]">
                                <span className="font-semibold">
                                  Wants to Learn:
                                </span>{' '}
                                {learnSubjectCode
                                  ? `${learnSubjectCode} · `
                                  : ''}
                                {learnSubjectName}
                                {learnTopics.length > 0
                                  ? ` (${learnTopics.join(', ')})`
                                  : ''}
                              </div>
                            )}
                          </div>

                          {opp.teachingCapabilities.length > 0 && (
                            <div className="mt-3 flex flex-wrap gap-1.5">
                              {opp.teachingCapabilities.map((cap) => (
                                <span
                                  key={cap}
                                  className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--color-text-secondary)]"
                                >
                                  {cap}
                                </span>
                              ))}
                            </div>
                          )}

                          {opp.description && (
                            <p className="mt-3 line-clamp-3 text-xs leading-relaxed text-[var(--color-text-secondary)]">
                              {opp.description}
                            </p>
                          )}

                          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--color-text-muted)]">
                            <span>
                              {opp.learningFormat} ·{' '}
                              {opp.sessionDurationMinutes}m
                            </span>
                            <span>{opp.languages.join(', ')}</span>
                            <span className="font-medium text-[var(--color-text-secondary)]">
                              {capacityLabel}
                            </span>
                          </div>

                          {opp.availabilitySlots.length > 0 && (
                            <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-[var(--color-text-muted)]">
                              <Clock
                                className="h-3.5 w-3.5 shrink-0 text-[var(--color-info)]"
                                aria-hidden="true"
                              />
                              <span className="truncate">
                                {formatSlotLabel(opp.availabilitySlots[0])}
                                {opp.availabilitySlots.length > 1
                                  ? ` (+${opp.availabilitySlots.length - 1} more)`
                                  : ''}
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="mt-4 flex items-center gap-2 border-t border-[var(--color-border)] pt-3.5">
                          <button
                            type="button"
                            onClick={() => void openPublicProfile(opp.studentId)}
                            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-2 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>View Profile</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              const matchingOwn = activeLearningOpps.find(
                                (mine) => mine.subjectId === teachSubjectId
                              );
                              setMatchModal({
                                candidateId: opp.studentId,
                                displayName:
                                  opp.studentDisplayName ?? 'Peer Mentor',
                                subjectLabel: `${teachSubjectCode ? `${teachSubjectCode} · ` : ''}${teachSubjectName}`,
                                targetOpportunityId: opp.id,
                                linkedOpportunityId: matchingOwn?.id ?? '',
                                note: '',
                              });
                            }}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--color-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] cursor-pointer"
                          >
                            <Send className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Request Match</span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 1.5: APPROVED TUTORS DIRECTORY */}
          {activeTab === 'approved-tutors' && (
            <div className="space-y-5">
              {/* Disclaimer & Verification Legend */}
              <div className="rounded-[var(--radius-card-lg)] border border-[#D4C4A8] bg-[#F4F1DE]/70 p-4 text-xs text-[#0D1B2A] space-y-1.5">
                <div className="flex items-center gap-2 font-bold text-[#1B263B]">
                  <ShieldCheck className="h-4 w-4 text-[#415A77]" />
                  <span>Verified Tutor Directory &amp; Credential Transparency</span>
                </div>
                <p className="text-[#1B263B]">
                  Each tutor&apos;s{' '}
                  <strong>declared qualifications</strong> are self-reported,
                  while{' '}
                  <strong>independently verified credentials</strong> reflect
                  administrator review. Subject assessment scores indicate
                  multiple-choice subject accuracy only and are{' '}
                  <strong>not a guarantee of teaching ability</strong>.
                </p>
              </div>

              {/* Search & Subject Filter */}
              <div className="grid grid-cols-1 gap-3 rounded-[var(--radius-card-lg)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)] sm:grid-cols-[1fr_240px]">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={approvedTutorQuery}
                    onChange={(e) => setApprovedTutorQuery(e.target.value)}
                    placeholder="Search approved tutors by name, subject, topic, or language..."
                    className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] py-2 pl-9 pr-3 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-primary)] focus:outline-none"
                  />
                </div>
                <select
                  value={approvedTutorSubjectFilter}
                  onChange={(e) => setApprovedTutorSubjectFilter(e.target.value)}
                  aria-label="Filter approved tutors by subject"
                  className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none"
                >
                  <option value="ALL">All subjects</option>
                  {approvedTutorSubjects.map((subj) => (
                    <option key={subj} value={subj}>
                      {subj}
                    </option>
                  ))}
                </select>
              </div>

              {filteredApprovedTutors.length === 0 ? (
                <EmptyState
                  icon={<GraduationCap className="h-8 w-8" />}
                  title="No approved tutors match your filters"
                  description="Try clearing your search or subject filter to see all approved peer tutors."
                  actionLabel="Reset Filters"
                  onAction={() => {
                    setApprovedTutorQuery('');
                    setApprovedTutorSubjectFilter('ALL');
                  }}
                />
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {filteredApprovedTutors.map((tutor) => {
                    const resolvedScore =
                      tutor.assessmentScore ??
                      tutor.assessmentSummary?.scorePercent ??
                      null;
                    const resolvedDate =
                      tutor.assessmentDate ??
                      tutor.assessmentSummary?.submittedAt ??
                      null;
                    const resolvedStatus =
                      tutor.assessmentStatus ??
                      (resolvedScore != null
                        ? resolvedScore >= 80
                          ? 'Passed subject assessment'
                          : resolvedScore >= 60
                          ? 'Needs further assessment'
                          : 'Not passed'
                        : 'Pending assessment');
                    const feedbackItems = tutor.verifiedFeedback ?? [];
                    const feedbackCount =
                      tutor.feedbackCount ?? feedbackItems.length;
                    const disclaimerText =
                      tutor.scoreDisclaimer || DEFAULT_SCORE_DISCLAIMER;

                    return (
                      <article
                        key={tutor.id}
                        className="flex flex-col justify-between gap-4 rounded-[var(--radius-card-lg)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)]"
                      >
                        <div className="space-y-4">
                          {/* Header */}
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="flex items-center gap-3">
                              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#0D1B2A] font-display text-sm font-bold text-[#F4F1DE]">
                                {tutor.avatarInitials || getInitials(tutor.name)}
                              </div>
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="font-display text-base font-bold text-[var(--color-text-primary)]">
                                    {tutor.name}
                                  </h3>
                                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-900">
                                    <CheckCircle2 className="h-3 w-3" />
                                    Approved Tutor
                                  </span>
                                </div>
                                <p className="text-xs text-[var(--color-text-muted)]">
                                  {[
                                    tutor.branch,
                                    tutor.semester
                                      ? `Sem ${tutor.semester}`
                                      : null,
                                    tutor.tutoringMode
                                      ? `Mode: ${tutor.tutoringMode}`
                                      : null,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </p>
                              </div>
                            </div>

                            {tutor.averageRating != null && (
                              <div className="inline-flex items-center gap-1 rounded-full border border-[#D4C4A8] bg-[#F4F1DE]/70 px-2.5 py-1 text-xs font-bold text-[#0D1B2A]">
                                <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
                                <span>{tutor.averageRating.toFixed(1)}</span>
                                <span className="font-normal text-[#415A77]">
                                  ({feedbackCount})
                                </span>
                              </div>
                            )}
                          </div>

                          {tutor.bio && (
                            <p className="text-xs leading-relaxed text-[var(--color-text-secondary)]">
                              {tutor.bio}
                            </p>
                          )}

                          {/* Selected Subjects & Topics */}
                          <div className="space-y-2">
                            <p className="text-[11px] font-bold uppercase tracking-wide text-[#415A77]">
                              Selected Subjects &amp; Topics
                            </p>
                            <div className="space-y-2">
                              {tutor.subjects.map((subj) => (
                                <div
                                  key={`${tutor.id}-${subj.subjectName}`}
                                  className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-2.5"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs font-bold text-[var(--color-text-primary)]">
                                      {subj.subjectName}
                                    </span>
                                    <span className="rounded-full bg-[#1B263B]/10 px-2 py-0.5 text-[10px] font-semibold text-[#1B263B]">
                                      {subj.academicLevel}
                                    </span>
                                  </div>
                                  {subj.topics.length > 0 && (
                                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                                      {subj.topics.map((topic) => (
                                        <span
                                          key={topic}
                                          className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-2 py-0.5 text-[11px] text-[var(--color-text-secondary)]"
                                        >
                                          {topic}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>

                          {/* Academic Levels & Teaching Languages */}
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-3">
                              <p className="text-[11px] font-bold uppercase tracking-wide text-[#415A77]">
                                Academic Levels
                              </p>
                              <p className="mt-1 text-xs text-[var(--color-text-primary)]">
                                {tutor.academicLevels.length > 0
                                  ? tutor.academicLevels.join(', ')
                                  : 'Not specified'}
                              </p>
                            </div>
                            <div className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-3">
                              <p className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-[#415A77]">
                                <Languages className="h-3.5 w-3.5" />
                                <span>Teaching Languages</span>
                              </p>
                              <p className="mt-1 text-xs text-[var(--color-text-primary)]">
                                {tutor.preferredLanguages.length > 0
                                  ? tutor.preferredLanguages.join(', ')
                                  : 'English'}
                              </p>
                            </div>
                          </div>

                          {/* Declared Qualifications vs Independently Verified Credentials */}
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3">
                              <p className="text-[11px] font-bold uppercase tracking-wide text-[#778DA9]">
                                Declared Qualifications (Self-Reported)
                              </p>
                              <p className="mt-1 text-xs text-[var(--color-text-primary)]">
                                {tutor.qualification || 'Not provided'}
                              </p>
                              {tutor.experience && (
                                <p className="mt-1 text-[11px] text-[var(--color-text-muted)]">
                                  Experience: {tutor.experience}
                                </p>
                              )}
                            </div>

                            <div className="rounded-[var(--radius-input)] border border-emerald-300/70 bg-emerald-50/40 p-3">
                              <p className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-emerald-900">
                                <ShieldCheck className="h-3.5 w-3.5" />
                                <span>Independently Verified Credentials</span>
                              </p>
                              <p className="mt-1 text-xs text-[var(--color-text-primary)]">
                                {tutor.verifiedQualificationNotes ||
                                  'Verified by EduDrishti Administrator.'}
                              </p>
                            </div>
                          </div>

                          {/* Subject Assessment Status + Score + Date */}
                          <div className="rounded-[var(--radius-input)] border border-[#415A77]/30 bg-[#0D1B2A] p-3.5 text-[#F4F1DE] space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 text-xs font-bold text-[#D4C4A8]">
                                <Award className="h-4 w-4" />
                                <span>Subject Assessment</span>
                              </div>
                              <span className="rounded-full bg-[#415A77]/45 px-2.5 py-0.5 text-[11px] font-semibold text-[#F4F1DE]">
                                {resolvedStatus}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-4 text-xs">
                              <span>
                                Score:{' '}
                                <strong className="text-sm text-[#D4C4A8]">
                                  {resolvedScore != null
                                    ? `${resolvedScore}%`
                                    : 'N/A'}
                                </strong>
                              </span>
                              {resolvedDate && (
                                <span className="text-[#778DA9]">
                                  Date: {formatShortDate(resolvedDate)}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#778DA9]">
                              {disclaimerText}
                            </p>
                          </div>

                          {/* Verified Student Feedback */}
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[11px] font-bold uppercase tracking-wide text-[#415A77]">
                                Verified Student Feedback ({feedbackCount})
                              </p>
                            </div>
                            {feedbackItems.length === 0 ? (
                              <p className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-low)] px-3 py-2 text-xs text-[var(--color-text-muted)]">
                                No verified session feedback recorded yet.
                              </p>
                            ) : (
                              <div className="space-y-2">
                                {feedbackItems.slice(0, 3).map((fb) => (
                                  <div
                                    key={fb.id}
                                    className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-2.5 text-xs"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="inline-flex items-center gap-1 font-bold text-[#0D1B2A]">
                                        <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                                        {fb.rating.toFixed(1)}
                                      </span>
                                      {fb.createdAt && (
                                        <span className="text-[11px] text-[var(--color-text-muted)]">
                                          {formatShortDate(fb.createdAt)}
                                        </span>
                                      )}
                                    </div>
                                    {fb.comment && (
                                      <p className="mt-1 text-[var(--color-text-secondary)]">
                                        &ldquo;{fb.comment}&rdquo;
                                      </p>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: PUBLISH / EDIT TEACHING OPPORTUNITY */}
          {activeTab === 'publish' && (
            <div className="grid gap-6 lg:grid-cols-12">
              <form
                onSubmit={handlePublishFormSubmit}
                className="space-y-5 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] sm:p-6 lg:col-span-8"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-border)] pb-4">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                      {editingOppId
                        ? 'Edit Teaching Opportunity'
                        : 'Publish Teaching Opportunity'}
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                      Uses Neon subjects, structured catalog topics, and your
                      shared weekly availability.
                    </p>
                  </div>
                  {editingOppId && (
                    <button
                      type="button"
                      onClick={resetPublishForm}
                      className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-1 text-xs font-semibold text-[var(--color-text-secondary)] cursor-pointer"
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>

                {/* Type Selector */}
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]">
                    Opportunity Type
                  </span>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => setOppType('AVAILABLE_TO_TEACH')}
                      aria-pressed={oppType === 'AVAILABLE_TO_TEACH'}
                      className={`flex items-start gap-3 rounded-[var(--radius-input)] border p-3 text-left transition-colors cursor-pointer ${
                        oppType === 'AVAILABLE_TO_TEACH'
                          ? 'border-[var(--color-primary)] bg-[var(--color-primary-container)]/50'
                          : 'border-[var(--color-border)] bg-[var(--color-bg-subtle)]'
                      }`}
                    >
                      <GraduationCap
                        className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-primary)]"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="text-xs font-bold text-[var(--color-text-primary)]">
                          Available to Teach
                        </p>
                        <p className="text-[11px] text-[var(--color-text-muted)]">
                          Mentor one or multiple learners in a subject you know
                          well.
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setOppType('MUTUAL_LEARNING')}
                      aria-pressed={oppType === 'MUTUAL_LEARNING'}
                      className={`flex items-start gap-3 rounded-[var(--radius-input)] border p-3 text-left transition-colors cursor-pointer ${
                        oppType === 'MUTUAL_LEARNING'
                          ? 'border-[var(--color-secondary)] bg-[var(--color-secondary-container)]/55'
                          : 'border-[var(--color-border)] bg-[var(--color-bg-subtle)]'
                      }`}
                    >
                      <ArrowLeftRight
                        className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-on-secondary-container)]"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="text-xs font-bold text-[var(--color-text-primary)]">
                          Mutual Learning Exchange
                        </p>
                        <p className="text-[11px] text-[var(--color-text-muted)]">
                          Teach one subject while seeking peer help in another.
                        </p>
                      </div>
                    </button>
                  </div>
                </div>

                {/* Subject + Expertise Level */}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="teach-opp-subject"
                      className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                    >
                      Subject You Can Teach{' '}
                      <span className="text-[var(--color-error)]">*</span>
                    </label>
                    <select
                      id="teach-opp-subject"
                      value={effectiveSubjectId}
                      onChange={(e) => {
                        setSubjectId(e.target.value);
                        setTopicIds([]);
                        setSelectedTopics([]);
                      }}
                      className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2.5 text-sm text-[var(--color-text-primary)]"
                    >
                      {orderedSubjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.code} — {s.name} (Sem {s.semesterNumber})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <span className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]">
                      Your Expertise Level
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {KNOWLEDGE_LEVELS.map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setExpertiseLevel(lvl)}
                          aria-pressed={expertiseLevel === lvl}
                          className={`rounded-[var(--radius-input)] border px-2 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                            expertiseLevel === lvl
                              ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                              : 'border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-[var(--color-text-secondary)]'
                          }`}
                        >
                          {lvl}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Topics Covered */}
                <SubjectTopicSelector
                  inputId="teach-opp-topics"
                  label="Topics You Can Teach"
                  required
                  subjectId={effectiveSubjectId}
                  availableCatalogTopics={
                    effectiveSubjectId
                      ? (topicsBySubject[effectiveSubjectId] ?? [])
                      : []
                  }
                  loadingCatalogTopics={
                    Boolean(effectiveSubjectId) &&
                    loadingSubjectId === effectiveSubjectId
                  }
                  selectedTopicIds={topicIds}
                  selectedTopics={selectedTopics}
                  onChange={(ids, names) => {
                    setTopicIds(ids);
                    setSelectedTopics(names);
                  }}
                />

                {/* Reverse Subject & Topics when MUTUAL_LEARNING */}
                {oppType === 'MUTUAL_LEARNING' && (
                  <div className="space-y-4 rounded-[var(--radius-input)] border border-[var(--color-secondary)]/55 bg-[var(--color-secondary-container)]/30 p-4">
                    <div className="flex items-center gap-2">
                      <ArrowLeftRight
                        className="h-4 w-4 text-[var(--color-on-secondary-container)]"
                        aria-hidden="true"
                      />
                      <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--color-on-secondary-container)]">
                        What You Want to Learn in Return
                      </h3>
                    </div>

                    <div>
                      <label
                        htmlFor="teach-opp-reverse-subject"
                        className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                      >
                        Subject to Learn{' '}
                        <span className="text-[var(--color-error)]">*</span>
                      </label>
                      <select
                        id="teach-opp-reverse-subject"
                        value={effectiveReverseSubjectId}
                        onChange={(e) => {
                          setReverseSubjectId(e.target.value);
                          setReverseTopicIds([]);
                          setReverseTopics([]);
                        }}
                        className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-2 text-sm text-[var(--color-text-primary)]"
                      >
                        {orderedSubjects.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.code} — {s.name} (Sem {s.semesterNumber})
                          </option>
                        ))}
                      </select>
                    </div>

                    <SubjectTopicSelector
                      inputId="teach-opp-reverse-topics"
                      label="Topics to Learn"
                      required
                      subjectId={effectiveReverseSubjectId}
                      availableCatalogTopics={
                        effectiveReverseSubjectId
                          ? (topicsBySubject[effectiveReverseSubjectId] ?? [])
                          : []
                      }
                      loadingCatalogTopics={
                        Boolean(effectiveReverseSubjectId) &&
                        loadingSubjectId === effectiveReverseSubjectId
                      }
                      selectedTopicIds={reverseTopicIds}
                      selectedTopics={reverseTopics}
                      onChange={(ids, names) => {
                        setReverseTopicIds(ids);
                        setReverseTopics(names);
                      }}
                    />
                  </div>
                )}

                {/* Teaching Capabilities */}
                <div>
                  <span className="mb-2 block text-xs font-semibold text-[var(--color-text-primary)]">
                    Teaching Capabilities
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {TEACHING_CAPABILITY_PRESETS.map((cap) => {
                      const active = capabilities.includes(cap);
                      return (
                        <button
                          key={cap}
                          type="button"
                          onClick={() =>
                            setCapabilities((prev) =>
                              toggleStringInList(prev, cap)
                            )
                          }
                          aria-pressed={active}
                          className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                            active
                              ? 'border-[var(--color-primary)] bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]'
                              : 'border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-[var(--color-text-secondary)]'
                          }`}
                        >
                          {cap}
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-2 flex gap-2">
                    <input
                      type="text"
                      value={capabilityDraft}
                      onChange={(e) => setCapabilityDraft(e.target.value)}
                      onKeyDown={handleCapabilityKeyDown}
                      placeholder="Add custom capability (e.g. Lab assignment help)..."
                      className="flex-1 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-1.5 text-xs text-[var(--color-text-primary)]"
                    />
                    <button
                      type="button"
                      onClick={handleAddCapability}
                      className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                </div>

                {/* Preferred Teaching Methods */}
                <div>
                  <span className="mb-2 block text-xs font-semibold text-[var(--color-text-primary)]">
                    Preferred Teaching Methods
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {LEARNING_METHODS.map((method) => {
                      const checked = methods.includes(method);
                      return (
                        <label
                          key={method}
                          className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium ${
                            checked
                              ? 'border-[var(--color-accent)]/60 bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]'
                              : 'border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-[var(--color-text-secondary)]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setMethods((prev) =>
                                toggleStringInList(prev, method)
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

                {/* Format + Duration + Languages + Expiry */}
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label
                      htmlFor="teach-opp-format"
                      className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                    >
                      Session Format
                    </label>
                    <select
                      id="teach-opp-format"
                      value={learningFormat}
                      onChange={(e) =>
                        setLearningFormat(e.target.value as PeerLearningFormat)
                      }
                      className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)]"
                    >
                      {LEARNING_FORMATS.map((fmt) => (
                        <option key={fmt} value={fmt}>
                          {fmt}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="teach-opp-duration"
                      className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                    >
                      Duration (mins)
                    </label>
                    <input
                      id="teach-opp-duration"
                      type="number"
                      min={15}
                      max={240}
                      step={15}
                      value={durationMins}
                      onChange={(e) =>
                        setDurationMins(Number(e.target.value) || 60)
                      }
                      className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm tabular-nums text-[var(--color-text-primary)]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="teach-opp-langs"
                      className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                    >
                      Languages
                    </label>
                    <input
                      id="teach-opp-langs"
                      type="text"
                      value={languagesInput}
                      onChange={(e) => setLanguagesInput(e.target.value)}
                      placeholder="English, Hindi"
                      className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="teach-opp-expiry"
                      className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                    >
                      Expiry Window
                    </label>
                    <select
                      id="teach-opp-expiry"
                      value={expiryDays}
                      onChange={(e) => setExpiryDays(e.target.value)}
                      className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)]"
                    >
                      <option value="7">7 days</option>
                      <option value="14">14 days</option>
                      <option value="30">30 days</option>
                      <option value="60">60 days</option>
                      <option value="none">No expiry</option>
                    </select>
                  </div>
                </div>

                {/* Mandatory format + Capacity */}
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3.5 py-2.5">
                    <div>
                      <p className="text-xs font-semibold text-[var(--color-text-primary)]">
                        Require matching format
                      </p>
                      <p className="text-[11px] text-[var(--color-text-muted)]">
                        Strictly match learners requesting this format
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={mandatoryFormat}
                      onChange={(e) => setMandatoryFormat(e.target.checked)}
                      className="h-4 w-4 rounded accent-[var(--color-primary)]"
                    />
                  </label>

                  <div className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3.5 py-2.5">
                    <label className="flex cursor-pointer items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--color-text-primary)]">
                        Cap concurrent learners (maxCollaborations)
                      </span>
                      <input
                        type="checkbox"
                        checked={limitCapacity}
                        onChange={(e) => setLimitCapacity(e.target.checked)}
                        className="h-4 w-4 rounded accent-[var(--color-primary)]"
                      />
                    </label>
                    {limitCapacity ? (
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={maxCollaborations}
                        onChange={(e) => setMaxCollaborations(e.target.value)}
                        aria-label="Max collaborations limit"
                        className="mt-2 w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-2.5 py-1 text-xs tabular-nums text-[var(--color-text-primary)]"
                      />
                    ) : (
                      <p className="mt-1 text-[11px] text-[var(--color-text-muted)]">
                        Unrestricted — multiple independent learners can match.
                      </p>
                    )}
                  </div>
                </div>

                {/* Description */}
                <div>
                  <label
                    htmlFor="teach-opp-desc"
                    className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                  >
                    Session Overview / Teaching Note
                  </label>
                  <textarea
                    id="teach-opp-desc"
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Explain how you structure sessions, prerequisites, or how learners should prepare..."
                    className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)]"
                  />
                </div>

                {/* Explicit Confirmation */}
                <label className="flex cursor-pointer items-start gap-3 rounded-[var(--radius-input)] border border-[var(--color-primary)]/45 bg-[var(--color-primary-soft)] px-4 py-3">
                  <input
                    type="checkbox"
                    checked={confirmedPublish}
                    onChange={(e) => setConfirmedPublish(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded accent-[var(--color-primary)]"
                  />
                  <div>
                    <p className="text-xs font-semibold text-[var(--color-text-primary)]">
                      Confirm publishing this teaching opportunity as ACTIVE
                    </p>
                    <p className="text-[11px] text-[var(--color-text-muted)]">
                      Required before making this opportunity discoverable to
                      learners. You can also save as Draft first.
                    </p>
                  </div>
                </label>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] pt-4">
                  <p className="flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
                    <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      Uses your {profileSlots.length} shared weekly{' '}
                      {profileSlots.length === 1 ? 'slot' : 'slots'} (
                      <button
                        type="button"
                        onClick={() => setActiveTab('profile')}
                        className="font-semibold text-[var(--color-info)] underline cursor-pointer"
                      >
                        Edit in Shared Profile
                      </button>
                      )
                    </span>
                  </p>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isSavingOpp}
                      onClick={() => void submitTeachingOpportunity(false)}
                      className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2.5 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] disabled:opacity-60 cursor-pointer"
                    >
                      Save Draft
                    </button>
                    <button
                      type="submit"
                      disabled={isSavingOpp || !confirmedPublish}
                      className="inline-flex items-center gap-2 rounded-full bg-[var(--color-primary)] px-5 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer"
                    >
                      {isSavingOpp ? (
                        <Loader2
                          className="h-4 w-4 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Check className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>
                        {editingOppId
                          ? 'Save & Publish'
                          : 'Publish Opportunity'}
                      </span>
                    </button>
                  </div>
                </div>
              </form>

              {/* Sidebar: Shared Weekly Availability Snapshot */}
              <aside className="space-y-4 lg:col-span-4">
                <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)]">
                  <h3 className="font-display text-base font-bold text-[var(--color-text-primary)]">
                    Shared Weekly Availability
                  </h3>
                  <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                    Learners are matched against your recurring schedule from
                    the Shared Peer Profile.
                  </p>

                  {profileSlots.length === 0 ? (
                    <div className="mt-4 rounded-[var(--radius-input)] border border-dashed border-[var(--color-border-strong)] bg-[var(--color-bg-subtle)] p-4 text-center text-xs text-[var(--color-text-muted)]">
                      No availability slots saved yet.
                    </div>
                  ) : (
                    <div className="mt-4 space-y-2">
                      {profileSlots.map((slot, idx) => (
                        <div
                          key={`${slot.dayOfWeek}-${slot.startMinute}-${idx}`}
                          className="flex items-center gap-2 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-xs tabular-nums text-[var(--color-text-primary)]"
                        >
                          <Clock
                            className="h-3.5 w-3.5 shrink-0 text-[var(--color-info)]"
                            aria-hidden="true"
                          />
                          <span>{formatSlotLabel(slot)}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setActiveTab('profile')}
                    className="mt-4 w-full rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] cursor-pointer"
                  >
                    Manage Availability &amp; Shared Profile
                  </button>
                </div>
              </aside>
            </div>
          )}

          {/* TAB 3: MY TEACHING OPPORTUNITIES */}
          {activeTab === 'my-opportunities' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)]">
                <div>
                  <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                    My Teaching &amp; Mutual Opportunities
                  </h2>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Edit details, publish drafts, pause/reactivate, inspect
                    matching learners, or close opportunities.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    resetPublishForm();
                    setActiveTab('publish');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>New Teaching Opportunity</span>
                </button>
              </div>

              {myTeachingOpportunities.length === 0 ? (
                <EmptyState
                  icon={<GraduationCap className="h-6 w-6" />}
                  title="No teaching opportunities yet"
                  description="Publish your first teaching or mutual learning opportunity to start helping classmates."
                  actionLabel="Publish Teaching Opportunity"
                  onAction={() => setActiveTab('publish')}
                />
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {myTeachingOpportunities.map((opp) => {
                    const {
                      isMutual,
                      teachSubjectCode,
                      teachSubjectName,
                      teachTopics,
                      learnSubjectCode,
                      learnSubjectName,
                      learnTopics,
                    } = getOpportunitySubjectInfo(opp);

                    return (
                    <article
                      key={opp.id}
                      className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)]"
                    >
                      <div>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <h3 className="text-base font-bold text-[var(--color-text-primary)]">
                              {isMutual && (
                                <span className="mr-1.5 text-xs font-semibold text-[var(--color-text-secondary)]">
                                  Teaches:
                                </span>
                              )}
                              {teachSubjectCode ? `${teachSubjectCode} · ` : ''}
                              {teachSubjectName}
                            </h3>
                            <p className="text-xs text-[var(--color-text-muted)]">
                              {OPPORTUNITY_TYPE_LABELS[opp.opportunityType]} ·{' '}
                              {opp.learningFormat} ·{' '}
                              {opp.sessionDurationMinutes}m
                            </p>
                          </div>
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${OPPORTUNITY_STATUS_BADGE_CLASSES[opp.status]}`}
                          >
                            {opp.status}
                          </span>
                        </div>

                        {teachTopics.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {teachTopics.map((topic) => (
                              <SubjectBadge
                                key={topic}
                                label={topic}
                                size="sm"
                              />
                            ))}
                          </div>
                        )}

                        {isMutual && learnSubjectName && (
                          <p className="mt-2.5 text-xs text-[var(--color-on-secondary-container)]">
                            <span className="font-semibold">
                              Wants to Learn:
                            </span>{' '}
                            {learnSubjectCode ? `${learnSubjectCode} · ` : ''}
                            {learnSubjectName}
                            {learnTopics.length > 0
                              ? ` (${learnTopics.join(', ')})`
                              : ''}
                          </p>
                        )}

                        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--color-text-muted)]">
                          <span>
                            Collaborations: {opp.activeCollaborationsCount}
                            {opp.maxCollaborations != null
                              ? ` / ${opp.maxCollaborations}`
                              : ' (Unrestricted)'}
                          </span>
                          {opp.expiresAt && (
                            <span>
                              Expires {formatShortDate(opp.expiresAt)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-3.5">
                        {opp.status !== 'CANCELLED' &&
                          opp.status !== 'FULFILLED' && (
                            <button
                              type="button"
                              onClick={() => handleEditOpportunity(opp)}
                              className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] cursor-pointer"
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Edit</span>
                            </button>
                          )}

                        {opp.status === 'DRAFT' && (
                          <button
                            type="button"
                            disabled={updatingOppId === opp.id}
                            onClick={() =>
                              void handleOpportunityStatusChange(
                                opp,
                                'ACTIVE',
                                true
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-full bg-[var(--color-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-tertiary)] cursor-pointer"
                          >
                            <PlayCircle
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            <span>Publish Draft</span>
                          </button>
                        )}

                        {opp.status === 'ACTIVE' && (
                          <>
                            <button
                              type="button"
                              onClick={() => void openMatchingLearners(opp)}
                              className="inline-flex items-center gap-1 rounded-full bg-[var(--color-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] cursor-pointer"
                            >
                              <Sparkles
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              <span>Matching Learners</span>
                            </button>

                            <button
                              type="button"
                              disabled={updatingOppId === opp.id}
                              onClick={() =>
                                void handleOpportunityStatusChange(
                                  opp,
                                  'PAUSED'
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-secondary)] cursor-pointer"
                            >
                              <PauseCircle
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              <span>Pause</span>
                            </button>
                          </>
                        )}

                        {opp.status === 'PAUSED' && (
                          <button
                            type="button"
                            disabled={updatingOppId === opp.id}
                            onClick={() =>
                              void handleOpportunityStatusChange(
                                opp,
                                'ACTIVE',
                                true
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--color-accent)]/50 bg-[var(--color-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-tertiary-container)] cursor-pointer"
                          >
                            <PlayCircle
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            <span>Reactivate</span>
                          </button>
                        )}

                        {(opp.status === 'ACTIVE' ||
                          opp.status === 'PAUSED' ||
                          opp.status === 'DRAFT') && (
                          <button
                            type="button"
                            disabled={updatingOppId === opp.id}
                            onClick={() => setCancelOppTarget(opp)}
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--color-error)]/30 bg-[var(--color-error-container)]/50 px-3 py-1.5 text-xs font-semibold text-[var(--color-on-error-container)] cursor-pointer"
                          >
                            <XCircle
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            <span>Close / Cancel</span>
                          </button>
                        )}
                      </div>
                    </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: STUDENTS INTERESTED IN MY TOPICS */}
          {activeTab === 'interested' && (
            <div className="space-y-6">
              {/* Incoming Match Requests */}
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                      Incoming Match Requests
                    </h2>
                    <p className="text-xs text-[var(--color-text-muted)]">
                      Pending learner requests targeting your teaching or mutual
                      opportunities.
                    </p>
                  </div>
                  <span className="rounded-full bg-[var(--color-secondary-container)] px-3 py-1 text-xs font-semibold tabular-nums text-[var(--color-on-secondary-container)]">
                    {incomingTeachingMatches.length} pending
                  </span>
                </div>

                {incomingTeachingMatches.length === 0 ? (
                  <EmptyState
                    icon={<Inbox className="h-5 w-5" />}
                    title="No pending incoming match requests"
                    description="When learners request a match with your teaching opportunities, you can accept or decline them here."
                  />
                ) : (
                  <div className="grid gap-4 md:grid-cols-2">
                    {incomingTeachingMatches.map((req: PeerMatchRequest) => {
                      const targetPeerId = req.peerId || req.requesterId;
                      return (
                        <article
                          key={req.id}
                          className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)]"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <h3 className="text-base font-semibold text-[var(--color-text-primary)]">
                                  {req.peerDisplayName}
                                </h3>
                                {(req.peerBranch || req.peerSemester) && (
                                  <p className="text-xs text-[var(--color-text-muted)]">
                                    {[
                                      req.peerBranch,
                                      req.peerSemester
                                        ? `Semester ${req.peerSemester}`
                                        : null,
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </p>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5">
                                {req.compatibilityScore > 0 && (
                                  <span
                                    className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${BAND_BADGE_CLASSES[req.compatibilityBand]}`}
                                  >
                                    {req.compatibilityScore}%
                                  </span>
                                )}
                                <span
                                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${MATCH_STATUS_BADGE_CLASSES[req.status]}`}
                                >
                                  {req.status}
                                </span>
                              </div>
                            </div>

                            {req.subjectName && (
                              <p className="mt-2 text-xs font-medium text-[var(--color-text-secondary)]">
                                {req.subjectCode ? `${req.subjectCode} · ` : ''}
                                {req.subjectName}
                                {req.learningFormat
                                  ? ` · ${req.learningFormat}`
                                  : ''}
                              </p>
                            )}

                            {req.selectedTopics &&
                              req.selectedTopics.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                  {req.selectedTopics.map((topic) => (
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
                          </div>

                          <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-3">
                            <button
                              type="button"
                              onClick={() => void openPublicProfile(targetPeerId)}
                              className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>View Profile</span>
                            </button>

                            <button
                              type="button"
                              disabled={respondingMatchId === req.id}
                              onClick={() =>
                                void handleRespondMatch(
                                  req.id,
                                  req.peerDisplayName,
                                  'Accept'
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-full bg-[var(--color-accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-on-tertiary)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Accept</span>
                            </button>

                            <button
                              type="button"
                              disabled={respondingMatchId === req.id}
                              onClick={() =>
                                void handleRespondMatch(
                                  req.id,
                                  req.peerDisplayName,
                                  'Decline'
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-full border border-[var(--color-error)]/30 bg-[var(--color-error-container)]/70 px-3.5 py-1.5 text-xs font-semibold text-[var(--color-on-error-container)] disabled:opacity-50 cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Decline</span>
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Matching Learners Looking for My Topics */}
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                      Learners Seeking Your Topics
                    </h2>
                    <p className="text-xs text-[var(--color-text-muted)]">
                      Students with active learning opportunities matching your
                      teaching subjects &amp; topics.
                    </p>
                  </div>
                  <span className="rounded-full bg-[var(--color-primary-container)] px-3 py-1 text-xs font-semibold tabular-nums text-[var(--color-on-primary-container)]">
                    {interestedStudents.length} learners
                  </span>
                </div>

                {interestedStudents.length === 0 ? (
                  <EmptyState
                    icon={<BookOpen className="h-5 w-5" />}
                    title="No matching learners found yet"
                    description="Add subjects & topics to your Shared Profile or publish an ACTIVE teaching opportunity to discover learners."
                    actionLabel="Publish Teaching Opportunity"
                    onAction={() => setActiveTab('publish')}
                  />
                ) : (
                  <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {interestedStudents.map((item) => {
                      const matchingOwnTeach = myTeachingOpportunities.find(
                        (o) =>
                          o.status === 'ACTIVE' &&
                          (o.id === item.targetOpportunityId ||
                            getOpportunitySubjectInfo(o).teachSubjectId ===
                              item.subjectId)
                      );
                      const pendingMatch =
                        item.matchId && item.matchStatus === 'Pending';

                      return (
                        <article
                          key={item.id}
                          className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)]"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <h3 className="text-base font-semibold text-[var(--color-text-primary)]">
                                  {item.displayName}
                                </h3>
                                {(item.branch || item.semester) && (
                                  <p className="text-xs text-[var(--color-text-muted)]">
                                    {[
                                      item.branch,
                                      item.semester
                                        ? `Semester ${item.semester}`
                                        : null,
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </p>
                                )}
                              </div>
                              {item.score !== undefined && item.band && (
                                <span
                                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${BAND_BADGE_CLASSES[item.band]}`}
                                >
                                  {item.score}%
                                </span>
                              )}
                            </div>

                            {item.subjectName && (
                              <p className="mt-2 text-xs font-semibold text-[var(--color-text-primary)]">
                                {item.subjectCode
                                  ? `${item.subjectCode} · `
                                  : ''}
                                {item.subjectName}
                                {item.learningFormat
                                  ? ` · ${item.learningFormat}`
                                  : ''}
                              </p>
                            )}

                            {(item.matchedTopics ?? item.selectedTopics)
                              .length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {(item.matchedTopics ?? item.selectedTopics).map(
                                  (topic) => (
                                    <SubjectBadge
                                      key={topic}
                                      label={topic}
                                      size="sm"
                                    />
                                  )
                                )}
                              </div>
                            )}

                            {item.reasons && item.reasons.length > 0 && (
                              <ul className="mt-2.5 space-y-1">
                                {item.reasons.slice(0, 2).map((reason) => (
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
                          </div>

                          <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-3">
                            <button
                              type="button"
                              onClick={() =>
                                void openPublicProfile(item.studentId)
                              }
                              className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>View Profile</span>
                            </button>

                            {pendingMatch && item.matchId ? (
                              <>
                                <button
                                  type="button"
                                  disabled={respondingMatchId === item.matchId}
                                  onClick={() =>
                                    void handleRespondMatch(
                                      item.matchId!,
                                      item.displayName,
                                      'Accept'
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-full bg-[var(--color-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-tertiary)] cursor-pointer"
                                >
                                  <Check
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  <span>Accept</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={respondingMatchId === item.matchId}
                                  onClick={() =>
                                    void handleRespondMatch(
                                      item.matchId!,
                                      item.displayName,
                                      'Decline'
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-full border border-[var(--color-error)]/30 bg-[var(--color-error-container)]/70 px-3 py-1.5 text-xs font-semibold text-[var(--color-on-error-container)] cursor-pointer"
                                >
                                  <X
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  <span>Decline</span>
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={Boolean(item.matchStatus === 'Accepted')}
                                onClick={() =>
                                  setMatchModal({
                                    candidateId: item.studentId,
                                    displayName: item.displayName,
                                    subjectLabel:
                                      item.subjectName ?? 'Peer Mentoring',
                                    targetOpportunityId: item.opportunityId,
                                    defaultOpportunityId: matchingOwnTeach?.id,
                                    linkedOpportunityId: '',
                                    note: '',
                                  })
                                }
                                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--color-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:opacity-55 cursor-pointer"
                              >
                                <Send
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>
                                  {item.matchStatus === 'Accepted'
                                    ? 'Accepted'
                                    : 'Invite to Session'}
                                </span>
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 5: TEACHING COLLABORATIONS */}
          {activeTab === 'collaborations' && (
            <div className="space-y-5">
              <div className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                    Teaching &amp; Mutual Collaborations
                  </h2>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Schedule sessions and exchange feedback using the shared
                    collaboration workspace.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div
                    role="tablist"
                    aria-label="Filter teaching collaborations"
                    className="flex flex-wrap items-center gap-1.5"
                  >
                    <Filter
                      className="mr-0.5 h-3.5 w-3.5 text-[var(--color-text-muted)]"
                      aria-hidden="true"
                    />
                    {(
                      ['all', 'Active', 'Paused', 'Completed', 'Cancelled'] as const
                    ).map((filterOption) => {
                      const active = collaborationFilter === filterOption;
                      return (
                        <button
                          key={filterOption}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setCollaborationFilter(filterOption)}
                          className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                            active
                              ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                              : 'border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-[var(--color-text-secondary)]'
                          }`}
                        >
                          {filterOption === 'all' ? 'All' : filterOption}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    disabled={refreshingCollaborations}
                    onClick={() => void reloadCollaborations()}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] cursor-pointer"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${refreshingCollaborations ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>Sync</span>
                  </button>
                </div>
              </div>

              {teachingCollaborations.length === 0 ? (
                <EmptyState
                  icon={<UserCheck className="h-6 w-6" />}
                  title="No teaching collaborations yet"
                  description="Accepted teaching or mutual learning match requests create collaborations where you can schedule sessions and leave feedback."
                  actionLabel="Check Interested Students"
                  onAction={() => setActiveTab('interested')}
                />
              ) : (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {teachingCollaborations.map((collab) => {
                    const targetPeerId =
                      collab.peerId ??
                      (collab.requesterId === currentUser.id
                        ? collab.candidateId
                        : collab.requesterId);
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
                              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--color-accent-soft)] text-sm font-bold text-[var(--color-on-tertiary-container)]">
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
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </p>
                              </div>
                            </div>
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${COLLAB_STATUS_BADGE_CLASSES[collab.status]}`}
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
                                <span className="font-semibold text-[var(--color-text-primary)]">
                                  {collab.subjectCode
                                    ? `${collab.subjectCode} · `
                                    : ''}
                                  {collab.subjectName}
                                </span>
                              </div>
                            )}
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[var(--color-text-muted)]">
                                Next Session
                              </span>
                              <span className="tabular-nums font-medium text-[var(--color-text-primary)]">
                                {collab.upcomingSessionAt
                                  ? formatShortDateTime(
                                      collab.upcomingSessionAt,
                                      getBrowserTimezone()
                                    )
                                  : 'None scheduled'}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                openCollaborationDetail(collab.id, false)
                              }
                              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-on-primary)] cursor-pointer"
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
                                className="inline-flex items-center gap-1 rounded-full border border-[var(--color-accent)]/50 bg-[var(--color-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-tertiary-container)] cursor-pointer"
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
                                className="inline-flex items-center gap-1 rounded-full border border-[var(--color-secondary)] bg-[var(--color-secondary-container)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-secondary-container)] cursor-pointer"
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
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] cursor-pointer"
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

          {/* TAB 6: SHARED PROFILE */}
          {activeTab === 'profile' && (
            <SharedPeerProfileForm
              key={peerProfile?.updatedAt ?? peerProfile?.userId ?? 'teach'}
              profile={peerProfile}
              orderedSubjects={orderedSubjects}
              isSandboxMode={isSandboxMode}
              mode="teach"
              onProfileSaved={(updated) => setPeerProfile(updated)}
              onNotify={addToast}
            />
          )}
        </>
      )}

      {/* Modal: Matching Learners for a Teaching Opportunity */}
      <Modal
        isOpen={Boolean(learnersModal)}
        onClose={() => setLearnersModal(null)}
        title={`Matching Learners — ${
          learnersModal
            ? getOpportunitySubjectInfo(learnersModal.opp).teachSubjectName
            : ''
        }`}
        subtitle="Ranked students whose learning requests or profile topics align with your teaching opportunity."
        maxWidth="xl"
      >
        {learnersModal?.loading ? (
          <LoadingState count={2} variant="cards" />
        ) : learnersModal?.error ? (
          <EmptyState
            icon={<AlertCircle className="h-6 w-6" />}
            title="Unable to load matching learners"
            description={learnersModal.error}
          />
        ) : learnersModal &&
          learnersModal.bundle.recommendations.length === 0 ? (
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title="No matching learners right now"
            description="As students create learning opportunities or add topics to their profiles, compatible learners will appear here."
          />
        ) : learnersModal ? (
          <div className="grid gap-4 md:grid-cols-2">
            {learnersModal.bundle.recommendations.map((candidate: PeerRecommendationItem) => {
              const key = `${candidate.candidateId}-${candidate.targetOpportunityId ?? 'learner'}`;
              return (
                <UnifiedRecommendationCard
                  key={key}
                  candidate={candidate}
                  context="teaching"
                  isExpanded={expandedRecKey === key}
                  onToggleExpand={() =>
                    setExpandedRecKey(expandedRecKey === key ? null : key)
                  }
                  onViewProfile={(id) => void openPublicProfile(id)}
                  actionLabel="Invite Learner"
                  onRequestMatch={(cand) => {
                    setMatchModal({
                      candidateId: cand.candidateId,
                      displayName: cand.displayName,
                      subjectLabel: getOpportunitySubjectInfo(learnersModal.opp)
                        .teachSubjectName,
                      targetOpportunityId: cand.targetOpportunityId,
                      defaultOpportunityId: learnersModal.opp.id,
                      linkedOpportunityId: '',
                      note: '',
                    });
                  }}
                />
              );
            })}
          </div>
        ) : null}
      </Modal>

      {/* Modal: Send Match Request */}
      <Modal
        isOpen={Boolean(matchModal)}
        onClose={() => setMatchModal(null)}
        title={`Request Match with ${matchModal?.displayName ?? ''}`}
        subtitle={matchModal?.subjectLabel}
        maxWidth="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setMatchModal(null)}
              className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-sm font-medium text-[var(--color-text-primary)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="tutoring-match-request-form"
              disabled={isSendingMatch}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-[var(--color-on-primary)] disabled:opacity-60 cursor-pointer"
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
          id="tutoring-match-request-form"
          onSubmit={handleSendMatchRequest}
          className="space-y-4"
        >
          {activeLearningOpps.length > 0 && !matchModal?.defaultOpportunityId && (
            <div>
              <label
                htmlFor="tutoring-linked-opp"
                className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
              >
                Link Your Learning Request (optional)
              </label>
              <select
                id="tutoring-linked-opp"
                value={matchModal?.linkedOpportunityId ?? ''}
                onChange={(e) =>
                  setMatchModal((prev) =>
                    prev
                      ? { ...prev, linkedOpportunityId: e.target.value }
                      : null
                  )
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)]"
              >
                <option value="">No linked request (direct match)</option>
                {activeLearningOpps.map((opp) => (
                  <option key={opp.id} value={opp.id}>
                    {opp.subjectCode ? `${opp.subjectCode} · ` : ''}
                    {opp.subjectName} — {opp.selectedTopics.slice(0, 2).join(', ')}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label
              htmlFor="tutoring-match-note"
              className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
            >
              Introduction Note (optional)
            </label>
            <textarea
              id="tutoring-match-note"
              rows={3}
              value={matchModal?.note ?? ''}
              onChange={(e) =>
                setMatchModal((prev) =>
                  prev ? { ...prev, note: e.target.value } : null
                )
              }
              placeholder="Share the topics you'd like to focus on or preferred session times..."
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)]"
            />
          </div>
        </form>
      </Modal>

      {/* Public Peer Profile Modal */}
      <PublicPeerProfileModal
        isOpen={publicProfileModal.isOpen}
        loading={publicProfileModal.loading}
        error={publicProfileModal.error}
        profile={publicProfileModal.profile}
        onClose={() =>
          setPublicProfileModal({
            isOpen: false,
            loading: false,
            error: null,
            profile: null,
          })
        }
      />

      {/* Shared Collaboration Detail, Session Scheduler & Feedback Modal */}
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

      {/* Confirm Cancel Teaching Opportunity */}
      <ConfirmDialog
        isOpen={Boolean(cancelOppTarget)}
        onClose={() => setCancelOppTarget(null)}
        onConfirm={() => {
          if (cancelOppTarget) {
            void handleOpportunityStatusChange(cancelOppTarget, 'CANCELLED');
          }
        }}
        title={`Close & Cancel ${
          cancelOppTarget
            ? getOpportunitySubjectInfo(cancelOppTarget).teachSubjectName ||
              'opportunity'
            : 'opportunity'
        }?`}
        message="Cancelling removes this teaching opportunity from discovery and cancels pending match requests targeting it. Accepted collaborations remain intact."
        confirmLabel="Cancel Opportunity"
        variant="danger"
      />
    </div>
  );
}

export default PeerTutoringPage;
