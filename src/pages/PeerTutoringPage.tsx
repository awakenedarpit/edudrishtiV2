import { useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  Award,
  BookOpen,
  Calendar,
  Check,
  Clock,
  GraduationCap,
  Inbox,
  MessageSquare,
  Plus,
  Send,
  Sparkles,
  Star,
  UserCheck,
  X,
} from 'lucide-react';
import {
  AvailabilityIndicator,
  EmptyState,
  Modal,
  SearchBar,
  StatusBadge,
  SubjectBadge,
  TutorCard,
} from '../components/ui';
import { useAppContext } from '../context/AppContext';
import { AVAILABILITY_SLOTS, SUBJECT_CATALOG } from '../data/mockData';
import type { AuthUser, Student, TutorProfile } from '../types';

function toStudentProfile(user: AuthUser): Student {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    avatarInitials: user.avatarInitials,
    branch: user.branch ?? 'CSE',
    semester: user.semester ?? 1,
    bio: user.bio ?? '',
    subjects: user.subjects ?? [],
    skills: user.skills ?? [],
    studyPreferences: user.studyPreferences ?? [],
    studyMode: user.studyMode ?? 'Online',
    availabilitySlots: user.availabilitySlots ?? [],
    isTutor: Boolean(user.isTutor),
    tutorProfile: user.tutorProfile,
    gpa: user.gpa,
    collegeId: user.collegeId,
    studentId: user.memberId,
    academicYear: user.academicYear,
    status: user.status,
  };
}

type TutoringTab = 'find' | 'offer' | 'requests';

interface RequestModalErrors {
  subject?: string;
  topic?: string;
  preferredTime?: string;
}

interface OfferFormErrors {
  subjects?: string;
  availability?: string;
  hourlyNote?: string;
}

export function PeerTutoringPage() {
  const {
    currentUser,
    students,
    subjects,
    tutors,
    tutoringRequests,
    requestTutoring,
    respondTutoringRequest,
    updateMyTutorProfile,
    startConversationWith,
    sendMessage,
    addToast,
  } = useAppContext();

  const currentUserStudent = useMemo(
    () => toStudentProfile(currentUser),
    [currentUser]
  );

  const subjectOptions = useMemo(() => {
    const set = new Set<string>(SUBJECT_CATALOG);
    subjects.forEach((s) => set.add(s.name));
    tutors.forEach((t) => t.subjects.forEach((subj) => set.add(subj)));
    return Array.from(set);
  }, [subjects, tutors]);

  const [activeTab, setActiveTab] = useState<TutoringTab>('find');

  // Tab 1: Find a Peer Tutor state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSubject, setSelectedSubject] = useState<string>('All');
  const [selectedSlot, setSelectedSlot] = useState<string>('All');
  const [onlyAvailable, setOnlyAvailable] = useState<boolean>(true);

  // Request Tutoring Modal state
  const [requestTarget, setRequestTarget] = useState<{
    tutor: TutorProfile;
    student: Student;
  } | null>(null);
  const [reqSubject, setReqSubject] = useState('');
  const [reqTopic, setReqTopic] = useState('');
  const [reqTime, setReqTime] = useState('');
  const [reqNote, setReqNote] = useState('');
  const [reqErrors, setReqErrors] = useState<RequestModalErrors>({});
  const [isSubmittingRequest, setIsSubmittingRequest] = useState(false);
  const [respondingReqId, setRespondingReqId] = useState<string | null>(null);

  // Tutor Profile Quick-View Modal state
  const [profilePreviewStudent, setProfilePreviewStudent] = useState<Student | null>(
    null
  );
  const [messageTarget, setMessageTarget] = useState<Student | null>(null);
  const [messageDraft, setMessageDraft] = useState('');

  const resolveStudent = (studentId: string): Student | undefined => {
    if (studentId === currentUser.id) return currentUserStudent;
    return students.find((s) => s.id === studentId);
  };

  // Resolve tutor + student pairs
  const tutorEntries = useMemo(() => {
    return tutors
      .map((tutor) => {
        const student =
          tutor.studentId === currentUser.id
            ? currentUserStudent
            : students.find((s) => s.id === tutor.studentId);
        return student ? { tutor, student } : null;
      })
      .filter((entry): entry is { tutor: TutorProfile; student: Student } =>
        Boolean(entry)
      );
  }, [currentUser.id, currentUserStudent, students, tutors]);

  const filteredTutors = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return tutorEntries.filter(({ tutor, student }) => {
      if (onlyAvailable && !tutor.isAvailable) return false;
      if (
        selectedSubject !== 'All' &&
        !tutor.subjects.includes(selectedSubject)
      ) {
        return false;
      }
      if (
        selectedSlot !== 'All' &&
        !tutor.availability.includes(selectedSlot)
      ) {
        return false;
      }
      if (query) {
        const matchesQuery =
          student.name.toLowerCase().includes(query) ||
          student.branch.toLowerCase().includes(query) ||
          tutor.subjects.some((s) => s.toLowerCase().includes(query)) ||
          tutor.expertise.some((e) => e.toLowerCase().includes(query)) ||
          tutor.hourlyNote.toLowerCase().includes(query);
        if (!matchesQuery) return false;
      }
      return true;
    });
  }, [onlyAvailable, searchQuery, selectedSlot, selectedSubject, tutorEntries]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    selectedSubject !== 'All' ||
    selectedSlot !== 'All' ||
    !onlyAvailable;

  const resetFindFilters = () => {
    setSearchQuery('');
    setSelectedSubject('All');
    setSelectedSlot('All');
    setOnlyAvailable(true);
  };

  // Incoming & Sent Requests
  const myTutorId = currentUser.tutorProfile?.id;
  const incomingRequests = useMemo(
    () =>
      myTutorId
        ? tutoringRequests.filter((req) => req.tutorId === myTutorId)
        : [],
    [myTutorId, tutoringRequests]
  );

  const pendingIncomingCount = useMemo(
    () => incomingRequests.filter((r) => r.status === 'Pending').length,
    [incomingRequests]
  );

  const sentRequests = useMemo(
    () => tutoringRequests.filter((req) => req.studentId === currentUser.id),
    [currentUser.id, tutoringRequests]
  );

  // Request Tutoring Modal Handlers
  const openRequestModal = (tutor: TutorProfile, student: Student) => {
    setRequestTarget({ tutor, student });
    setReqSubject(tutor.subjects[0] || SUBJECT_CATALOG[0]);
    setReqTopic('');
    setReqTime(tutor.availability[0] || AVAILABILITY_SLOTS[0]);
    setReqNote('');
    setReqErrors({});
  };

  const closeRequestModal = () => {
    setRequestTarget(null);
    setReqErrors({});
  };

  const handleRequestSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!requestTarget || isSubmittingRequest) return;

    const errors: RequestModalErrors = {};
    if (!reqSubject.trim()) {
      errors.subject = 'Please select a subject.';
    }
    if (reqTopic.trim().length < 5) {
      errors.topic = 'Please describe your topic or doubt (at least 5 characters).';
    }
    if (!reqTime.trim()) {
      errors.preferredTime = 'Please choose a preferred time slot.';
    }
    setReqErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setIsSubmittingRequest(true);
    try {
      await requestTutoring({
        tutorId: requestTarget.tutor.id,
        subject: reqSubject,
        topic: reqTopic.trim(),
        preferredTime: reqTime,
        note: reqNote.trim() || undefined,
      });
      closeRequestModal();
      setActiveTab('requests');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to send tutoring request.',
        'error'
      );
    } finally {
      setIsSubmittingRequest(false);
    }
  };

  const handleRespondRequest = async (
    id: string,
    status: 'Accepted' | 'Declined'
  ) => {
    if (respondingReqId) return;
    setRespondingReqId(id);
    try {
      await respondTutoringRequest(id, status);
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to update tutoring request.',
        'error'
      );
    } finally {
      setRespondingReqId(null);
    }
  };

  const handleMessagePeer = (studentId: string) => {
    const peer = resolveStudent(studentId);
    if (!peer) return;
    setMessageDraft('');
    setMessageTarget(peer);
  };

  const handleSendPeerMessage = (e: FormEvent) => {
    e.preventDefault();
    if (!messageTarget) return;
    const text = messageDraft.trim();
    if (!text) return;
    const convId = startConversationWith(messageTarget.id);
    sendMessage(convId, text);
    addToast(`Message sent to ${messageTarget.name}.`, 'success');
    setMessageTarget(null);
    setMessageDraft('');
  };

  const previewTutor = useMemo(() => {
    if (!profilePreviewStudent) return undefined;
    return (
      tutors.find((t) => t.studentId === profilePreviewStudent.id) ??
      profilePreviewStudent.tutorProfile
    );
  }, [profilePreviewStudent, tutors]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[var(--color-text-primary)]">
            Peer tutoring
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Get 1-on-1 doubt-clearing help from top campus peers or volunteer your own expertise.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('offer')}
            className="inline-flex items-center gap-2 rounded-full border border-[var(--color-secondary)]/50 bg-[var(--color-secondary-container)] px-4 py-2 text-sm font-semibold text-[var(--color-on-secondary-container)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-secondary)] cursor-pointer"
          >
            <GraduationCap className="h-4 w-4" />
            {currentUser.tutorProfile?.isAvailable
              ? 'Tutor status: Active'
              : 'Become a peer tutor'}
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)] p-1.5">
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => setActiveTab('find')}
            className={`flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold transition-colors duration-[120ms] ease-out ${
              activeTab === 'find'
                ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-low)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            <Sparkles className="h-4 w-4" />
            Find a peer tutor
            <span
              className={`font-mono-meta rounded-full px-2 py-0.5 text-xs font-semibold ${
                activeTab === 'find'
                  ? 'bg-[var(--color-on-primary)]/15 text-[var(--color-on-primary)]'
                  : 'bg-[var(--color-surface-container)] text-[var(--color-text-muted)]'
              }`}
            >
              {tutorEntries.filter((e) => e.tutor.isAvailable).length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('offer')}
            className={`flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold transition-colors duration-[120ms] ease-out ${
              activeTab === 'offer'
                ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-low)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            <UserCheck className="h-4 w-4" />
            Offer tutoring &amp; availability
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('requests')}
            className={`flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold transition-colors duration-[120ms] ease-out ${
              activeTab === 'requests'
                ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-low)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            <Inbox className="h-4 w-4" />
            Incoming &amp; sent requests
            {pendingIncomingCount > 0 && (
              <span
                className={`font-mono-meta rounded-full px-2 py-0.5 text-xs font-bold ${
                  activeTab === 'requests'
                    ? 'bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]'
                    : 'bg-[var(--color-warning-soft)] text-[var(--color-warning)]'
                }`}
              >
                {pendingIncomingCount} pending
              </span>
            )}
          </button>
        </div>
      </div>

      {/* TAB 1: FIND A PEER TUTOR */}
      {activeTab === 'find' && (
        <div className="space-y-5">
          {/* Filters Bar */}
          <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)] p-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
              <div className="md:col-span-6">
                <SearchBar
                  value={searchQuery}
                  onChange={setSearchQuery}
                  placeholder="Search by tutor name, expertise topic, or subject..."
                />
              </div>

              <div className="md:col-span-3">
                <select
                  aria-label="Filter by availability slot"
                  value={selectedSlot}
                  onChange={(e) => setSelectedSlot(e.target.value)}
                  className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] transition-colors duration-[120ms] ease-out focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                >
                  <option value="All">Any availability slot</option>
                  {AVAILABILITY_SLOTS.map((slot) => (
                    <option key={slot} value={slot}>
                      {slot}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between gap-2 md:col-span-3">
                <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-[var(--color-text-secondary)]">
                  <input
                    type="checkbox"
                    checked={onlyAvailable}
                    onChange={(e) => setOnlyAvailable(e.target.checked)}
                    className="h-4 w-4 rounded border-[var(--color-border-strong)] accent-[var(--color-primary)] focus:ring-[var(--color-primary-ring)]"
                  />
                  Available only
                </label>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFindFilters}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text-secondary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-low)]"
                  >
                    <X className="h-3.5 w-3.5" />
                    Reset
                  </button>
                )}
              </div>
            </div>

            {/* Subject Filter Chips */}
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-3.5">
              <span className="mr-1 text-xs font-semibold text-[var(--color-text-muted)]">
                Subjects:
              </span>
              <SubjectBadge
                label="All subjects"
                size="sm"
                active={selectedSubject === 'All'}
                onClick={() => setSelectedSubject('All')}
              />
              {subjectOptions.map((subject) => (
                <SubjectBadge
                  key={subject}
                  label={subject}
                  size="sm"
                  active={selectedSubject === subject}
                  onClick={() =>
                    setSelectedSubject((prev) =>
                      prev === subject ? 'All' : subject
                    )
                  }
                />
              ))}
            </div>
          </div>

          {/* Tutors Grid */}
          {filteredTutors.length === 0 ? (
            <EmptyState
              icon={<GraduationCap className="h-6 w-6" />}
              title="No peer tutors match your filters"
              description="Try adjusting your subject chip, availability slot, or search keywords to explore more tutors."
              actionLabel="Reset tutor filters"
              onAction={resetFindFilters}
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {filteredTutors.map(({ tutor, student }) => (
                <TutorCard
                  key={tutor.id}
                  tutor={tutor}
                  student={student}
                  isSelf={tutor.studentId === currentUser.id}
                  onRequestTutoring={openRequestModal}
                  onViewProfile={(s) => setProfilePreviewStudent(s)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: OFFER TUTORING & AVAILABILITY */}
      {activeTab === 'offer' && (
        <OfferTutoringSection
          key={currentUser.id}
          currentUser={currentUserStudent}
          subjectOptions={subjectOptions}
          onSave={updateMyTutorProfile}
          onSaveError={(msg) => addToast(msg, 'error')}
          onDuplicateTag={() =>
            addToast('That expertise tag is already listed.', 'info')
          }
        />
      )}

      {/* TAB 3: INCOMING & SENT TUTORING REQUESTS */}
      {activeTab === 'requests' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Incoming Requests */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-bold tracking-tight text-[var(--color-text-primary)]">
                  Incoming tutoring requests
                </h2>
                <p className="text-xs text-[var(--color-text-muted)]">
                  Students asking for your help in your tutoring subjects.
                </p>
              </div>
              <span className="font-mono-meta rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-2.5 py-1 text-xs font-semibold text-[var(--color-text-secondary)]">
                {incomingRequests.length} total
              </span>
            </div>

            {incomingRequests.length === 0 ? (
              <EmptyState
                icon={<Inbox className="h-6 w-6" />}
                title="No incoming requests yet"
                description="Make sure your tutoring availability is enabled so peers can request sessions with you."
                actionLabel="Manage tutor availability"
                onAction={() => setActiveTab('offer')}
              />
            ) : (
              <div className="space-y-3">
                {incomingRequests.map((req) => {
                  const requester = resolveStudent(req.studentId);
                  return (
                    <article
                      key={req.id}
                      className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)] p-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--color-secondary-container)] text-sm font-bold text-[var(--color-on-secondary-container)]">
                            {requester?.avatarInitials ??
                              req.studentName.slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">
                              {req.studentName}
                            </h3>
                            <p className="text-xs text-[var(--color-text-muted)]">
                              {requester ? (
                                <>
                                  {requester.branch} ·{' '}
                                  <span className="font-mono-meta">
                                    Sem {requester.semester}
                                  </span>
                                </>
                              ) : (
                                'EduDrishti peer'
                              )}{' '}
                              · <span className="font-mono-meta">{req.createdAt}</span>
                            </p>
                          </div>
                        </div>
                        <StatusBadge status={req.status} />
                      </div>

                      <div className="mt-3 space-y-2">
                        <SubjectBadge label={req.subject} size="sm" />
                        <p className="text-sm font-semibold text-[var(--color-text-primary)]">
                          {req.topic}
                        </p>
                        {req.note && (
                          <p className="rounded-[var(--radius-default)] bg-[var(--color-surface-low)] p-2.5 text-xs text-[var(--color-text-secondary)]">
                            {req.note}
                          </p>
                        )}
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
                        <span className="font-mono-meta inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-text-secondary)]">
                          <Clock className="h-3.5 w-3.5 text-[var(--color-info)]" />
                          {req.preferredTime}
                        </span>

                        {req.status === 'Pending' ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={respondingReqId === req.id}
                              onClick={() =>
                                void handleRespondRequest(req.id, 'Declined')
                              }
                              className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-secondary)] transition-colors duration-[120ms] ease-out hover:border-[var(--color-error)] hover:bg-[var(--color-error-container)] hover:text-[var(--color-on-error-container)] disabled:opacity-50 cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                              Decline
                            </button>
                            <button
                              type="button"
                              disabled={respondingReqId === req.id}
                              onClick={() =>
                                void handleRespondRequest(req.id, 'Accepted')
                              }
                              className="inline-flex items-center gap-1 rounded-full border border-[var(--color-accent)]/40 bg-[var(--color-accent-soft)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-on-tertiary-container)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-accent)] hover:text-[var(--color-on-tertiary)] disabled:opacity-50 cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" />
                              {respondingReqId === req.id ? 'Saving...' : 'Accept'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleMessagePeer(req.studentId)}
                            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-info)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-low)] cursor-pointer"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            Message student
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Sent Requests */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-bold tracking-tight text-[var(--color-text-primary)]">
                  Sent tutoring requests
                </h2>
                <p className="text-xs text-[var(--color-text-muted)]">
                  Track status updates for sessions you requested from peer tutors.
                </p>
              </div>
              <span className="font-mono-meta rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-2.5 py-1 text-xs font-semibold text-[var(--color-text-secondary)]">
                {sentRequests.length} total
              </span>
            </div>

            {sentRequests.length === 0 ? (
              <EmptyState
                icon={<Send className="h-6 w-6" />}
                title="No tutoring requests sent"
                description="Browse available peer tutors to book a focused 1-on-1 doubt-clearing session."
                actionLabel="Find a peer tutor"
                onAction={() => setActiveTab('find')}
              />
            ) : (
              <div className="space-y-3">
                {sentRequests.map((req) => {
                  const tutor = tutors.find((t) => t.id === req.tutorId);
                  const tutorStudent = tutor
                    ? resolveStudent(tutor.studentId)
                    : undefined;

                  return (
                    <article
                      key={req.id}
                      className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)] p-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--color-tertiary-container)] text-sm font-bold text-[var(--color-on-tertiary-container)]">
                            {tutorStudent?.avatarInitials ?? 'PT'}
                          </div>
                          <div>
                            <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">
                              Tutor: {tutorStudent?.name ?? 'Peer tutor'}
                            </h3>
                            <p className="text-xs text-[var(--color-text-muted)]">
                              {tutorStudent ? (
                                <>
                                  {tutorStudent.branch} ·{' '}
                                  <span className="font-mono-meta">
                                    Sem {tutorStudent.semester}
                                  </span>
                                </>
                              ) : (
                                'Campus mentor'
                              )}{' '}
                              · <span className="font-mono-meta">{req.createdAt}</span>
                            </p>
                          </div>
                        </div>
                        <StatusBadge status={req.status} />
                      </div>

                      <div className="mt-3 space-y-2">
                        <SubjectBadge label={req.subject} size="sm" />
                        <p className="text-sm font-semibold text-[var(--color-text-primary)]">
                          {req.topic}
                        </p>
                        {req.note && (
                          <p className="rounded-[var(--radius-default)] bg-[var(--color-surface-low)] p-2.5 text-xs text-[var(--color-text-secondary)]">
                            {req.note}
                          </p>
                        )}
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
                        <span className="font-mono-meta inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-text-secondary)]">
                          <Calendar className="h-3.5 w-3.5 text-[var(--color-info)]" />
                          {req.preferredTime}
                        </span>

                        {tutorStudent && (
                          <button
                            type="button"
                            onClick={() => handleMessagePeer(tutorStudent.id)}
                            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-info)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-low)] cursor-pointer"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            Message tutor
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

      {/* Request Tutoring Modal */}
      <Modal
        isOpen={Boolean(requestTarget)}
        onClose={closeRequestModal}
        title={
          requestTarget
            ? `Request tutoring from ${requestTarget.student.name}`
            : 'Request tutoring'
        }
        subtitle={
          requestTarget
            ? `${requestTarget.student.branch} · Sem ${requestTarget.student.semester} · ${requestTarget.tutor.hourlyNote}`
            : undefined
        }
        maxWidth="md"
        footer={
          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={closeRequestModal}
              className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-sm font-medium text-[var(--color-text-secondary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-low)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="request-tutoring-form"
              disabled={isSubmittingRequest}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-[var(--color-on-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
            >
              <Send className="h-4 w-4" />
              {isSubmittingRequest ? 'Sending...' : 'Send request'}
            </button>
          </div>
        }
      >
        {requestTarget && (
          <form
            id="request-tutoring-form"
            onSubmit={handleRequestSubmit}
            className="space-y-4"
          >
            {/* Subject */}
            <div>
              <label
                htmlFor="tutor-req-subject"
                className="block text-sm font-medium text-[var(--color-text-primary)]"
              >
                Subject <span className="text-[var(--color-error)]">*</span>
              </label>
              <select
                id="tutor-req-subject"
                value={reqSubject}
                onChange={(e) => {
                  setReqSubject(e.target.value);
                  setReqErrors((prev) => ({ ...prev, subject: undefined }));
                }}
                className={`mt-1.5 w-full rounded-[var(--radius-input)] border bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] transition-colors duration-[120ms] ease-out focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] ${
                  reqErrors.subject
                    ? 'border-[var(--color-error)]'
                    : 'border-[var(--color-border)] focus:border-[var(--color-primary)]'
                }`}
              >
                {(requestTarget.tutor.subjects.length > 0
                  ? requestTarget.tutor.subjects
                  : SUBJECT_CATALOG
                ).map((subj) => (
                  <option key={subj} value={subj}>
                    {subj}
                  </option>
                ))}
              </select>
              {reqErrors.subject && (
                <p className="mt-1 text-xs text-[var(--color-error)]">
                  {reqErrors.subject}
                </p>
              )}
            </div>

            {/* Topic / Doubt Description */}
            <div>
              <label
                htmlFor="tutor-req-topic"
                className="block text-sm font-medium text-[var(--color-text-primary)]"
              >
                Topic / doubt description{' '}
                <span className="text-[var(--color-error)]">*</span>
              </label>
              <input
                id="tutor-req-topic"
                type="text"
                value={reqTopic}
                onChange={(e) => {
                  setReqTopic(e.target.value);
                  setReqErrors((prev) => ({ ...prev, topic: undefined }));
                }}
                placeholder="e.g., BCNF decomposition & functional dependencies"
                className={`mt-1.5 w-full rounded-[var(--radius-input)] border bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] transition-colors duration-[120ms] ease-out focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] ${
                  reqErrors.topic
                    ? 'border-[var(--color-error)]'
                    : 'border-[var(--color-border)] focus:border-[var(--color-primary)]'
                }`}
              />
              {reqErrors.topic && (
                <p className="mt-1 text-xs text-[var(--color-error)]">
                  {reqErrors.topic}
                </p>
              )}
            </div>

            {/* Preferred Time Slot */}
            <div>
              <label
                htmlFor="tutor-req-time"
                className="block text-sm font-medium text-[var(--color-text-primary)]"
              >
                Preferred time slot{' '}
                <span className="text-[var(--color-error)]">*</span>
              </label>
              <select
                id="tutor-req-time"
                value={reqTime}
                onChange={(e) => {
                  setReqTime(e.target.value);
                  setReqErrors((prev) => ({ ...prev, preferredTime: undefined }));
                }}
                className={`mt-1.5 w-full rounded-[var(--radius-input)] border bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] transition-colors duration-[120ms] ease-out focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] ${
                  reqErrors.preferredTime
                    ? 'border-[var(--color-error)]'
                    : 'border-[var(--color-border)] focus:border-[var(--color-primary)]'
                }`}
              >
                {(requestTarget.tutor.availability.length > 0
                  ? requestTarget.tutor.availability
                  : AVAILABILITY_SLOTS
                ).map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
              {reqErrors.preferredTime && (
                <p className="mt-1 text-xs text-[var(--color-error)]">
                  {reqErrors.preferredTime}
                </p>
              )}
            </div>

            {/* Optional Note */}
            <div>
              <label
                htmlFor="tutor-req-note"
                className="block text-sm font-medium text-[var(--color-text-primary)]"
              >
                Optional note
              </label>
              <textarea
                id="tutor-req-note"
                rows={3}
                value={reqNote}
                onChange={(e) => setReqNote(e.target.value)}
                placeholder="Share context, assignment link, or what you've already tried..."
                className="mt-1.5 w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] transition-colors duration-[120ms] ease-out focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>
          </form>
        )}
      </Modal>

      {/* Tutor Profile Quick-View Modal */}
      <Modal
        isOpen={Boolean(profilePreviewStudent)}
        onClose={() => setProfilePreviewStudent(null)}
        title={profilePreviewStudent?.name ?? 'Tutor profile'}
        subtitle={
          profilePreviewStudent
            ? `${profilePreviewStudent.branch} · Semester ${profilePreviewStudent.semester}${
                profilePreviewStudent.gpa ? ` · GPA ${profilePreviewStudent.gpa}` : ''
              }`
            : undefined
        }
        maxWidth="lg"
        footer={
          profilePreviewStudent && (
            <div className="flex flex-wrap items-center justify-end gap-2.5">
              {profilePreviewStudent.id !== currentUser.id && (
                <button
                  type="button"
                  onClick={() => {
                    const id = profilePreviewStudent.id;
                    setProfilePreviewStudent(null);
                    handleMessagePeer(id);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-sm font-semibold text-[var(--color-text-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-low)]"
                >
                  <MessageSquare className="h-4 w-4" />
                  Message
                </button>
              )}
              {previewTutor && profilePreviewStudent.id !== currentUser.id && (
                <button
                  type="button"
                  onClick={() => {
                    const student = profilePreviewStudent;
                    const tutor = previewTutor;
                    setProfilePreviewStudent(null);
                    openRequestModal(tutor, student);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-[var(--color-on-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)]"
                >
                  <BookOpen className="h-4 w-4" />
                  Request tutoring
                </button>
              )}
            </div>
          )
        }
      >
        {profilePreviewStudent && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-secondary-container)] text-base font-bold text-[var(--color-on-secondary-container)]">
                  {profilePreviewStudent.avatarInitials}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-display text-base font-semibold text-[var(--color-text-primary)]">
                      {profilePreviewStudent.name}
                    </span>
                    <StatusBadge status={profilePreviewStudent.studyMode} />
                  </div>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    {profilePreviewStudent.email}
                  </p>
                </div>
              </div>

              {previewTutor && (
                <StatusBadge
                  status={previewTutor.isAvailable ? 'Available' : 'Unavailable'}
                />
              )}
            </div>

            <p className="text-sm leading-relaxed text-[var(--color-text-secondary)]">
              {profilePreviewStudent.bio}
            </p>

            {previewTutor && (
              <div className="grid grid-cols-2 gap-3 rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-3.5 sm:grid-cols-3">
                <div>
                  <p className="text-xs text-[var(--color-text-muted)]">Rating</p>
                  <p className="font-mono-meta mt-0.5 flex items-center gap-1 text-sm font-bold text-[var(--color-text-primary)]">
                    <Star className="h-4 w-4 text-[var(--color-warning)]" />
                    {previewTutor.rating.toFixed(1)} / 5.0
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Sessions completed
                  </p>
                  <p className="font-mono-meta mt-0.5 text-sm font-bold text-[var(--color-text-primary)]">
                    {previewTutor.sessionsCompleted}
                  </p>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Session style
                  </p>
                  <p className="mt-0.5 text-xs font-medium text-[var(--color-text-primary)]">
                    {previewTutor.hourlyNote}
                  </p>
                </div>
              </div>
            )}

            <div>
              <h4 className="text-xs font-semibold text-[var(--color-text-muted)]">
                Tutoring subjects
              </h4>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {(previewTutor?.subjects ?? profilePreviewStudent.subjects).map(
                  (subj) => (
                    <SubjectBadge key={subj} label={subj} size="sm" />
                  )
                )}
              </div>
            </div>

            {previewTutor && previewTutor.expertise.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold text-[var(--color-text-muted)]">
                  Key expertise topics
                </h4>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {previewTutor.expertise.map((item) => (
                    <span
                      key={item}
                      className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-2.5 py-1 text-xs font-medium text-[var(--color-text-secondary)]"
                    >
                      {item}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div>
              <h4 className="text-xs font-semibold text-[var(--color-text-muted)]">
                Availability
              </h4>
              <div className="mt-2">
                <AvailabilityIndicator
                  slots={
                    previewTutor?.availability ??
                    profilePreviewStudent.availabilitySlots
                  }
                  maxVisible={4}
                />
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Quick Peer Message Modal */}
      <Modal
        isOpen={Boolean(messageTarget)}
        onClose={() => setMessageTarget(null)}
        title={messageTarget ? `Message ${messageTarget.name}` : 'Message peer'}
        subtitle={
          messageTarget
            ? `${messageTarget.branch} · Semester ${messageTarget.semester} · ${messageTarget.email}`
            : undefined
        }
        maxWidth="sm"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setMessageTarget(null)}
              className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-xs font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-low)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="tutoring-peer-message-form"
              disabled={!messageDraft.trim()}
              className="rounded-full bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:opacity-50 cursor-pointer"
            >
              Send message
            </button>
          </div>
        }
      >
        <form
          id="tutoring-peer-message-form"
          onSubmit={handleSendPeerMessage}
          className="space-y-3"
        >
          <p className="text-xs text-[var(--color-text-muted)]">
            Send a direct message regarding your tutoring session or syllabus topics.
          </p>
          <textarea
            rows={3}
            value={messageDraft}
            onChange={(e) => setMessageDraft(e.target.value)}
            placeholder="Hi! Sharing the topics I'd like to review during our session..."
            className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
          />
        </form>
      </Modal>
    </div>
  );
}

interface OfferTutoringSectionProps {
  currentUser: Student;
  subjectOptions: string[];
  onSave: (updates: Partial<TutorProfile>) => Promise<void>;
  onSaveError: (message: string) => void;
  onDuplicateTag: () => void;
}

function OfferTutoringSection({
  currentUser,
  subjectOptions,
  onSave,
  onSaveError,
  onDuplicateTag,
}: OfferTutoringSectionProps) {
  const [offerIsAvailable, setOfferIsAvailable] = useState<boolean>(
    currentUser.tutorProfile?.isAvailable ?? currentUser.isTutor
  );
  const [offerSubjects, setOfferSubjects] = useState<string[]>(
    currentUser.tutorProfile?.subjects ?? currentUser.subjects.slice(0, 2)
  );
  const [offerExpertise, setOfferExpertise] = useState<string[]>(
    currentUser.tutorProfile?.expertise ?? []
  );
  const [expertiseInput, setExpertiseInput] = useState('');
  const [offerAvailability, setOfferAvailability] = useState<string[]>(
    currentUser.tutorProfile?.availability ??
      currentUser.availabilitySlots.slice(0, 2)
  );
  const [offerHourlyNote, setOfferHourlyNote] = useState<string>(
    currentUser.tutorProfile?.hourlyNote ??
      'Free peer support — 45 min focused doubt-clearing sessions'
  );
  const [offerErrors, setOfferErrors] = useState<OfferFormErrors>({});
  const [isSaving, setIsSaving] = useState(false);

  const toggleOfferSubject = (subject: string) => {
    setOfferSubjects((prev) =>
      prev.includes(subject)
        ? prev.filter((s) => s !== subject)
        : [...prev, subject]
    );
    setOfferErrors((prev) => ({ ...prev, subjects: undefined }));
  };

  const toggleOfferSlot = (slot: string) => {
    setOfferAvailability((prev) =>
      prev.includes(slot) ? prev.filter((s) => s !== slot) : [...prev, slot]
    );
    setOfferErrors((prev) => ({ ...prev, availability: undefined }));
  };

  const handleAddExpertise = () => {
    const trimmed = expertiseInput.trim();
    if (!trimmed) return;
    if (offerExpertise.some((tag) => tag.toLowerCase() === trimmed.toLowerCase())) {
      onDuplicateTag();
      setExpertiseInput('');
      return;
    }
    setOfferExpertise((prev) => [...prev, trimmed]);
    setExpertiseInput('');
  };

  const handleExpertiseKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddExpertise();
    }
  };

  const handleRemoveExpertise = (tag: string) => {
    setOfferExpertise((prev) => prev.filter((t) => t !== tag));
  };

  const handleOfferSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    const errors: OfferFormErrors = {};

    if (offerIsAvailable && offerSubjects.length === 0) {
      errors.subjects = 'Select at least one subject you can tutor.';
    }
    if (offerIsAvailable && offerAvailability.length === 0) {
      errors.availability = 'Select at least one weekly availability slot.';
    }
    if (offerHourlyNote.trim().length < 6) {
      errors.hourlyNote =
        'Please include a short session note (at least 6 characters).';
    }

    setOfferErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setIsSaving(true);
    try {
      await onSave({
        isAvailable: offerIsAvailable,
        subjects: offerSubjects,
        expertise: offerExpertise,
        availability: offerAvailability,
        hourlyNote: offerHourlyNote.trim(),
      });
    } catch (err) {
      onSaveError(
        err instanceof Error ? err.message : 'Unable to save tutor availability.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <form
        onSubmit={handleOfferSubmit}
        className="space-y-6 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)] p-6 lg:col-span-2"
      >
        {/* Availability Toggle Header */}
        <div className="flex flex-col gap-3 rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-lg font-bold tracking-tight text-[var(--color-text-primary)]">
              Available to tutor
            </h2>
            <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">
              Toggle this on so peers can discover your profile and send tutoring requests.
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={offerIsAvailable}
            onClick={() => setOfferIsAvailable((prev) => !prev)}
            className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors duration-[120ms] ease-out focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] ${
              offerIsAvailable
                ? 'bg-[var(--color-primary)]'
                : 'bg-[var(--color-border-strong)]'
            }`}
          >
            <span className="sr-only">Available to tutor</span>
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-[var(--color-surface-lowest)] transition-transform duration-[120ms] ease-out ${
                offerIsAvailable ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        {/* Subjects Offered */}
        <div>
          <div className="flex items-center justify-between">
            <label className="text-sm font-semibold text-[var(--color-text-primary)]">
              Subjects offered
            </label>
            <span className="font-mono-meta text-xs text-[var(--color-text-muted)]">
              {offerSubjects.length} selected
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">
            Choose the courses you feel confident mentoring peers on.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {subjectOptions.map((subject) => (
              <SubjectBadge
                key={subject}
                label={subject}
                size="md"
                active={offerSubjects.includes(subject)}
                onClick={() => toggleOfferSubject(subject)}
              />
            ))}
          </div>
          {offerErrors.subjects && (
            <p className="mt-2 text-xs text-[var(--color-error)]">
              {offerErrors.subjects}
            </p>
          )}
        </div>

        {/* Expertise Tags */}
        <div>
          <label
            htmlFor="expertise-input"
            className="block text-sm font-semibold text-[var(--color-text-primary)]"
          >
            Specific expertise tags
          </label>
          <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">
            Highlight focused topics (e.g., SQL Query Tuning, Graphs &amp; DP, AWS IAM).
          </p>

          <div className="mt-2.5 flex gap-2">
            <input
              id="expertise-input"
              type="text"
              value={expertiseInput}
              onChange={(e) => setExpertiseInput(e.target.value)}
              onKeyDown={handleExpertiseKeyDown}
              placeholder="Type a topic tag and press Add..."
              className="flex-1 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] transition-colors duration-[120ms] ease-out focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            />
            <button
              type="button"
              onClick={handleAddExpertise}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-4 py-2 text-sm font-semibold text-[var(--color-text-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-container)]"
            >
              <Plus className="h-4 w-4" />
              Add
            </button>
          </div>

          {offerExpertise.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {offerExpertise.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-3 py-1 text-xs font-medium text-[var(--color-text-primary)]"
                >
                  {tag}
                  <button
                    type="button"
                    onClick={() => handleRemoveExpertise(tag)}
                    aria-label={`Remove ${tag}`}
                    className="rounded-full p-0.5 text-[var(--color-text-muted)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-error-container)] hover:text-[var(--color-on-error-container)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Availability Slots */}
        <div>
          <div className="flex items-center justify-between">
            <label className="text-sm font-semibold text-[var(--color-text-primary)]">
              Weekly availability slots
            </label>
            <span className="font-mono-meta text-xs text-[var(--color-text-muted)]">
              {offerAvailability.length} selected
            </span>
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {AVAILABILITY_SLOTS.map((slot) => {
              const selected = offerAvailability.includes(slot);
              return (
                <button
                  key={slot}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => toggleOfferSlot(slot)}
                  className={`font-mono-meta flex items-center justify-between rounded-full border px-3 py-2 text-xs font-medium transition-colors duration-[120ms] ease-out ${
                    selected
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                      : 'border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-low)]'
                  }`}
                >
                  <span>{slot}</span>
                  {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                </button>
              );
            })}
          </div>
          {offerErrors.availability && (
            <p className="mt-2 text-xs text-[var(--color-error)]">
              {offerErrors.availability}
            </p>
          )}
        </div>

        {/* Session / Hourly Note */}
        <div>
          <label
            htmlFor="offer-hourly-note"
            className="block text-sm font-semibold text-[var(--color-text-primary)]"
          >
            Session / mentoring note
          </label>
          <textarea
            id="offer-hourly-note"
            rows={3}
            value={offerHourlyNote}
            onChange={(e) => {
              setOfferHourlyNote(e.target.value);
              setOfferErrors((prev) => ({ ...prev, hourlyNote: undefined }));
            }}
            placeholder="e.g., Free peer support — 45 min focused doubt-clearing sessions"
            className={`mt-1.5 w-full rounded-[var(--radius-input)] border bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] transition-colors duration-[120ms] ease-out focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] ${
              offerErrors.hourlyNote
                ? 'border-[var(--color-error)]'
                : 'border-[var(--color-border)] focus:border-[var(--color-primary)]'
            }`}
          />
          {offerErrors.hourlyNote && (
            <p className="mt-1 text-xs text-[var(--color-error)]">
              {offerErrors.hourlyNote}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-[var(--color-border)] pt-4">
          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex items-center gap-2 rounded-full bg-[var(--color-primary)] px-5 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
          >
            <Check className="h-4 w-4" />
            {isSaving ? 'Saving...' : 'Save tutor availability'}
          </button>
        </div>
      </form>

      {/* Live Tutor Card Summary Sidebar */}
      <aside className="space-y-4">
        <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--color-text-muted)]">
              Your tutor card preview
            </span>
            <StatusBadge
              status={offerIsAvailable ? 'Available' : 'Unavailable'}
            />
          </div>

          <div className="mt-4 flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-secondary-container)] text-base font-bold text-[var(--color-on-secondary-container)]">
              {currentUser.avatarInitials}
            </div>
            <div>
              <h3 className="font-display text-base font-semibold text-[var(--color-text-primary)]">
                {currentUser.name}
              </h3>
              <p className="text-xs text-[var(--color-text-muted)]">
                {currentUser.branch} ·{' '}
                <span className="font-mono-meta">
                  Sem {currentUser.semester}
                </span>
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 rounded-[var(--radius-default)] bg-[var(--color-surface-low)] p-3">
            <div className="flex items-center gap-2">
              <Star className="h-4 w-4 text-[var(--color-warning)]" />
              <div>
                <p className="font-mono-meta text-xs font-bold text-[var(--color-text-primary)]">
                  {currentUser.tutorProfile?.rating.toFixed(1) ?? '4.8'}
                </p>
                <p className="text-[11px] text-[var(--color-text-muted)]">
                  Peer rating
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Award className="h-4 w-4 text-[var(--color-success)]" />
              <div>
                <p className="font-mono-meta text-xs font-bold text-[var(--color-text-primary)]">
                  {currentUser.tutorProfile?.sessionsCompleted ?? 0}
                </p>
                <p className="text-[11px] text-[var(--color-text-muted)]">
                  Sessions
                </p>
              </div>
            </div>
          </div>

          <div className="mt-4 space-y-3">
            <div>
              <p className="text-xs font-semibold text-[var(--color-text-muted)]">
                Subjects
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {offerSubjects.length > 0 ? (
                  offerSubjects.map((s) => (
                    <SubjectBadge key={s} label={s} size="sm" />
                  ))
                ) : (
                  <span className="text-xs text-[var(--color-text-muted)]">
                    No subjects selected yet
                  </span>
                )}
              </div>
            </div>

            {offerExpertise.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-[var(--color-text-muted)]">
                  Expertise
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {offerExpertise.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-2.5 py-0.5 text-xs text-[var(--color-text-secondary)]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div>
              <p className="text-xs font-semibold text-[var(--color-text-muted)]">
                Availability
              </p>
              <div className="mt-1.5">
                {offerAvailability.length > 0 ? (
                  <AvailabilityIndicator
                    slots={offerAvailability}
                    maxVisible={3}
                  />
                ) : (
                  <span className="text-xs text-[var(--color-text-muted)]">
                    No slots selected yet
                  </span>
                )}
              </div>
            </div>

            {offerHourlyNote.trim() && (
              <p className="rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-bg-canvas)] p-2.5 text-xs italic text-[var(--color-text-secondary)]">
                “{offerHourlyNote.trim()}”
              </p>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}

export default PeerTutoringPage;
