import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeftRight,
  ArrowUpRight,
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
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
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
  LEARNING_GOALS,
  LEARNING_METHODS,
  MATCH_STATUS_BADGE_CLASSES,
  OPPORTUNITY_STATUS_BADGE_CLASSES,
  OPPORTUNITY_TYPE_LABELS,
  PublicPeerProfileModal,
  SharedPeerProfileForm,
  SubjectTopicSelector,
  UnifiedRecommendationCard,
  formatShortDate,
  formatShortDateTime,
  getBrowserTimezone,
  getEffectiveMatchStatus,
  getInitials,
  getMatchExpiryInfo,
  orderSubjectsForUser,
  toggleStringInList,
  useSubjectTopicsCatalog,
} from '../../components/peer';
import {
  ConfirmDialog,
  EmptyState,
  LoadingState,
  Modal,
  SubjectBadge,
} from '../../components/ui';
import { useAppContext } from '../../context/AppContext';
import { apiClient } from '../../services/apiClient';
import type {
  CollaborationStatus,
  CreateLearningOpportunityPayload,
  KnowledgeLevel,
  LearningGoal,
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

function buildExpiryIso(days: string): string | null {
  if (!days || days === 'none') return null;
  const num = Number(days);
  if (!Number.isFinite(num) || num <= 0) return null;
  return new Date(Date.now() + num * 24 * 60 * 60 * 1000).toISOString();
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

  // Core Shared Peer Connect State
  const [peerProfile, setPeerProfile] = useState<PeerConnectProfile | null>(null);
  const [myOpportunities, setMyOpportunities] = useState<LearningOpportunity[]>([]);
  const [discoverableOpportunities, setDiscoverableOpportunities] = useState<
    LearningOpportunity[]
  >([]);
  const [selectedOpportunityId, setSelectedOpportunityId] = useState<string>('');
  const [recBundle, setRecBundle] = useState<RecommendationBundle>({
    directRecommendations: [],
    reciprocalRecommendations: [],
    recommendations: [],
  });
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

  // Tab 1: Search Discoverable Opportunities (searching alone NEVER publishes!)
  const [browseSearch, setBrowseSearch] = useState('');
  const [browseSubjectId, setBrowseSubjectId] = useState<string>('ALL');
  const [browseTopicFilter, setBrowseTopicFilter] = useState<string>('');

  // Tab 1: Guided Learning Request Form (LOOKING_TO_LEARN or MUTUAL_LEARNING)
  const [reqOpportunityType, setReqOpportunityType] = useState<
    'LOOKING_TO_LEARN' | 'MUTUAL_LEARNING'
  >('LOOKING_TO_LEARN');
  const [reqSubjectId, setReqSubjectId] = useState<string>('');
  const [reqTopicIds, setReqTopicIds] = useState<string[]>([]);
  const [reqTopics, setReqTopics] = useState<string[]>([]);
  const [reqReverseSubjectId, setReqReverseSubjectId] = useState<string>('');
  const [reqReverseTopicIds, setReqReverseTopicIds] = useState<string[]>([]);
  const [reqReverseTopics, setReqReverseTopics] = useState<string[]>([]);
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
  const [reqExpiryDays, setReqExpiryDays] = useState<string>('14');
  const [reqLimitCapacity, setReqLimitCapacity] = useState<boolean>(false);
  const [reqMaxCollaborations, setReqMaxCollaborations] = useState<string>('3');
  const [reqDescription, setReqDescription] = useState<string>('');
  const [reqConfirmed, setReqConfirmed] = useState<boolean>(false);
  const [isCreatingOpportunity, setIsCreatingOpportunity] = useState(false);

  // Lifecycle action states
  const [updatingOppId, setUpdatingOppId] = useState<string | null>(null);
  const [cancelOppTarget, setCancelOppTarget] =
    useState<LearningOpportunity | null>(null);

  const effectiveReqSubjectId = reqSubjectId || orderedSubjects[0]?.id || '';
  const effectiveReverseSubjectId =
    reqReverseSubjectId ||
    orderedSubjects[1]?.id ||
    orderedSubjects[0]?.id ||
    '';

  useEffect(() => {
    if (effectiveReqSubjectId) {
      void ensureSubjectTopics(effectiveReqSubjectId);
    }
  }, [effectiveReqSubjectId, ensureSubjectTopics]);

  useEffect(() => {
    if (reqOpportunityType === 'MUTUAL_LEARNING' && effectiveReverseSubjectId) {
      void ensureSubjectTopics(effectiveReverseSubjectId);
    }
  }, [effectiveReverseSubjectId, ensureSubjectTopics, reqOpportunityType]);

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
    candidateId: string;
    displayName: string;
    score?: number;
    band?: string;
    opportunityId?: string;
    targetOpportunityId?: string;
    learningRequestId?: string;
    recommendationType?: 'DIRECT' | 'RECIPROCAL';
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

  const loadRecommendations = useCallback(
    async (opportunityId: string) => {
      if (!opportunityId || isSandboxMode) {
        setRecBundle({
          directRecommendations: [],
          reciprocalRecommendations: [],
          recommendations: [],
        });
        return;
      }
      setRecommendationsLoading(true);
      setRecommendationsError(null);
      try {
        const bundle = await apiClient.getOpportunityRecommendations(opportunityId);
        setRecBundle(bundle);
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to fetch peer recommendations.';
        setRecommendationsError(message);
        setRecBundle({
          directRecommendations: [],
          reciprocalRecommendations: [],
          recommendations: [],
        });
      } finally {
        setRecommendationsLoading(false);
      }
    },
    [isSandboxMode]
  );

  const fetchWorkspaceData = useCallback(async () => {
    if (isSandboxMode) {
      return { sandbox: true as const };
    }

    const [
      profileRes,
      myOppsRes,
      discoverableRes,
      matchesRes,
      collaborationsRes,
    ] = await Promise.allSettled([
      apiClient.getPeerProfile(),
      apiClient.listLearningOpportunities({ mine: true, limit: 100 }),
      apiClient.listLearningOpportunities({
        status: 'ACTIVE',
        mine: false,
        limit: 50,
      }),
      apiClient.listPeerMatches(),
      apiClient.listPeerCollaborations(),
    ]);

    return {
      sandbox: false as const,
      profileRes,
      myOppsRes,
      discoverableRes,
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
        myOppsRes,
        discoverableRes,
        matchesRes,
        collaborationsRes,
      } = result;
      const errors: string[] = [];

      if (profileRes.status === 'fulfilled') {
        setPeerProfile(profileRes.value);
      } else {
        errors.push(
          profileRes.reason instanceof Error
            ? profileRes.reason.message
            : 'Failed to load peer profile.'
        );
      }

      let nextSelectedOpp = '';
      if (myOppsRes.status === 'fulfilled') {
        const learningMine = myOppsRes.value.items
          .filter(
            (opp) =>
              opp.opportunityType === 'LOOKING_TO_LEARN' ||
              opp.opportunityType === 'MUTUAL_LEARNING'
          )
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setMyOpportunities(learningMine);

        const preferred =
          learningMine.find((o) => o.status === 'ACTIVE') ??
          learningMine.find((o) => o.status === 'DRAFT') ??
          learningMine[0] ??
          null;
        nextSelectedOpp = preferred?.id ?? '';
        setSelectedOpportunityId((prev) =>
          prev && learningMine.some((o) => o.id === prev)
            ? prev
            : nextSelectedOpp
        );
      } else {
        errors.push(
          myOppsRes.reason instanceof Error
            ? myOppsRes.reason.message
            : 'Failed to load learning requests.'
        );
      }

      if (discoverableRes.status === 'fulfilled') {
        setDiscoverableOpportunities(
          discoverableRes.value.items.filter(
            (opp) =>
              opp.studentId !== currentUser.id &&
              (opp.opportunityType === 'AVAILABLE_TO_TEACH' ||
                opp.opportunityType === 'MUTUAL_LEARNING')
          )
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
        setCollaborationsError(
          collaborationsRes.reason instanceof Error
            ? collaborationsRes.reason.message
            : 'Failed to load collaborations.'
        );
      }

      setLoadError(errors.length > 0 ? errors.join(' ') : null);
      setInitialLoading(false);

      if (
        nextSelectedOpp &&
        !isCancelled?.() &&
        myOppsRes.status === 'fulfilled'
      ) {
        const oppObj = myOppsRes.value.items.find(
          (o) => o.id === nextSelectedOpp
        );
        if (oppObj && oppObj.status === 'ACTIVE') {
          await loadRecommendations(nextSelectedOpp);
        }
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

  const selectedOpportunity = useMemo(
    () => myOpportunities.find((o) => o.id === selectedOpportunityId) ?? null,
    [myOpportunities, selectedOpportunityId]
  );

  // Filtered discoverable opportunities in Tab 1 (read-only search)
  const filteredBrowseOpportunities = useMemo(() => {
    const q = browseSearch.trim().toLowerCase();
    const topicQ = browseTopicFilter.trim().toLowerCase();
    return discoverableOpportunities.filter((opp) => {
      if (browseSubjectId !== 'ALL' && opp.subjectId !== browseSubjectId) {
        return false;
      }
      if (
        topicQ &&
        !opp.selectedTopics.some((t) => t.toLowerCase().includes(topicQ))
      ) {
        return false;
      }
      if (q) {
        const hit =
          (opp.studentDisplayName ?? '').toLowerCase().includes(q) ||
          opp.subjectName.toLowerCase().includes(q) ||
          (opp.subjectCode ?? '').toLowerCase().includes(q) ||
          opp.selectedTopics.some((t) => t.toLowerCase().includes(q)) ||
          opp.description.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [
    browseSearch,
    browseSubjectId,
    browseTopicFilter,
    discoverableOpportunities,
  ]);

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

    return {
      received: incomingWithMeta
        .filter((m) => m.effectiveStatus === 'Pending')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      sent: outgoingWithMeta
        .filter((m) => m.effectiveStatus === 'Pending')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      accepted: combined.filter((m) => m.effectiveStatus === 'Accepted'),
      declined: combined.filter((m) => m.effectiveStatus === 'Declined'),
      cancelled: combined.filter((m) => m.effectiveStatus === 'Cancelled'),
      expired: combined.filter((m) => m.effectiveStatus === 'Expired'),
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

  // Create Learning / Mutual Learning Opportunity (Publish ACTIVE with confirmation OR Save Draft)
  const submitLearningOpportunity = async (publishAsActive: boolean) => {
    if (isCreatingOpportunity) return;

    const chosenSubject = orderedSubjects.find(
      (s) => s.id === effectiveReqSubjectId
    );
    if (!chosenSubject) {
      addToast('Please select a subject from the academic catalog.', 'warning');
      return;
    }

    if (reqTopics.length === 0) {
      addToast('Select or add at least one topic you want to learn.', 'warning');
      return;
    }

    let reverseSubject = null;
    if (reqOpportunityType === 'MUTUAL_LEARNING') {
      reverseSubject = orderedSubjects.find(
        (s) => s.id === effectiveReverseSubjectId
      );
      if (!reverseSubject) {
        addToast(
          'Select the subject you can teach in return for Mutual Learning.',
          'warning'
        );
        return;
      }
      if (reqReverseTopics.length === 0) {
        addToast(
          'Select or add at least one topic you can teach in return.',
          'warning'
        );
        return;
      }
    }

    if (reqDurationMins < 15 || reqDurationMins > 240) {
      addToast('Session duration must be between 15 and 240 minutes.', 'warning');
      return;
    }

    let maxCollaborations: number | null = null;
    if (reqLimitCapacity) {
      const parsed = Number(reqMaxCollaborations);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50) {
        addToast(
          'Maximum collaborations must be a whole number between 1 and 50.',
          'warning'
        );
        return;
      }
      maxCollaborations = parsed;
    }

    if (publishAsActive && !reqConfirmed) {
      addToast(
        'Please check the confirmation box before publishing your learning request.',
        'warning'
      );
      return;
    }

    const payload: CreateLearningOpportunityPayload = {
      opportunityType: reqOpportunityType,
      subjectId: chosenSubject.id,
      subjectName: chosenSubject.name,
      subjectCode: chosenSubject.code,
      topicIds: reqTopicIds,
      selectedTopics: reqTopics,
      ...(reqOpportunityType === 'MUTUAL_LEARNING' && reverseSubject
        ? {
            reverseSubjectId: reverseSubject.id,
            reverseSubjectName: reverseSubject.name,
            reverseSubjectCode: reverseSubject.code,
            reverseTopicIds: reqReverseTopicIds,
            reverseTopics: reqReverseTopics,
          }
        : {}),
      learningGoal: reqGoal,
      currentKnowledgeLevel: reqKnowledgeLevel,
      preferredLearningMethods: reqMethods,
      languages: [reqLanguage.trim() || 'English'],
      learningFormat: reqFormat,
      mandatoryFormat: reqMandatoryFormat,
      availabilitySlots: peerProfile?.availabilitySlots ?? [],
      sessionDurationMinutes: reqDurationMins,
      description: reqDescription.trim() || undefined,
      discoverable: true,
      maxCollaborations,
      expiresAt: buildExpiryIso(reqExpiryDays),
      status: publishAsActive ? 'ACTIVE' : 'DRAFT',
      confirmed: publishAsActive,
    };

    if (isSandboxMode) {
      const localOpp: LearningOpportunity = {
        id: `opp-${Date.now()}`,
        studentId: currentUser.id,
        studentDisplayName: currentUser.name,
        branch: currentUser.branch,
        semester: currentUser.semester,
        opportunityType: payload.opportunityType,
        subjectId: payload.subjectId,
        subjectName: payload.subjectName,
        subjectCode: payload.subjectCode,
        topicIds: payload.topicIds ?? [],
        selectedTopics: payload.selectedTopics ?? [],
        reverseSubjectId: payload.reverseSubjectId,
        reverseSubjectName: payload.reverseSubjectName,
        reverseSubjectCode: payload.reverseSubjectCode,
        reverseTopicIds: payload.reverseTopicIds ?? [],
        reverseTopics: payload.reverseTopics ?? [],
        learningGoal: payload.learningGoal ?? 'Conceptual understanding',
        currentKnowledgeLevel: payload.currentKnowledgeLevel ?? 'Beginner',
        teachingCapabilities: [],
        preferredLearningMethods: payload.preferredLearningMethods ?? [],
        languages: payload.languages ?? ['English'],
        learningFormat: payload.learningFormat ?? 'Online',
        mandatoryFormat: Boolean(payload.mandatoryFormat),
        availabilitySlots: payload.availabilitySlots ?? [],
        sessionDurationMinutes: payload.sessionDurationMinutes ?? 60,
        description: payload.description ?? '',
        discoverable: true,
        maxCollaborations: payload.maxCollaborations ?? null,
        activeCollaborationsCount: 0,
        status: publishAsActive ? 'ACTIVE' : 'DRAFT',
        expiresAt: payload.expiresAt ?? null,
        createdAt: new Date().toISOString(),
      };
      setMyOpportunities((prev) => [localOpp, ...prev]);
      setSelectedOpportunityId(localOpp.id);
      if (publishAsActive) {
        setActiveTab('recommendations');
      }
      addToast(
        publishAsActive
          ? 'Learning request saved locally (connect backend API for live scoring).'
          : 'Draft saved locally.',
        'info'
      );
      return;
    }

    setIsCreatingOpportunity(true);
    try {
      const res = await apiClient.createLearningOpportunity(payload);
      setMyOpportunities((prev) => [res.opportunity, ...prev]);
      setSelectedOpportunityId(res.opportunity.id);
      setReqConfirmed(false);
      if (publishAsActive) {
        setRecBundle({
          opportunityId: res.opportunity.id,
          directRecommendations: res.directRecommendations,
          reciprocalRecommendations: res.reciprocalRecommendations,
          recommendations: res.recommendations,
        });
        setActiveTab('recommendations');
        addToast(
          'Learning request published! Viewing ranked direct & reciprocal peers.',
          'success'
        );
        if (res.recommendations.length === 0) {
          await loadRecommendations(res.opportunity.id);
        }
      } else {
        addToast(
          'Saved as Draft. Publish it anytime from Recommended Peers.',
          'info'
        );
      }
    } catch (err) {
      addToast(
        err instanceof Error
          ? err.message
          : 'Failed to save learning opportunity.',
        'error'
      );
    } finally {
      setIsCreatingOpportunity(false);
    }
  };

  const handleFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await submitLearningOpportunity(true);
  };

  const handleSelectOpportunity = async (opportunityId: string) => {
    setSelectedOpportunityId(opportunityId);
    const opp = myOpportunities.find((o) => o.id === opportunityId);
    if (opp && opp.status === 'ACTIVE') {
      await loadRecommendations(opportunityId);
    } else {
      setRecBundle({
        opportunityId,
        directRecommendations: [],
        reciprocalRecommendations: [],
        recommendations: [],
      });
    }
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
        setMyOpportunities((prev) =>
          prev.map((item) =>
            item.id === opp.id ? { ...item, status: nextStatus } : item
          )
        );
        addToast(`Status updated to ${nextStatus} (sandbox).`, 'info');
        return;
      }

      const updated = await apiClient.updateLearningOpportunityStatus(
        opp.id,
        nextStatus,
        confirmed
      );
      setMyOpportunities((prev) =>
        prev.map((item) => (item.id === opp.id ? updated : item))
      );
      if (nextStatus === 'ACTIVE' && selectedOpportunityId === opp.id) {
        await loadRecommendations(opp.id);
      }
      if (nextStatus === 'CANCELLED' || nextStatus === 'PAUSED') {
        const refreshedMatches = await apiClient.listPeerMatches();
        setMatchesOverview(refreshedMatches);
      }
      const msg =
        nextStatus === 'ACTIVE'
          ? 'Opportunity is now ACTIVE!'
          : nextStatus === 'PAUSED'
            ? 'Opportunity paused.'
            : 'Opportunity cancelled.';
      addToast(msg, nextStatus === 'ACTIVE' ? 'success' : 'info');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to update opportunity status.',
        'error'
      );
    } finally {
      setUpdatingOppId(null);
      setCancelOppTarget(null);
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
    if (!matchRequestModal || isSendingMatch) return;
    if (isSandboxMode) {
      addToast('Match requests require backend API mode.', 'info');
      setMatchRequestModal(null);
      return;
    }
    setIsSendingMatch(true);
    try {
      const created = await apiClient.createPeerMatchRequest({
        candidateId: matchRequestModal.candidateId,
        opportunityId: matchRequestModal.opportunityId,
        targetOpportunityId: matchRequestModal.targetOpportunityId,
        learningRequestId: matchRequestModal.learningRequestId,
        note: matchRequestModal.note.trim() || undefined,
      });

      const markExisting = (items: PeerRecommendationItem[]) =>
        items.map((item) =>
          item.candidateId === matchRequestModal.candidateId &&
          (!matchRequestModal.targetOpportunityId ||
            item.targetOpportunityId === matchRequestModal.targetOpportunityId)
            ? {
                ...item,
                existingMatchStatus: created.status,
                existingMatchId: created.id,
              }
            : item
        );

      setRecBundle((prev) => ({
        ...prev,
        directRecommendations: markExisting(prev.directRecommendations),
        reciprocalRecommendations: markExisting(prev.reciprocalRecommendations),
        recommendations: markExisting(prev.recommendations),
      }));

      const updatedMatches = await apiClient.listPeerMatches();
      setMatchesOverview(updatedMatches);
      addToast(
        `Match request sent to ${matchRequestModal.displayName}.`,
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
      if (selectedOpportunity && selectedOpportunity.status === 'ACTIVE') {
        void loadRecommendations(selectedOpportunity.id);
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

  const handleConfirmBlock = async () => {
    if (!blockTarget) return;
    const { candidateId, displayName } = blockTarget;
    try {
      await apiClient.blockPeer(candidateId, blockReason.trim() || undefined);
      setRecBundle((prev) => ({
        ...prev,
        directRecommendations: prev.directRecommendations.filter(
          (i) => i.candidateId !== candidateId
        ),
        reciprocalRecommendations: prev.reciprocalRecommendations.filter(
          (i) => i.candidateId !== candidateId
        ),
        recommendations: prev.recommendations.filter(
          (i) => i.candidateId !== candidateId
        ),
      }));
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
      if (selectedOpportunity && selectedOpportunity.status === 'ACTIVE') {
        await loadRecommendations(selectedOpportunity.id);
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

  const totalRecommendationsCount =
    recBundle.directRecommendations.length +
      recBundle.reciprocalRecommendations.length ||
    recBundle.recommendations.length;

  const tabs: Array<{
    id: PeerConnectTab;
    label: string;
    count?: number;
  }> = [
    { id: 'find', label: 'Find a Peer' },
    {
      id: 'recommendations',
      label: 'Recommended Peers',
      count:
        totalRecommendationsCount > 0 ? totalRecommendationsCount : undefined,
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
    { id: 'profile', label: 'Shared Peer Profile' },
  ];

  const profileDiscoverable = peerProfile?.discoverable ?? true;
  const profileSlotsCount = peerProfile?.availabilitySlots?.length ?? 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--color-primary)]/45 bg-[var(--color-primary-container)] px-3 py-1 text-xs font-semibold text-[var(--color-on-primary-container)]">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Unified Smart Peer Connect</span>
          </div>
          <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-[var(--color-text-primary)] sm:text-[28px]">
            Smart Peer Connect
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Search peer mentors, publish direct or mutual learning requests, and
            collaborate with explainable compatibility scoring.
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
            <div className="space-y-6">
              <div className="grid gap-6 lg:grid-cols-12">
                {/* Guided Learning / Mutual Request Form */}
                <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] sm:p-6 lg:col-span-8">
                  <div className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-border)] pb-4">
                    <div>
                      <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                        Guided Learning Request
                      </h2>
                      <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                        Create a Looking to Learn or Mutual Learning Exchange
                        request, or save as a draft before publishing.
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
                    <form onSubmit={handleFormSubmit} className="space-y-5">
                      {/* Opportunity Mode Toggle */}
                      <div>
                        <span className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]">
                          Request Mode
                        </span>
                        <div className="grid gap-2.5 sm:grid-cols-2">
                          <button
                            type="button"
                            onClick={() =>
                              setReqOpportunityType('LOOKING_TO_LEARN')
                            }
                            aria-pressed={
                              reqOpportunityType === 'LOOKING_TO_LEARN'
                            }
                            className={`flex items-start gap-3 rounded-[var(--radius-input)] border p-3 text-left transition-colors cursor-pointer ${
                              reqOpportunityType === 'LOOKING_TO_LEARN'
                                ? 'border-[var(--color-primary)] bg-[var(--color-primary-container)]/50'
                                : 'border-[var(--color-border)] bg-[var(--color-bg-subtle)] hover:bg-[var(--color-surface-container)]'
                            }`}
                          >
                            <BookOpen
                              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-primary)]"
                              aria-hidden="true"
                            />
                            <div>
                              <p className="text-xs font-bold text-[var(--color-text-primary)]">
                                Looking to Learn
                              </p>
                              <p className="text-[11px] text-[var(--color-text-muted)]">
                                Find peer tutors &amp; study partners for a
                                subject and topics.
                              </p>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setReqOpportunityType('MUTUAL_LEARNING')
                            }
                            aria-pressed={
                              reqOpportunityType === 'MUTUAL_LEARNING'
                            }
                            className={`flex items-start gap-3 rounded-[var(--radius-input)] border p-3 text-left transition-colors cursor-pointer ${
                              reqOpportunityType === 'MUTUAL_LEARNING'
                                ? 'border-[var(--color-secondary)] bg-[var(--color-secondary-container)]/55'
                                : 'border-[var(--color-border)] bg-[var(--color-bg-subtle)] hover:bg-[var(--color-surface-container)]'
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
                                Learn one subject while offering to teach
                                another in return.
                              </p>
                            </div>
                          </button>
                        </div>
                      </div>

                      {/* Primary Subject + Goal */}
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor="peer-req-subject"
                            className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                          >
                            Subject to Learn{' '}
                            <span className="text-[var(--color-error)]">*</span>
                          </label>
                          <select
                            id="peer-req-subject"
                            value={effectiveReqSubjectId}
                            onChange={(e) => {
                              setReqSubjectId(e.target.value);
                              setReqTopicIds([]);
                              setReqTopics([]);
                            }}
                            className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2.5 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                          >
                            {orderedSubjects.map((subj) => (
                              <option key={subj.id} value={subj.id}>
                                {subj.code} — {subj.name} (Sem{' '}
                                {subj.semesterNumber}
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

                      {/* Primary Neon Subject Topics Selector */}
                      <SubjectTopicSelector
                        inputId="peer-req-topics"
                        label="Topics to Learn"
                        required
                        subjectId={effectiveReqSubjectId}
                        availableCatalogTopics={
                          effectiveReqSubjectId
                            ? (topicsBySubject[effectiveReqSubjectId] ?? [])
                            : []
                        }
                        loadingCatalogTopics={
                          Boolean(effectiveReqSubjectId) &&
                          loadingSubjectId === effectiveReqSubjectId
                        }
                        selectedTopicIds={reqTopicIds}
                        selectedTopics={reqTopics}
                        onChange={(nextIds, nextTopics) => {
                          setReqTopicIds(nextIds);
                          setReqTopics(nextTopics);
                        }}
                      />

                      {/* Reverse / Mutual Teaching Subject & Topics */}
                      {reqOpportunityType === 'MUTUAL_LEARNING' && (
                        <div className="space-y-4 rounded-[var(--radius-input)] border border-[var(--color-secondary)]/55 bg-[var(--color-secondary-container)]/30 p-4">
                          <div className="flex items-center gap-2">
                            <ArrowLeftRight
                              className="h-4 w-4 text-[var(--color-on-secondary-container)]"
                              aria-hidden="true"
                            />
                            <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--color-on-secondary-container)]">
                              What You Can Teach in Return (Mutual Learning)
                            </h3>
                          </div>

                          <div>
                            <label
                              htmlFor="peer-req-reverse-subject"
                              className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                            >
                              Subject You Can Teach{' '}
                              <span className="text-[var(--color-error)]">*</span>
                            </label>
                            <select
                              id="peer-req-reverse-subject"
                              value={effectiveReverseSubjectId}
                              onChange={(e) => {
                                setReqReverseSubjectId(e.target.value);
                                setReqReverseTopicIds([]);
                                setReqReverseTopics([]);
                              }}
                              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                            >
                              {orderedSubjects.map((subj) => (
                                <option key={subj.id} value={subj.id}>
                                  {subj.code} — {subj.name} (Sem{' '}
                                  {subj.semesterNumber})
                                </option>
                              ))}
                            </select>
                          </div>

                          <SubjectTopicSelector
                            inputId="peer-req-reverse-topics"
                            label="Topics You Can Teach in Return"
                            required
                            subjectId={effectiveReverseSubjectId}
                            availableCatalogTopics={
                              effectiveReverseSubjectId
                                ? (topicsBySubject[effectiveReverseSubjectId] ??
                                  [])
                                : []
                            }
                            loadingCatalogTopics={
                              Boolean(effectiveReverseSubjectId) &&
                              loadingSubjectId === effectiveReverseSubjectId
                            }
                            selectedTopicIds={reqReverseTopicIds}
                            selectedTopics={reqReverseTopics}
                            onChange={(nextIds, nextTopics) => {
                              setReqReverseTopicIds(nextIds);
                              setReqReverseTopics(nextTopics);
                            }}
                            placeholder="Add topics you can teach (e.g. Recursion, SQL Joins)"
                          />
                        </div>
                      )}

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
                                    setReqMethods((prev) =>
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

                      {/* Format + Mandatory + Expiry + Capacity */}
                      <div className="grid gap-4 sm:grid-cols-2">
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

                        <div>
                          <label
                            htmlFor="peer-req-expiry"
                            className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                          >
                            Opportunity Window
                          </label>
                          <select
                            id="peer-req-expiry"
                            value={reqExpiryDays}
                            onChange={(e) => setReqExpiryDays(e.target.value)}
                            className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2.5 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                          >
                            <option value="7">Expires in 7 days</option>
                            <option value="14">Expires in 14 days</option>
                            <option value="30">Expires in 30 days</option>
                            <option value="none">No automatic expiry</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2">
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

                        <div className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3.5 py-2.5">
                          <label className="flex cursor-pointer items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[var(--color-text-primary)]">
                              Limit max collaborations
                            </span>
                            <input
                              type="checkbox"
                              checked={reqLimitCapacity}
                              onChange={(e) =>
                                setReqLimitCapacity(e.target.checked)
                              }
                              className="h-4 w-4 rounded accent-[var(--color-primary)]"
                            />
                          </label>
                          {reqLimitCapacity ? (
                            <input
                              type="number"
                              min={1}
                              max={50}
                              value={reqMaxCollaborations}
                              onChange={(e) =>
                                setReqMaxCollaborations(e.target.value)
                              }
                              aria-label="Max collaborations for this request"
                              className="mt-2 w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-2.5 py-1 text-xs tabular-nums text-[var(--color-text-primary)]"
                            />
                          ) : (
                            <p className="mt-1 text-[11px] text-[var(--color-text-muted)]">
                              Unrestricted unless set (1–50).
                            </p>
                          )}
                        </div>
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

                      {/* Explicit Publishing Confirmation */}
                      <label className="flex cursor-pointer items-start gap-3 rounded-[var(--radius-input)] border border-[var(--color-primary)]/45 bg-[var(--color-primary-soft)] px-4 py-3">
                        <input
                          type="checkbox"
                          checked={reqConfirmed}
                          onChange={(e) => setReqConfirmed(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded accent-[var(--color-primary)]"
                        />
                        <div>
                          <p className="text-xs font-semibold text-[var(--color-text-primary)]">
                            Confirm publishing this learning opportunity to
                            eligible peers
                          </p>
                          <p className="text-[11px] text-[var(--color-text-muted)]">
                            Searching alone never publishes. Check this box to
                            make your request ACTIVE for matching, or click Save
                            as Draft.
                          </p>
                        </div>
                      </label>

                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] pt-4">
                        <p className="flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
                          <CalendarClock
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          <span>
                            Uses your {profileSlotsCount} saved availability{' '}
                            {profileSlotsCount === 1 ? 'slot' : 'slots'} from{' '}
                            <button
                              type="button"
                              onClick={() => setActiveTab('profile')}
                              className="font-semibold text-[var(--color-info)] underline cursor-pointer"
                            >
                              Shared Peer Profile
                            </button>
                            .
                          </span>
                        </p>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isCreatingOpportunity}
                            onClick={() => void submitLearningOpportunity(false)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2.5 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] disabled:opacity-60 cursor-pointer"
                          >
                            <span>Save as Draft</span>
                          </button>

                          <button
                            type="submit"
                            disabled={isCreatingOpportunity || !reqConfirmed}
                            className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-5 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer"
                          >
                            {isCreatingOpportunity ? (
                              <Loader2
                                className="h-4 w-4 animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <Sparkles className="h-4 w-4" aria-hidden="true" />
                            )}
                            <span>Publish &amp; Find Peers</span>
                          </button>
                        </div>
                      </div>
                    </form>
                  )}
                </section>

                {/* Sidebar: My Learning Opportunities */}
                <aside className="space-y-4 lg:col-span-4">
                  <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)]">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-display text-base font-bold text-[var(--color-text-primary)]">
                        Your Learning Opportunities
                      </h2>
                      <span className="rounded-full bg-[var(--color-surface-container)] px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[var(--color-text-secondary)]">
                        {myOpportunities.length}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                      Publish drafts, pause/reactivate, or view ranked peers.
                    </p>

                    {myOpportunities.length === 0 ? (
                      <div className="mt-4 rounded-[var(--radius-input)] border border-dashed border-[var(--color-border-strong)] bg-[var(--color-bg-subtle)] p-4 text-center text-xs text-[var(--color-text-muted)]">
                        No learning opportunities yet. Create one to get ranked
                        direct and reciprocal peer recommendations.
                      </div>
                    ) : (
                      <div className="mt-4 space-y-3">
                        {myOpportunities.map((opp) => (
                          <div
                            key={opp.id}
                            className={`rounded-[var(--radius-input)] border p-3.5 transition-colors ${
                              selectedOpportunityId === opp.id
                                ? 'border-[var(--color-primary)] bg-[var(--color-primary-container)]/35'
                                : 'border-[var(--color-border)] bg-[var(--color-bg-subtle)]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-[var(--color-text-primary)]">
                                  {opp.subjectCode
                                    ? `${opp.subjectCode} · `
                                    : ''}
                                  {opp.subjectName}
                                </p>
                                <p className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
                                  {OPPORTUNITY_TYPE_LABELS[opp.opportunityType]}{' '}
                                  · {opp.learningGoal}
                                </p>
                              </div>
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${OPPORTUNITY_STATUS_BADGE_CLASSES[opp.status]}`}
                              >
                                {opp.status}
                              </span>
                            </div>

                            {opp.selectedTopics.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1">
                                {opp.selectedTopics.slice(0, 3).map((topic) => (
                                  <SubjectBadge
                                    key={topic}
                                    label={topic}
                                    size="sm"
                                  />
                                ))}
                                {opp.selectedTopics.length > 3 && (
                                  <span className="text-[11px] text-[var(--color-text-muted)]">
                                    +{opp.selectedTopics.length - 3} more
                                  </span>
                                )}
                              </div>
                            )}

                            {opp.opportunityType === 'MUTUAL_LEARNING' &&
                              opp.reverseSubjectName && (
                                <p className="mt-1.5 text-[11px] font-medium text-[var(--color-on-secondary-container)]">
                                  Offers in return: {opp.reverseSubjectName}
                                </p>
                              )}

                            <div className="mt-3 flex flex-wrap items-center gap-1.5">
                              {opp.status === 'ACTIVE' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    void handleSelectOpportunity(opp.id);
                                    setActiveTab('recommendations');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-full bg-[var(--color-primary)] px-3 py-1 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] cursor-pointer"
                                >
                                  <Sparkles
                                    className="h-3 w-3"
                                    aria-hidden="true"
                                  />
                                  <span>View Peers</span>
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
                                  className="inline-flex items-center gap-1 rounded-full bg-[var(--color-accent)] px-3 py-1 text-xs font-semibold text-[var(--color-on-tertiary)] hover:opacity-90 cursor-pointer"
                                >
                                  <PlayCircle
                                    className="h-3 w-3"
                                    aria-hidden="true"
                                  />
                                  <span>Publish Draft</span>
                                </button>
                              )}

                              {opp.status === 'ACTIVE' && (
                                <button
                                  type="button"
                                  disabled={updatingOppId === opp.id}
                                  onClick={() =>
                                    void handleOpportunityStatusChange(
                                      opp,
                                      'PAUSED'
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-container)] cursor-pointer"
                                >
                                  <PauseCircle
                                    className="h-3 w-3"
                                    aria-hidden="true"
                                  />
                                  <span>Pause</span>
                                </button>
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
                                  className="inline-flex items-center gap-1 rounded-full border border-[var(--color-accent)]/50 bg-[var(--color-accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--color-on-tertiary-container)] cursor-pointer"
                                >
                                  <PlayCircle
                                    className="h-3 w-3"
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
                                  className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--color-error)] hover:bg-[var(--color-error-container)]/40 cursor-pointer"
                                >
                                  <span>Cancel</span>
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

              {/* Read-Only Browse & Search Active Teaching / Mutual Opportunities */}
              <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] sm:p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] pb-3">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                      Browse Active Peer Mentors &amp; Mutual Exchanges
                    </h2>
                    <p className="text-xs text-[var(--color-text-muted)]">
                      Search discoverable peers without publishing a request.
                    </p>
                  </div>
                  <span className="rounded-full bg-[var(--color-secondary-container)] px-3 py-1 text-xs font-semibold tabular-nums text-[var(--color-on-secondary-container)]">
                    {filteredBrowseOpportunities.length} available
                  </span>
                </div>

                <div className="mb-4 grid gap-3 sm:grid-cols-3">
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-muted)]"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={browseSearch}
                      onChange={(e) => setBrowseSearch(e.target.value)}
                      placeholder="Search mentor, subject, or topic..."
                      className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] py-2 pl-9 pr-3 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                    />
                  </div>

                  <select
                    value={browseSubjectId}
                    onChange={(e) => setBrowseSubjectId(e.target.value)}
                    aria-label="Filter available mentors by subject"
                    className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)]"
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
                    value={browseTopicFilter}
                    onChange={(e) => setBrowseTopicFilter(e.target.value)}
                    placeholder="Filter by topic keyword..."
                    className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                  />
                </div>

                {filteredBrowseOpportunities.length === 0 ? (
                  <EmptyState
                    icon={<Search className="h-5 w-5" />}
                    title="No matching mentor opportunities"
                    description="Adjust your filters or publish your guided learning request above to receive ranked recommendations."
                  />
                ) : (
                  <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {filteredBrowseOpportunities.slice(0, 9).map((opp) => (
                      <article
                        key={opp.id}
                        className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)]/50 p-4"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-bold text-[var(--color-text-primary)]">
                                {opp.studentDisplayName ?? 'Peer Mentor'}
                              </p>
                              <p className="text-xs text-[var(--color-text-muted)]">
                                {[
                                  opp.branch,
                                  opp.semester ? `Sem ${opp.semester}` : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            </div>
                            <span className="rounded-full border border-[var(--color-secondary)]/60 bg-[var(--color-secondary-container)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--color-on-secondary-container)]">
                              {OPPORTUNITY_TYPE_LABELS[opp.opportunityType]}
                            </span>
                          </div>

                          <p className="mt-2.5 text-xs font-semibold text-[var(--color-text-primary)]">
                            {opp.subjectCode ? `${opp.subjectCode} · ` : ''}
                            {opp.subjectName}
                          </p>

                          {opp.selectedTopics.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {opp.selectedTopics.slice(0, 4).map((topic) => (
                                <SubjectBadge
                                  key={topic}
                                  label={topic}
                                  size="sm"
                                />
                              ))}
                            </div>
                          )}

                          {opp.opportunityType === 'MUTUAL_LEARNING' &&
                            opp.reverseSubjectName && (
                              <p className="mt-2 text-[11px] text-[var(--color-on-secondary-container)]">
                                Wants to learn: {opp.reverseSubjectName}
                                {opp.reverseTopics.length > 0
                                  ? ` (${opp.reverseTopics.slice(0, 2).join(', ')})`
                                  : ''}
                              </p>
                            )}

                          <p className="mt-2 text-[11px] text-[var(--color-text-muted)]">
                            {opp.learningFormat} · {opp.sessionDurationMinutes}m
                            {opp.expertiseLevel ? ` · ${opp.expertiseLevel}` : ''}
                          </p>
                        </div>

                        <div className="mt-3 flex items-center gap-2 border-t border-[var(--color-border)] pt-3">
                          <button
                            type="button"
                            onClick={() => void openPublicProfile(opp.studentId)}
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Profile</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setMatchRequestModal({
                                candidateId: opp.studentId,
                                displayName:
                                  opp.studentDisplayName ?? 'Peer Mentor',
                                opportunityId:
                                  selectedOpportunity?.status === 'ACTIVE'
                                    ? selectedOpportunity.id
                                    : undefined,
                                targetOpportunityId: opp.id,
                                learningRequestId:
                                  selectedOpportunity?.legacyLearningRequestId ??
                                  undefined,
                                note: '',
                              })
                            }
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--color-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] cursor-pointer"
                          >
                            <Send className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Request Match</span>
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 2: RECOMMENDED PEERS */}
          {activeTab === 'recommendations' && (
            <div className="space-y-6">
              {/* Opportunity Selector & Lifecycle Bar */}
              <section className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)] lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                  <label
                    htmlFor="rec-opp-select"
                    className="shrink-0 text-xs font-semibold text-[var(--color-text-primary)]"
                  >
                    Learning Opportunity:
                  </label>
                  {myOpportunities.length > 0 ? (
                    <select
                      id="rec-opp-select"
                      value={selectedOpportunityId}
                      onChange={(e) =>
                        void handleSelectOpportunity(e.target.value)
                      }
                      className="w-full max-w-xl rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                    >
                      {myOpportunities.map((opp) => (
                        <option key={opp.id} value={opp.id}>
                          [{opp.status}]{' '}
                          {opp.subjectCode ? `${opp.subjectCode} · ` : ''}
                          {opp.subjectName} —{' '}
                          {OPPORTUNITY_TYPE_LABELS[opp.opportunityType]}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="text-sm text-[var(--color-text-muted)]">
                      No learning opportunities yet
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {selectedOpportunity && (
                    <>
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${OPPORTUNITY_STATUS_BADGE_CLASSES[selectedOpportunity.status]}`}
                      >
                        {selectedOpportunity.status}
                      </span>

                      {selectedOpportunity.status === 'DRAFT' && (
                        <button
                          type="button"
                          disabled={updatingOppId === selectedOpportunity.id}
                          onClick={() =>
                            void handleOpportunityStatusChange(
                              selectedOpportunity,
                              'ACTIVE',
                              true
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-accent)] px-3.5 py-2 text-xs font-semibold text-[var(--color-on-tertiary)] hover:opacity-90 cursor-pointer"
                        >
                          <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Publish Draft</span>
                        </button>
                      )}

                      {selectedOpportunity.status === 'ACTIVE' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void loadRecommendations(selectedOpportunity.id)
                            }
                            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3.5 py-2 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-surface-container)] cursor-pointer"
                          >
                            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Recompute</span>
                          </button>
                          <button
                            type="button"
                            disabled={updatingOppId === selectedOpportunity.id}
                            onClick={() =>
                              void handleOpportunityStatusChange(
                                selectedOpportunity,
                                'PAUSED'
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-2 text-xs font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] cursor-pointer"
                          >
                            <PauseCircle
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            <span>Pause</span>
                          </button>
                        </>
                      )}

                      {selectedOpportunity.status === 'PAUSED' && (
                        <button
                          type="button"
                          disabled={updatingOppId === selectedOpportunity.id}
                          onClick={() =>
                            void handleOpportunityStatusChange(
                              selectedOpportunity,
                              'ACTIVE',
                              true
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-accent)]/50 bg-[var(--color-accent-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--color-on-tertiary-container)] cursor-pointer"
                        >
                          <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Reactivate</span>
                        </button>
                      )}

                      {(selectedOpportunity.status === 'ACTIVE' ||
                        selectedOpportunity.status === 'PAUSED' ||
                        selectedOpportunity.status === 'DRAFT') && (
                        <button
                          type="button"
                          disabled={updatingOppId === selectedOpportunity.id}
                          onClick={() => setCancelOppTarget(selectedOpportunity)}
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--color-error)]/30 bg-[var(--color-error-container)]/50 px-3 py-2 text-xs font-semibold text-[var(--color-on-error-container)] hover:bg-[var(--color-error-container)] cursor-pointer"
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Cancel</span>
                        </button>
                      )}
                    </>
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
                  Direct recommendations score peers who can teach your
                  requested topics. Reciprocal recommendations highlight mutual
                  exchanges where both peers help each other — all matches
                  require explicit request and acceptance.
                </span>
              </div>

              {!selectedOpportunity ? (
                <EmptyState
                  icon={<Sparkles className="h-6 w-6" />}
                  title="Create a learning opportunity first"
                  description="Pick a subject and topics in Find a Peer to see ranked direct & reciprocal peer recommendations."
                  actionLabel="Create Learning Request"
                  onAction={() => setActiveTab('find')}
                />
              ) : selectedOpportunity.status !== 'ACTIVE' ? (
                <EmptyState
                  icon={<PauseCircle className="h-6 w-6" />}
                  title={`This opportunity is ${selectedOpportunity.status}`}
                  description={
                    selectedOpportunity.status === 'DRAFT'
                      ? 'Publish this draft to compute live direct and reciprocal peer recommendations.'
                      : 'Reactivate or create a new active learning request to compute fresh recommendations.'
                  }
                  actionLabel={
                    selectedOpportunity.status === 'DRAFT'
                      ? 'Publish Draft'
                      : selectedOpportunity.status === 'PAUSED'
                        ? 'Reactivate'
                        : 'Create New Request'
                  }
                  onAction={() => {
                    if (
                      selectedOpportunity.status === 'DRAFT' ||
                      selectedOpportunity.status === 'PAUSED'
                    ) {
                      void handleOpportunityStatusChange(
                        selectedOpportunity,
                        'ACTIVE',
                        true
                      );
                    } else {
                      setActiveTab('find');
                    }
                  }}
                />
              ) : recommendationsLoading ? (
                <LoadingState count={3} variant="cards" />
              ) : recommendationsError ? (
                <EmptyState
                  icon={<AlertCircle className="h-6 w-6" />}
                  title="Could not load peer recommendations"
                  description={recommendationsError}
                  actionLabel="Retry"
                  onAction={() =>
                    void loadRecommendations(selectedOpportunity.id)
                  }
                />
              ) : recBundle.directRecommendations.length === 0 &&
                recBundle.reciprocalRecommendations.length === 0 ? (
                <EmptyState
                  icon={<Users className="h-6 w-6" />}
                  title="No eligible peers found yet"
                  description="No discoverable peers matched this subject/format right now. Try relaxing the mandatory format filter or updating your availability slots."
                  actionLabel="Adjust Request"
                  onAction={() => setActiveTab('find')}
                />
              ) : (
                <div className="space-y-8">
                  {/* Section 1: Direct Teaching & Study Recommendations */}
                  <section className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                          Direct Teaching &amp; Study Recommendations
                        </h2>
                        <p className="text-xs text-[var(--color-text-muted)]">
                          Peers whose active teaching opportunities or profile
                          topics match what you want to learn.
                        </p>
                      </div>
                      <span className="rounded-full bg-[var(--color-primary-container)] px-3 py-1 text-xs font-semibold tabular-nums text-[var(--color-on-primary-container)]">
                        {recBundle.directRecommendations.length} matches
                      </span>
                    </div>

                    {recBundle.directRecommendations.length === 0 ? (
                      <div className="rounded-[var(--radius-card)] border border-dashed border-[var(--color-border-strong)] bg-[var(--color-bg-subtle)] p-6 text-center text-xs text-[var(--color-text-muted)]">
                        No direct teaching matches found for this opportunity yet.
                      </div>
                    ) : (
                      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                        {recBundle.directRecommendations.map((candidate) => {
                          const key = `direct-${candidate.candidateId}-${candidate.targetOpportunityId ?? 'profile'}`;
                          return (
                            <UnifiedRecommendationCard
                              key={key}
                              candidate={candidate}
                              context="learning"
                              isExpanded={expandedCandidateId === key}
                              onToggleExpand={() =>
                                setExpandedCandidateId(
                                  expandedCandidateId === key ? null : key
                                )
                              }
                              onViewProfile={(id) => void openPublicProfile(id)}
                              onRequestMatch={(cand) =>
                                setMatchRequestModal({
                                  candidateId: cand.candidateId,
                                  displayName: cand.displayName,
                                  score: cand.score,
                                  band: cand.band,
                                  opportunityId: selectedOpportunity.id,
                                  targetOpportunityId: cand.targetOpportunityId,
                                  learningRequestId:
                                    selectedOpportunity.legacyLearningRequestId ??
                                    undefined,
                                  recommendationType: cand.recommendationType,
                                  note: '',
                                })
                              }
                              onBlockPeer={(cand) => {
                                setBlockReason('');
                                setBlockTarget({
                                  candidateId: cand.candidateId,
                                  displayName: cand.displayName,
                                });
                              }}
                            />
                          );
                        })}
                      </div>
                    )}
                  </section>

                  {/* Section 2: Reciprocal / Mutual Learning Matches */}
                  <section className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]">
                          <ArrowLeftRight
                            className="h-4 w-4"
                            aria-hidden="true"
                          />
                        </span>
                        <div>
                          <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                            Reciprocal / Mutual Learning Matches
                          </h2>
                          <p className="text-xs text-[var(--color-text-muted)]">
                            Bidirectional matches where you and a peer can teach
                            each other — reviewed with forward &amp; reverse
                            scores.
                          </p>
                        </div>
                      </div>
                      <span className="rounded-full bg-[var(--color-secondary-container)] px-3 py-1 text-xs font-semibold tabular-nums text-[var(--color-on-secondary-container)]">
                        {recBundle.reciprocalRecommendations.length} mutual
                      </span>
                    </div>

                    {recBundle.reciprocalRecommendations.length === 0 ? (
                      <div className="rounded-[var(--radius-card)] border border-dashed border-[var(--color-border-strong)] bg-[var(--color-bg-subtle)] p-6 text-center text-xs text-[var(--color-text-muted)]">
                        No reciprocal matches right now. Adding teachable
                        subjects to your{' '}
                        <button
                          type="button"
                          onClick={() => setActiveTab('profile')}
                          className="font-semibold text-[var(--color-info)] underline cursor-pointer"
                        >
                          Shared Peer Profile
                        </button>{' '}
                        or creating a Mutual Learning Exchange increases
                        reciprocal matches.
                      </div>
                    ) : (
                      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                        {recBundle.reciprocalRecommendations.map((candidate) => {
                          const key = `recip-${candidate.candidateId}-${candidate.targetOpportunityId ?? 'profile'}`;
                          return (
                            <UnifiedRecommendationCard
                              key={key}
                              candidate={candidate}
                              context="learning"
                              isExpanded={expandedCandidateId === key}
                              onToggleExpand={() =>
                                setExpandedCandidateId(
                                  expandedCandidateId === key ? null : key
                                )
                              }
                              onViewProfile={(id) => void openPublicProfile(id)}
                              onRequestMatch={(cand) =>
                                setMatchRequestModal({
                                  candidateId: cand.candidateId,
                                  displayName: cand.displayName,
                                  score: cand.score,
                                  band: cand.band,
                                  opportunityId: selectedOpportunity.id,
                                  targetOpportunityId: cand.targetOpportunityId,
                                  learningRequestId:
                                    selectedOpportunity.legacyLearningRequestId ??
                                    undefined,
                                  recommendationType: 'RECIPROCAL',
                                  note: '',
                                })
                              }
                              onBlockPeer={(cand) => {
                                setBlockReason('');
                                setBlockTarget({
                                  candidateId: cand.candidateId,
                                  displayName: cand.displayName,
                                });
                              }}
                            />
                          );
                        })}
                      </div>
                    )}
                  </section>
                </div>
              )}

              {/* Blocked Peers Management */}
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
              <div className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                    Match Request Lifecycle
                  </h2>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Review incoming invitations, manage pending sent requests,
                    and track accepted or historical matches.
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
                        subtitle: 'Pending invitations you have sent to peers.',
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
                        emptyDescription: 'Cancelled match requests appear here.',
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
                                        {(req.peerBranch ||
                                          req.peerSemester) && (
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

                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {req.compatibilityScore > 0 && (
                                          <span
                                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${BAND_BADGE_CLASSES[req.compatibilityBand]}`}
                                          >
                                            {req.compatibilityScore}%
                                          </span>
                                        )}
                                        <span
                                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${MATCH_STATUS_BADGE_CLASSES[effectiveStatus]}`}
                                        >
                                          {effectiveStatus}
                                        </span>
                                      </div>
                                    </div>

                                    {req.subjectName && (
                                      <p className="mt-2 text-xs font-medium text-[var(--color-text-secondary)]">
                                        {req.subjectCode
                                          ? `${req.subjectCode} · `
                                          : ''}
                                        {req.subjectName}
                                        {req.learningGoal
                                          ? ` · ${req.learningGoal}`
                                          : ''}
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
              <div className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                    Peer Collaborations
                  </h2>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Manage active study partnerships, schedule sessions, and
                    share post-collaboration feedback.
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
                            <div className="flex flex-col items-end gap-1">
                              <span
                                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${COLLAB_STATUS_BADGE_CLASSES[collab.status]}`}
                              >
                                {collab.status}
                              </span>
                              {collab.collaborationMode === 'RECIPROCAL' && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-secondary-container)] px-2 py-0.5 text-[10px] font-semibold text-[var(--color-on-secondary-container)]">
                                  <ArrowLeftRight
                                    className="h-2.5 w-2.5"
                                    aria-hidden="true"
                                  />
                                  Mutual
                                </span>
                              )}
                            </div>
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

          {/* TAB 5: SHARED PEER PROFILE */}
          {activeTab === 'profile' && (
            <SharedPeerProfileForm
              key={peerProfile?.updatedAt ?? peerProfile?.userId ?? 'connect'}
              profile={peerProfile}
              orderedSubjects={orderedSubjects}
              isSandboxMode={isSandboxMode}
              mode="connect"
              onProfileSaved={(updated) => setPeerProfile(updated)}
              onNotify={addToast}
            />
          )}
        </>
      )}

      {/* Modal: Privacy-Safe Public Peer Profile */}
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

      {/* Modal: Send Match Request */}
      <Modal
        isOpen={Boolean(matchRequestModal)}
        onClose={() => setMatchRequestModal(null)}
        title={`Request Match with ${matchRequestModal?.displayName ?? ''}`}
        subtitle={
          matchRequestModal?.score !== undefined
            ? `${matchRequestModal.score}% compatibility · ${matchRequestModal.band ?? ''}${matchRequestModal.recommendationType === 'RECIPROCAL' ? ' · Reciprocal Mutual Learning' : ''}`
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
          {matchRequestModal?.recommendationType === 'RECIPROCAL' && (
            <div className="rounded-[var(--radius-input)] border border-[var(--color-secondary)]/50 bg-[var(--color-secondary-container)]/40 px-3 py-2 text-xs text-[var(--color-on-secondary-container)]">
              This is a reciprocal mutual learning recommendation. Sending a
              request notifies your peer so both sides can explicitly agree.
            </div>
          )}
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

      {/* Confirm Dialog: Cancel Learning Opportunity */}
      <ConfirmDialog
        isOpen={Boolean(cancelOppTarget)}
        onClose={() => setCancelOppTarget(null)}
        onConfirm={() => {
          if (cancelOppTarget) {
            void handleOpportunityStatusChange(cancelOppTarget, 'CANCELLED');
          }
        }}
        title={`Cancel ${cancelOppTarget?.subjectName ?? 'opportunity'}?`}
        message="Cancelling withdraws this learning opportunity from peer discovery and cancels any pending match requests referencing it. Accepted collaborations remain intact."
        confirmLabel="Cancel Opportunity"
        variant="danger"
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
