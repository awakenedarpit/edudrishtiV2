import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Archive,
  Crown,
  Globe,
  Layers,
  Lock,
  Plus,
  Users,
} from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import type {
  CreateGroupPayload,
  GroupJoinPolicy,
  GroupStatus,
  StudyGroup,
  StudyMode,
} from '../types';
import {
  EmptyState,
  Modal,
  SearchBar,
  StudyGroupCard,
  SubjectBadge,
} from '../components/ui';

type GroupTab = 'all' | 'created' | 'joined';
type StatusFilter = 'ACTIVE' | 'ALL' | 'ARCHIVED';

const STUDY_MODES: StudyMode[] = ['Online', 'In-Person', 'Hybrid'];

interface GroupFormState {
  name: string;
  subject: string;
  description: string;
  schedule: string;
  studyMode: StudyMode;
  joinPolicy: GroupJoinPolicy;
  locationOrLink: string;
  maxMembers: string;
  tags: string;
  nextSession: string;
}

type GroupFormErrors = Partial<Record<keyof GroupFormState, string>>;

const INITIAL_FORM_STATE: GroupFormState = {
  name: '',
  subject: '',
  description: '',
  schedule: '',
  studyMode: 'Online',
  joinPolicy: 'OPEN',
  locationOrLink: '',
  maxMembers: '8',
  tags: '',
  nextSession: '',
};

export function StudyGroupsPage() {
  const navigate = useNavigate();
  const {
    groups,
    joinedGroupIds,
    currentUser,
    subjects,
    joinGroup,
    leaveGroup,
    createGroup,
    submitGroupJoinRequest,
    listCreatedGroups,
    listJoinedGroups,
    addToast,
  } = useAppContext();

  const [activeTab, setActiveTab] = useState<GroupTab>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ACTIVE');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSubject, setSelectedSubject] = useState('');
  const [selectedMode, setSelectedMode] = useState('');
  const [selectedPolicy, setSelectedPolicy] = useState<'' | GroupJoinPolicy>('');

  const [createdGroupsCache, setCreatedGroupsCache] = useState<StudyGroup[] | null>(
    null
  );
  const [joinedGroupsCache, setJoinedGroupsCache] = useState<StudyGroup[] | null>(
    null
  );

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formState, setFormState] = useState<GroupFormState>(INITIAL_FORM_STATE);
  const [formErrors, setFormErrors] = useState<GroupFormErrors>({});

  // Quick Request-to-Join Modal for RESTRICTED groups
  const [requestGroupTarget, setRequestGroupTarget] = useState<StudyGroup | null>(
    null
  );
  const [requestNote, setRequestNote] = useState('');
  const [isSubmittingRequest, setIsSubmittingRequest] = useState(false);

  useEffect(() => {
    if (activeTab === 'created') {
      void listCreatedGroups()
        .then((list) => setCreatedGroupsCache(list))
        .catch(() => {});
    } else if (activeTab === 'joined') {
      void listJoinedGroups()
        .then((list) => setJoinedGroupsCache(list))
        .catch(() => {});
    }
  }, [activeTab, listCreatedGroups, listJoinedGroups]);

  const subjectOptions = useMemo(() => {
    const set = new Set<string>();
    subjects.forEach((s) => {
      if (s.name) set.add(s.name);
    });
    groups.forEach((g) => {
      if (g.subject) set.add(g.subject);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [groups, subjects]);

  const isMemberOfGroup = useCallback(
    (group: StudyGroup) =>
      Boolean(group.isMember) ||
      joinedGroupIds.includes(group.id) ||
      group.memberIds.includes(currentUser.id),
    [joinedGroupIds, currentUser.id]
  );

  const getGroupStatus = (group: StudyGroup): GroupStatus =>
    group.status === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE';

  const getGroupPolicy = (group: StudyGroup): GroupJoinPolicy =>
    group.joinPolicy === 'RESTRICTED' ? 'RESTRICTED' : 'OPEN';

  const allActiveGroupsCount = useMemo(
    () => groups.filter((g) => getGroupStatus(g) === 'ACTIVE').length,
    [groups]
  );

  const createdGroupsList = useMemo(() => {
    const localCreated = groups.filter((g) => g.creatorId === currentUser.id);
    if (!createdGroupsCache) return localCreated;
    const map = new Map<string, StudyGroup>();
    createdGroupsCache.forEach((g) => map.set(g.id, g));
    localCreated.forEach((g) => map.set(g.id, g));
    return Array.from(map.values());
  }, [createdGroupsCache, currentUser.id, groups]);

  const joinedGroupsList = useMemo(() => {
    const localJoined = groups.filter((g) => isMemberOfGroup(g));
    if (!joinedGroupsCache) return localJoined;
    const map = new Map<string, StudyGroup>();
    joinedGroupsCache.forEach((g) => map.set(g.id, g));
    localJoined.forEach((g) => map.set(g.id, g));
    return Array.from(map.values());
  }, [groups, isMemberOfGroup, joinedGroupsCache]);

  const tabBaseGroups = useMemo(() => {
    if (activeTab === 'created') return createdGroupsList;
    if (activeTab === 'joined') return joinedGroupsList;
    return groups;
  }, [activeTab, createdGroupsList, groups, joinedGroupsList]);

  const filteredGroups = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return tabBaseGroups.filter((group) => {
      const status = getGroupStatus(group);
      if (statusFilter === 'ACTIVE' && status !== 'ACTIVE') return false;
      if (statusFilter === 'ARCHIVED' && status !== 'ARCHIVED') return false;

      if (query) {
        const matchesName = group.name.toLowerCase().includes(query);
        const matchesTopic = group.description.toLowerCase().includes(query);
        const matchesSubject = group.subject.toLowerCase().includes(query);
        const matchesTags = group.tags.some((tag) =>
          tag.toLowerCase().includes(query)
        );
        if (!matchesName && !matchesTopic && !matchesSubject && !matchesTags) {
          return false;
        }
      }

      if (selectedSubject && group.subject !== selectedSubject) {
        return false;
      }

      if (selectedMode && group.studyMode !== selectedMode) {
        return false;
      }

      if (selectedPolicy && getGroupPolicy(group) !== selectedPolicy) {
        return false;
      }

      return true;
    });
  }, [
    tabBaseGroups,
    statusFilter,
    searchQuery,
    selectedSubject,
    selectedMode,
    selectedPolicy,
  ]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      selectedSubject ||
      selectedMode ||
      selectedPolicy ||
      (activeTab === 'all' && statusFilter !== 'ACTIVE') ||
      (activeTab !== 'all' && statusFilter !== 'ALL')
  );

  const handleTabChange = (tab: GroupTab) => {
    setActiveTab(tab);
    setStatusFilter(tab === 'all' ? 'ACTIVE' : 'ALL');
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedSubject('');
    setSelectedMode('');
    setSelectedPolicy('');
    setStatusFilter(activeTab === 'all' ? 'ACTIVE' : 'ALL');
  };

  const handleOpenCreateModal = () => {
    setFormState({
      ...INITIAL_FORM_STATE,
      subject: subjects[0]?.name ?? subjectOptions[0] ?? '',
    });
    setFormErrors({});
    setIsCreateOpen(true);
  };

  const updateFormField = <K extends keyof GroupFormState>(
    field: K,
    value: GroupFormState[K]
  ) => {
    setFormState((prev) => ({ ...prev, [field]: value }));
    if (formErrors[field]) {
      setFormErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const validateForm = (): boolean => {
    const errors: GroupFormErrors = {};

    if (formState.name.trim().length < 3) {
      errors.name = 'Group name must be at least 3 characters.';
    }

    if (!formState.subject.trim()) {
      errors.subject = 'Please select or enter a subject.';
    }

    if (formState.description.trim().length < 15) {
      errors.description =
        'Provide a brief description (at least 15 characters).';
    }

    if (!formState.schedule.trim()) {
      errors.schedule = 'Enter a recurring study schedule.';
    }

    if (!formState.locationOrLink.trim()) {
      errors.locationOrLink =
        'Provide a campus location or online meeting link.';
    }

    const parsedMax = Number(formState.maxMembers);
    if (!Number.isInteger(parsedMax) || parsedMax < 2 || parsedMax > 30) {
      errors.maxMembers = 'Max members must be a whole number from 2 to 30.';
    }

    if (!formState.nextSession.trim()) {
      errors.nextSession = 'Specify when the next session takes place.';
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!validateForm() || isSubmitting) return;

    const parsedTags = formState.tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const matchedSubject = subjects.find(
      (s) => s.name.toLowerCase() === formState.subject.trim().toLowerCase()
    );

    const payload: CreateGroupPayload = {
      name: formState.name.trim(),
      subject: formState.subject.trim(),
      subjectId: matchedSubject?.id,
      description: formState.description.trim(),
      schedule: formState.schedule.trim(),
      studyMode: formState.studyMode,
      joinPolicy: formState.joinPolicy,
      locationOrLink: formState.locationOrLink.trim(),
      maxMembers: Number(formState.maxMembers),
      tags: parsedTags,
      nextSession: formState.nextSession.trim(),
      branch: currentUser.branch,
      semester: currentUser.semester,
    };

    setIsSubmitting(true);
    try {
      const created = await createGroup(payload);
      setCreatedGroupsCache((prev) =>
        prev ? [created, ...prev.filter((g) => g.id !== created.id)] : null
      );
      setJoinedGroupsCache((prev) =>
        prev ? [created, ...prev.filter((g) => g.id !== created.id)] : null
      );
      setIsCreateOpen(false);
      setFormState(INITIAL_FORM_STATE);
      setFormErrors({});
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to create study group.',
        'error'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleJoinGroup = (groupId: string) => {
    const target = tabBaseGroups.find((g) => g.id === groupId);
    if (target && getGroupStatus(target) === 'ARCHIVED') {
      addToast('Archived study groups no longer accept new members.', 'warning');
      return;
    }
    if (target && getGroupPolicy(target) === 'RESTRICTED') {
      if (target.myJoinRequestStatus === 'PENDING') {
        addToast(
          'Your join request for this restricted group is already pending.',
          'info'
        );
        return;
      }
      setRequestNote('');
      setRequestGroupTarget(target);
      return;
    }

    void joinGroup(groupId).catch((err: unknown) => {
      addToast(
        err instanceof Error ? err.message : 'Unable to join study group.',
        'error'
      );
    });
  };

  const handleLeaveGroup = (groupId: string) => {
    void leaveGroup(groupId).catch((err: unknown) => {
      addToast(
        err instanceof Error ? err.message : 'Unable to leave study group.',
        'error'
      );
    });
  };

  const handleSubmitJoinRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!requestGroupTarget || isSubmittingRequest) return;
    setIsSubmittingRequest(true);
    try {
      await submitGroupJoinRequest(requestGroupTarget.id, requestNote.trim());
      setRequestGroupTarget(null);
      setRequestNote('');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to submit join request.',
        'error'
      );
    } finally {
      setIsSubmittingRequest(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[var(--color-text-primary)]">
            Study groups
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Join focused peer circles or start your own weekly study pod across
            campus and online.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenCreateModal}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          <span>Create new group</span>
        </button>
      </div>

      {/* Tabs + Filters */}
      <div className="space-y-4 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)] p-4">
        <div className="flex flex-col gap-3 border-b border-[var(--color-border)] pb-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-low)] p-1 sm:rounded-full">
            <button
              type="button"
              onClick={() => handleTabChange('all')}
              className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors duration-[120ms] ease-out cursor-pointer ${
                activeTab === 'all'
                  ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              <Layers className="h-4 w-4" />
              <span>All Active Groups</span>
              <span
                className={`font-mono-meta rounded-full px-2 py-0.5 text-xs font-semibold ${
                  activeTab === 'all'
                    ? 'bg-[var(--color-on-primary)]/15 text-[var(--color-on-primary)]'
                    : 'bg-[var(--color-surface-container)] text-[var(--color-text-secondary)]'
                }`}
              >
                {allActiveGroupsCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleTabChange('created')}
              className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors duration-[120ms] ease-out cursor-pointer ${
                activeTab === 'created'
                  ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              <Crown className="h-4 w-4" />
              <span>Created by Me</span>
              <span
                className={`font-mono-meta rounded-full px-2 py-0.5 text-xs font-semibold ${
                  activeTab === 'created'
                    ? 'bg-[var(--color-on-primary)]/15 text-[var(--color-on-primary)]'
                    : 'bg-[var(--color-surface-container)] text-[var(--color-text-secondary)]'
                }`}
              >
                {createdGroupsList.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleTabChange('joined')}
              className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors duration-[120ms] ease-out cursor-pointer ${
                activeTab === 'joined'
                  ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              <Users className="h-4 w-4" />
              <span>Joined by Me</span>
              <span
                className={`font-mono-meta rounded-full px-2 py-0.5 text-xs font-semibold ${
                  activeTab === 'joined'
                    ? 'bg-[var(--color-on-primary)]/15 text-[var(--color-on-primary)]'
                    : 'bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]'
                }`}
              >
                {joinedGroupsList.length}
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Status Visibility Toggle (Active / All / Archived) */}
            <div
              className="inline-flex rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] p-1"
              role="group"
              aria-label="Filter by group status"
            >
              {(['ACTIVE', 'ALL', 'ARCHIVED'] as const).map((statusOpt) => (
                <button
                  key={statusOpt}
                  type="button"
                  onClick={() => setStatusFilter(statusOpt)}
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                    statusFilter === statusOpt
                      ? 'bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]'
                      : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  {statusOpt === 'ARCHIVED' && (
                    <Archive className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>
                    {statusOpt === 'ACTIVE'
                      ? 'Active'
                      : statusOpt === 'ARCHIVED'
                        ? 'Archived'
                        : 'All Statuses'}
                  </span>
                </button>
              ))}
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="rounded-full px-3 py-1 text-xs font-semibold text-[var(--color-info)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-low)] cursor-pointer"
              >
                Reset filters
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="md:col-span-5">
            <SearchBar
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search by group name, topic, or tag..."
            />
          </div>

          <div className="md:col-span-3">
            <select
              aria-label="Filter by subject"
              value={selectedSubject}
              onChange={(e) => setSelectedSubject(e.target.value)}
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none transition-colors duration-[120ms] ease-out focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              <option value="">All subjects</option>
              {subjectOptions.map((subject) => (
                <option key={subject} value={subject}>
                  {subject}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Filter by study mode"
              value={selectedMode}
              onChange={(e) => setSelectedMode(e.target.value)}
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none transition-colors duration-[120ms] ease-out focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              <option value="">All modes</option>
              {STUDY_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {mode}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Filter by join policy"
              value={selectedPolicy}
              onChange={(e) =>
                setSelectedPolicy(e.target.value as '' | GroupJoinPolicy)
              }
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none transition-colors duration-[120ms] ease-out focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              <option value="">All policies</option>
              <option value="OPEN">Open Join</option>
              <option value="RESTRICTED">Restricted</option>
            </select>
          </div>
        </div>

        {/* Quick Subject Filter Pills */}
        {subjectOptions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="mr-1 text-xs font-medium text-[var(--color-text-muted)]">
              Live subjects:
            </span>
            {subjectOptions.slice(0, 6).map((subject) => (
              <SubjectBadge
                key={subject}
                label={subject}
                size="sm"
                active={selectedSubject === subject}
                onClick={() =>
                  setSelectedSubject((prev) => (prev === subject ? '' : subject))
                }
              />
            ))}
          </div>
        )}
      </div>

      {/* Group Grid */}
      {filteredGroups.length === 0 ? (
        <EmptyState
          icon={<Users className="h-8 w-8 text-[var(--color-text-muted)]" />}
          title={
            activeTab === 'created' && !hasActiveFilters
              ? 'You have not created any study groups yet'
              : activeTab === 'joined' && !hasActiveFilters
                ? 'You have not joined any study groups yet'
                : 'No study groups match your filters'
          }
          description={
            activeTab === 'created' && !hasActiveFilters
              ? 'Start a study circle for one of your subjects and invite peers.'
              : activeTab === 'joined' && !hasActiveFilters
                ? 'Explore active peer circles to join a group or create a new one for your subject.'
                : 'Try clearing your search or switching the status, subject, or policy filter.'
          }
          actionLabel={
            hasActiveFilters
              ? 'Reset filters'
              : activeTab === 'joined'
                ? 'Browse all active groups'
                : 'Create new group'
          }
          onAction={
            hasActiveFilters
              ? handleResetFilters
              : activeTab === 'joined'
                ? () => handleTabChange('all')
                : handleOpenCreateModal
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredGroups.map((group) => {
            const policy = getGroupPolicy(group);
            const status = getGroupStatus(group);
            const isCreator = group.creatorId === currentUser.id;

            return (
              <div key={group.id} className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5 px-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                        policy === 'RESTRICTED'
                          ? 'border-[var(--color-warning)]/35 bg-[var(--color-warning-soft)] text-[var(--color-text-primary)]'
                          : 'border-[var(--color-accent)]/45 bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]'
                      }`}
                    >
                      {policy === 'RESTRICTED' ? (
                        <Lock className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Globe className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>
                        {policy === 'RESTRICTED' ? 'Restricted' : 'Open Join'}
                      </span>
                    </span>

                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                        status === 'ARCHIVED'
                          ? 'border-[var(--color-border-strong)] bg-[var(--color-surface-container)] text-[var(--color-text-muted)]'
                          : 'border-[var(--color-primary)]/35 bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]'
                      }`}
                    >
                      {status === 'ARCHIVED' && (
                        <Archive className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>{status}</span>
                    </span>
                  </div>

                  {isCreator && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--color-secondary)]/50 bg-[var(--color-secondary-container)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-on-secondary-container)]">
                      <Crown className="h-3 w-3" aria-hidden="true" />
                      <span>Creator</span>
                    </span>
                  )}
                </div>

                <StudyGroupCard
                  group={group}
                  isJoined={isMemberOfGroup(group)}
                  onJoin={handleJoinGroup}
                  onLeave={handleLeaveGroup}
                  onViewDetails={(groupId) =>
                    navigate(`/student/groups/${groupId}`)
                  }
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Create New Group Modal */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Create new study group"
        subtitle="Set up a structured peer circle with a clear topic, join policy, schedule, and capacity."
        maxWidth="lg"
        footer={
          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setIsCreateOpen(false)}
              className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-sm font-medium text-[var(--color-text-secondary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-low)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="create-study-group-form"
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 rounded-full bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-[var(--color-on-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>{isSubmitting ? 'Creating...' : 'Create group'}</span>
            </button>
          </div>
        }
      >
        <form
          id="create-study-group-form"
          onSubmit={handleCreateSubmit}
          className="space-y-4"
          noValidate
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label
                htmlFor="group-name"
                className="mb-1.5 block text-sm font-medium text-[var(--color-text-primary)]"
              >
                Group name <span className="text-[var(--color-error)]">*</span>
              </label>
              <input
                id="group-name"
                type="text"
                value={formState.name}
                onChange={(e) => updateFormField('name', e.target.value)}
                placeholder="e.g., Distributed Systems Architecture Pod"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none transition-colors duration-[120ms] ease-out focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
              {formErrors.name && (
                <p className="mt-1 text-xs text-[var(--color-error)]">
                  {formErrors.name}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="group-subject"
                className="mb-1.5 block text-sm font-medium text-[var(--color-text-primary)]"
              >
                Subject <span className="text-[var(--color-error)]">*</span>
              </label>
              {subjectOptions.length > 0 ? (
                <select
                  id="group-subject"
                  value={formState.subject}
                  onChange={(e) => updateFormField('subject', e.target.value)}
                  className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none transition-colors duration-[120ms] ease-out focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                >
                  <option value="">Select subject...</option>
                  {subjectOptions.map((subject) => (
                    <option key={subject} value={subject}>
                      {subject}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="group-subject"
                  type="text"
                  value={formState.subject}
                  onChange={(e) => updateFormField('subject', e.target.value)}
                  placeholder="e.g., Operating Systems"
                  className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none transition-colors duration-[120ms] ease-out focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                />
              )}
              {formErrors.subject && (
                <p className="mt-1 text-xs text-[var(--color-error)]">
                  {formErrors.subject}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="group-mode"
                className="mb-1.5 block text-sm font-medium text-[var(--color-text-primary)]"
              >
                Study mode <span className="text-[var(--color-error)]">*</span>
              </label>
              <select
                id="group-mode"
                value={formState.studyMode}
                onChange={(e) =>
                  updateFormField('studyMode', e.target.value as StudyMode)
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none transition-colors duration-[120ms] ease-out focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                {STUDY_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {mode}
                  </option>
                ))}
              </select>
            </div>

            {/* Join Policy */}
            <div className="sm:col-span-2">
              <span className="mb-1.5 block text-sm font-medium text-[var(--color-text-primary)]">
                Join policy <span className="text-[var(--color-error)]">*</span>
              </span>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => updateFormField('joinPolicy', 'OPEN')}
                  className={`flex items-start gap-2.5 rounded-[var(--radius-default)] border p-3 text-left transition-colors cursor-pointer ${
                    formState.joinPolicy === 'OPEN'
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary-container)]/45'
                      : 'border-[var(--color-border)] bg-[var(--color-surface-low)] hover:bg-[var(--color-surface-container)]'
                  }`}
                >
                  <Globe
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-info)]"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-xs font-bold text-[var(--color-text-primary)]">
                      OPEN — Instant Join
                    </p>
                    <p className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
                      Any eligible student can join directly while spots remain.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => updateFormField('joinPolicy', 'RESTRICTED')}
                  className={`flex items-start gap-2.5 rounded-[var(--radius-default)] border p-3 text-left transition-colors cursor-pointer ${
                    formState.joinPolicy === 'RESTRICTED'
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary-container)]/45'
                      : 'border-[var(--color-border)] bg-[var(--color-surface-low)] hover:bg-[var(--color-surface-container)]'
                  }`}
                >
                  <Lock
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-warning)]"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-xs font-bold text-[var(--color-text-primary)]">
                      RESTRICTED — Approval Required
                    </p>
                    <p className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
                      Peers submit a join request that you approve or decline.
                    </p>
                  </div>
                </button>
              </div>
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="group-description"
                className="mb-1.5 block text-sm font-medium text-[var(--color-text-primary)]"
              >
                Description <span className="text-[var(--color-error)]">*</span>
              </label>
              <textarea
                id="group-description"
                rows={3}
                value={formState.description}
                onChange={(e) => updateFormField('description', e.target.value)}
                placeholder="Describe what topics you will cover, goals, and session format..."
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none transition-colors duration-[120ms] ease-out focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
              {formErrors.description && (
                <p className="mt-1 text-xs text-[var(--color-error)]">
                  {formErrors.description}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="group-schedule"
                className="mb-1.5 block text-sm font-medium text-[var(--color-text-primary)]"
              >
                Weekly schedule{' '}
                <span className="text-[var(--color-error)]">*</span>
              </label>
              <input
                id="group-schedule"
                type="text"
                value={formState.schedule}
                onChange={(e) => updateFormField('schedule', e.target.value)}
                placeholder="e.g., Wed & Sat, 6:00 PM – 7:30 PM"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none transition-colors duration-[120ms] ease-out focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
              {formErrors.schedule && (
                <p className="mt-1 text-xs text-[var(--color-error)]">
                  {formErrors.schedule}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="group-next-session"
                className="mb-1.5 block text-sm font-medium text-[var(--color-text-primary)]"
              >
                Next session{' '}
                <span className="text-[var(--color-error)]">*</span>
              </label>
              <input
                id="group-next-session"
                type="text"
                value={formState.nextSession}
                onChange={(e) => updateFormField('nextSession', e.target.value)}
                placeholder="e.g., Wednesday, 6:00 PM"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none transition-colors duration-[120ms] ease-out focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
              {formErrors.nextSession && (
                <p className="mt-1 text-xs text-[var(--color-error)]">
                  {formErrors.nextSession}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="group-location"
                className="mb-1.5 block text-sm font-medium text-[var(--color-text-primary)]"
              >
                Location or meeting link{' '}
                <span className="text-[var(--color-error)]">*</span>
              </label>
              <input
                id="group-location"
                type="text"
                value={formState.locationOrLink}
                onChange={(e) =>
                  updateFormField('locationOrLink', e.target.value)
                }
                placeholder={
                  formState.studyMode === 'In-Person'
                    ? 'e.g., Central Library Pod 3'
                    : 'e.g., https://meet.edudrishti.edu/dsa-circle'
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none transition-colors duration-[120ms] ease-out focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
              {formErrors.locationOrLink && (
                <p className="mt-1 text-xs text-[var(--color-error)]">
                  {formErrors.locationOrLink}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="group-max-members"
                className="mb-1.5 block text-sm font-medium text-[var(--color-text-primary)]"
              >
                Max members{' '}
                <span className="text-[var(--color-error)]">*</span>
              </label>
              <input
                id="group-max-members"
                type="number"
                min={2}
                max={30}
                value={formState.maxMembers}
                onChange={(e) => updateFormField('maxMembers', e.target.value)}
                className="font-mono-meta w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none transition-colors duration-[120ms] ease-out focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
              {formErrors.maxMembers && (
                <p className="mt-1 text-xs text-[var(--color-error)]">
                  {formErrors.maxMembers}
                </p>
              )}
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="group-tags"
                className="mb-1.5 block text-sm font-medium text-[var(--color-text-primary)]"
              >
                Topic tags{' '}
                <span className="text-xs font-normal text-[var(--color-text-muted)]">
                  (comma-separated)
                </span>
              </label>
              <input
                id="group-tags"
                type="text"
                value={formState.tags}
                onChange={(e) => updateFormField('tags', e.target.value)}
                placeholder="e.g., AWS, System Design, Archathon, Placements"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none transition-colors duration-[120ms] ease-out focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>
          </div>
        </form>
      </Modal>

      {/* Request to Join Restricted Group Modal */}
      <Modal
        isOpen={Boolean(requestGroupTarget)}
        onClose={() => {
          if (!isSubmittingRequest) setRequestGroupTarget(null);
        }}
        title={
          requestGroupTarget
            ? `Request to join ${requestGroupTarget.name}`
            : 'Request to join group'
        }
        subtitle="This group uses a restricted join policy. Send an optional note to the group creator."
        maxWidth="sm"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={isSubmittingRequest}
              onClick={() => setRequestGroupTarget(null)}
              className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-xs font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-low)] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="groups-list-join-request-form"
              disabled={isSubmittingRequest}
              className="rounded-full bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
            >
              {isSubmittingRequest ? 'Sending...' : 'Submit request'}
            </button>
          </div>
        }
      >
        <form
          id="groups-list-join-request-form"
          onSubmit={handleSubmitJoinRequest}
          className="space-y-3"
        >
          <textarea
            rows={3}
            value={requestNote}
            onChange={(e) => setRequestNote(e.target.value)}
            placeholder="Share your study goals, subject background, or availability..."
            className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
          />
        </form>
      </Modal>
    </div>
  );
}

export default StudyGroupsPage;
