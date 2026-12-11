import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CalendarCheck2,
  CalendarClock,
  CalendarPlus,
  CalendarX2,
  Check,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Handshake,
  History,
  Loader2,
  Lock,
  MapPin,
  MessageSquareHeart,
  Paperclip,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Star,
  Trash2,
  Upload,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { useAppContext } from '../../context/AppContext';
import { ApiClientError, apiClient, validateUploadFile } from '../../services/apiClient';
import type {
  CollaborationFeedback,
  CollaborationSession,
  CollaborationSessionStatus,
  CollaborationStatus,
  CreateCollaborationSessionPayload,
  DocumentRecord,
  PeerCollaboration,
  PeerCollaborationDetail,
  RespondCollaborationSessionPayload,
  SubmitCollaborationFeedbackPayload,
  UploadProgressState,
} from '../../types';
import {
  ConfirmDialog,
  EmptyState,
  LoadingState,
  Modal,
  StatusBadge,
  SubjectBadge,
} from '../ui';
import { FeedbackForm } from './FeedbackModal';
import { SessionSchedulerModal } from './SessionSchedulerModal';
import {
  formatSessionRange,
  formatShortDate,
  formatShortDateTime,
  getBrowserTimezone,
  getTimezoneOptions,
} from './timezoneUtils';

type SessionBucketTab = 'upcoming' | 'past' | 'archived';

const COLLAB_STATUS_STYLES: Record<CollaborationStatus, string> = {
  Active:
    'border-[var(--color-accent)]/50 bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]',
  Paused:
    'border-[var(--color-warning)]/35 bg-[var(--color-warning-soft)] text-[var(--color-text-primary)]',
  Completed:
    'border-[var(--color-primary)]/50 bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]',
  Cancelled:
    'border-[var(--color-border)] bg-[var(--color-surface-container)] text-[var(--color-text-muted)]',
};

const SESSION_STATUS_STYLES: Record<string, string> = {
  Proposed:
    'border-[var(--color-warning)]/35 bg-[var(--color-warning-soft)] text-[var(--color-text-primary)]',
  Confirmed:
    'border-[var(--color-accent)]/50 bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]',
  Rescheduled:
    'border-[var(--color-secondary)]/60 bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]',
  'Reschedule Requested':
    'border-[var(--color-secondary)]/60 bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]',
  Declined:
    'border-[var(--color-error)]/30 bg-[var(--color-error-container)] text-[var(--color-on-error-container)]',
  Cancelled:
    'border-[var(--color-border)] bg-[var(--color-surface-container)] text-[var(--color-text-muted)]',
  Completed:
    'border-[var(--color-primary)]/50 bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]',
};

function isPendingSessionStatus(status: CollaborationSessionStatus): boolean {
  const raw = status as string;
  return (
    status === 'Proposed' ||
    status === 'Rescheduled' ||
    raw === 'Reschedule Requested'
  );
}

function getSessionStatusLabel(status: CollaborationSessionStatus): string {
  if (status === 'Rescheduled') return 'Reschedule Requested';
  return status;
}

function isSafeHttpUrl(value?: string): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function formatCollabDocError(err: unknown, fallback: string): string {
  if (err instanceof ApiClientError && err.code === 'S3_NOT_CONFIGURED') {
    return 'AWS S3 storage is not configured on the backend (S3_NOT_CONFIGURED). Configure AWS_S3_BUCKET and AWS credentials to enable collaboration document sharing.';
  }
  return err instanceof Error ? err.message : fallback;
}

export interface CollaborationDetailModalProps {
  isOpen: boolean;
  collaborationId: string | null;
  currentUserId: string;
  currentUserName: string;
  currentUserBranch?: string;
  currentUserSemester?: number;
  isSandboxMode: boolean;
  initialOpenPropose?: boolean;
  onClose: () => void;
  onCollaborationUpdated: (updated: PeerCollaboration) => void;
  onNotify: (
    message: string,
    type: 'success' | 'error' | 'info' | 'warning'
  ) => void;
}

export function CollaborationDetailModal({
  isOpen,
  collaborationId,
  currentUserId,
  currentUserName,
  currentUserBranch,
  currentUserSemester,
  isSandboxMode,
  initialOpenPropose = false,
  onClose,
  onCollaborationUpdated,
  onNotify,
}: CollaborationDetailModalProps) {
  const [detail, setDetail] = useState<PeerCollaborationDetail | null>(null);
  const [loading, setLoading] = useState(
    () => Boolean(isOpen && collaborationId && !isSandboxMode)
  );
  const [error, setError] = useState<string | null>(() =>
    isOpen && collaborationId && isSandboxMode
      ? 'Collaboration details, session scheduling, and feedback require backend API mode.'
      : null
  );
  const [referenceNow, setReferenceNow] = useState<number>(() => Date.now());

  const [displayTimezone, setDisplayTimezone] = useState<string>(() =>
    getBrowserTimezone()
  );
  const [sessionTab, setSessionTab] = useState<SessionBucketTab>('upcoming');

  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [confirmCollabStatus, setConfirmCollabStatus] =
    useState<CollaborationStatus | null>(null);

  const [schedulerState, setSchedulerState] = useState<{
    mode: 'create' | 'reschedule';
    session?: CollaborationSession | null;
  } | null>(null);
  const [submittingSession, setSubmittingSession] = useState(false);
  const [respondingSessionId, setRespondingSessionId] = useState<string | null>(
    null
  );
  const [confirmCancelSession, setConfirmCancelSession] =
    useState<CollaborationSession | null>(null);
  const [submittingFeedback, setSubmittingFeedback] = useState(false);

  const {
    listCollaborationDocuments,
    uploadCollaborationDocument,
    getCollaborationDocumentDownloadUrl,
    deleteCollaborationDocument,
  } = useAppContext();

  const docInputRef = useRef<HTMLInputElement | null>(null);
  const [docsState, setDocsState] = useState<{
    collabId: string | null;
    items: DocumentRecord[];
    error: string | null;
  }>({
    collabId: null,
    items: [],
    error: null,
  });
  const [isRefreshingDocs, setIsRefreshingDocs] = useState(false);
  const [selectedDocFile, setSelectedDocFile] = useState<File | null>(null);
  const [isUploadingDoc, setIsUploadingDoc] = useState(false);
  const [docUploadProgress, setDocUploadProgress] =
    useState<UploadProgressState | null>(null);
  const [docUploadError, setDocUploadError] = useState<string | null>(null);
  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null);
  const [deleteDocTarget, setDeleteDocTarget] = useState<DocumentRecord | null>(
    null
  );
  const [isDeletingDoc, setIsDeletingDoc] = useState(false);

  const onCollaborationUpdatedRef = useRef(onCollaborationUpdated);
  useEffect(() => {
    onCollaborationUpdatedRef.current = onCollaborationUpdated;
  }, [onCollaborationUpdated]);

  const initialOpenProposeRef = useRef(initialOpenPropose);
  useEffect(() => {
    initialOpenProposeRef.current = initialOpenPropose;
  }, [initialOpenPropose]);

  const fetchCollaborationDetail = useCallback(async (id: string) => {
    try {
      const data = await apiClient.getPeerCollaborationDetail(id);
      return { ok: true as const, data };
    } catch (err) {
      return {
        ok: false as const,
        message:
          err instanceof Error
            ? err.message
            : 'Unable to load collaboration details.',
      };
    }
  }, []);

  const loadDetail = useCallback(async () => {
    if (!collaborationId || isSandboxMode) return;
    setLoading(true);
    setError(null);
    const result = await fetchCollaborationDetail(collaborationId);
    if (result.ok) {
      setDetail(result.data);
      setReferenceNow(Date.now());
      onCollaborationUpdatedRef.current(result.data.collaboration);
    } else {
      setError(result.message);
    }
    setLoading(false);
  }, [collaborationId, fetchCollaborationDetail, isSandboxMode]);

  useEffect(() => {
    if (!isOpen || !collaborationId || isSandboxMode) {
      return;
    }
    let cancelled = false;
    void fetchCollaborationDetail(collaborationId).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setDetail(result.data);
        setReferenceNow(Date.now());
        setError(null);
        onCollaborationUpdatedRef.current(result.data.collaboration);
        if (
          initialOpenProposeRef.current &&
          result.data.collaboration.status === 'Active'
        ) {
          setSchedulerState({ mode: 'create', session: null });
        }
      } else {
        setError(result.message);
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [collaborationId, fetchCollaborationDetail, isOpen, isSandboxMode]);

  const timezoneOptions = useMemo(() => {
    const sessionZones = (detail?.sessions ?? []).map((s) => s.timezone);
    return getTimezoneOptions([displayTimezone, ...sessionZones]);
  }, [detail?.sessions, displayTimezone]);

  const categorizedSessions = useMemo(() => {
    const upcoming: CollaborationSession[] = [];
    const past: CollaborationSession[] = [];
    const archived: CollaborationSession[] = [];

    for (const session of detail?.sessions ?? []) {
      if (session.status === 'Declined' || session.status === 'Cancelled') {
        archived.push(session);
        continue;
      }
      const endMs = Date.parse(session.endAt);
      const isPastTime = !Number.isNaN(endMs) && endMs < referenceNow;
      if (session.status === 'Completed' || isPastTime) {
        past.push(session);
      } else {
        upcoming.push(session);
      }
    }

    upcoming.sort((a, b) => a.startAt.localeCompare(b.startAt));
    past.sort((a, b) => b.startAt.localeCompare(a.startAt));
    archived.sort((a, b) => b.startAt.localeCompare(a.startAt));

    return { upcoming, past, archived };
  }, [detail?.sessions, referenceNow]);

  const visibleSessions =
    sessionTab === 'upcoming'
      ? categorizedSessions.upcoming
      : sessionTab === 'past'
        ? categorizedSessions.past
        : categorizedSessions.archived;

  const hasSubmittedFeedback = useMemo(() => {
    if (!detail) return false;
    return (
      detail.collaboration.myFeedbackSubmitted ||
      detail.feedback.some((f) => f.reviewerId === currentUserId)
    );
  }, [currentUserId, detail]);

  const handleUpdateCollaborationStatus = async (
    nextStatus: CollaborationStatus
  ) => {
    if (!detail || updatingStatus) return;
    setUpdatingStatus(true);
    try {
      const updated = await apiClient.updatePeerCollaborationStatus(
        detail.collaboration.id,
        nextStatus
      );
      setDetail((prev) =>
        prev ? { ...prev, collaboration: updated } : prev
      );
      onCollaborationUpdated(updated);
      onNotify(`Collaboration marked as ${nextStatus}.`, 'success');
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : 'Unable to update collaboration status.',
        'error'
      );
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleCreateSession = async (
    payload: CreateCollaborationSessionPayload
  ) => {
    if (!detail || submittingSession) return;
    setSubmittingSession(true);
    try {
      const created = await apiClient.createCollaborationSession(
        detail.collaboration.id,
        payload
      );
      setDetail((prev) =>
        prev ? { ...prev, sessions: [created, ...prev.sessions] } : prev
      );
      setSchedulerState(null);
      setSessionTab('upcoming');
      onNotify('Study session proposal sent to your peer.', 'success');
      void loadDetail();
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : 'Unable to schedule session.',
        'error'
      );
    } finally {
      setSubmittingSession(false);
    }
  };

  const handleRespondSession = async (
    sessionId: string,
    payload: RespondCollaborationSessionPayload
  ) => {
    if (respondingSessionId || submittingSession) return;
    if (payload.action === 'Reschedule') {
      setSubmittingSession(true);
    } else {
      setRespondingSessionId(sessionId);
    }
    try {
      const updated = await apiClient.respondCollaborationSession(
        sessionId,
        payload
      );
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              sessions: prev.sessions.map((s) =>
                s.id === sessionId ? updated : s
              ),
            }
          : prev
      );
      if (payload.action === 'Reschedule') {
        setSchedulerState(null);
        setSessionTab('upcoming');
      }
      const actionSuccessMessage: Record<
        RespondCollaborationSessionPayload['action'],
        string
      > = {
        Confirm: 'Session confirmed!',
        Decline: 'Session declined.',
        Reschedule: 'Reschedule request sent.',
        Cancel: 'Session cancelled.',
        Complete: 'Session marked as completed!',
      };
      onNotify(actionSuccessMessage[payload.action], 'success');
      void loadDetail();
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : 'Unable to update study session.',
        'error'
      );
    } finally {
      setSubmittingSession(false);
      setRespondingSessionId(null);
    }
  };

  const handleSubmitFeedback = async (
    payload: SubmitCollaborationFeedbackPayload
  ) => {
    if (!detail || submittingFeedback) return;
    setSubmittingFeedback(true);
    try {
      const created: CollaborationFeedback =
        await apiClient.submitCollaborationFeedback(
          detail.collaboration.id,
          payload
        );
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              collaboration: {
                ...prev.collaboration,
                myFeedbackSubmitted: true,
              },
              feedback: [created, ...prev.feedback],
            }
          : prev
      );
      onCollaborationUpdated({
        ...detail.collaboration,
        myFeedbackSubmitted: true,
      });
      onNotify('Thank you! Your collaboration feedback has been saved.', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : 'Unable to submit collaboration feedback.',
        'error'
      );
    } finally {
      setSubmittingFeedback(false);
    }
  };

  const collab = detail?.collaboration;
  const isParticipant = Boolean(
    collab &&
      currentUserId &&
      (collab.requesterId === currentUserId ||
        collab.candidateId === currentUserId)
  );
  const myRole =
    collab && collab.requesterId === currentUserId ? 'Requester' : 'Candidate';
  const peerRole = myRole === 'Requester' ? 'Candidate' : 'Requester';

  const collabDocs =
    collab?.id && docsState.collabId === collab.id ? docsState.items : [];
  const docsError =
    collab?.id && docsState.collabId === collab.id ? docsState.error : null;
  const loadingDocs = Boolean(
    isOpen &&
      collab?.id &&
      isParticipant &&
      (isRefreshingDocs || docsState.collabId !== collab.id)
  );

  const fetchCollabDocuments = useCallback(
    async (targetCollabId: string) => {
      try {
        const docs = await listCollaborationDocuments(targetCollabId);
        return { ok: true as const, docs };
      } catch (err) {
        return {
          ok: false as const,
          message: formatCollabDocError(
            err,
            'Unable to load shared collaboration documents.'
          ),
        };
      }
    },
    [listCollaborationDocuments]
  );

  const loadCollabDocuments = useCallback(
    async (targetCollabId: string) => {
      setIsRefreshingDocs(true);
      const result = await fetchCollabDocuments(targetCollabId);
      if (result.ok) {
        setDocsState({
          collabId: targetCollabId,
          items: result.docs,
          error: null,
        });
      } else {
        setDocsState((prev) => ({
          collabId: targetCollabId,
          items: prev.collabId === targetCollabId ? prev.items : [],
          error: result.message,
        }));
      }
      setIsRefreshingDocs(false);
    },
    [fetchCollabDocuments]
  );

  useEffect(() => {
    if (!isOpen || !collab?.id || !isParticipant) {
      return;
    }
    const targetCollabId = collab.id;
    let cancelled = false;
    void fetchCollabDocuments(targetCollabId).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setDocsState({
          collabId: targetCollabId,
          items: result.docs,
          error: null,
        });
      } else {
        setDocsState({
          collabId: targetCollabId,
          items: [],
          error: result.message,
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [collab?.id, fetchCollabDocuments, isOpen, isParticipant]);

  const handleUploadCollabDoc = async (e: FormEvent) => {
    e.preventDefault();
    if (!collab || !isParticipant || isUploadingDoc) return;
    setDocUploadError(null);

    if (!selectedDocFile) {
      setDocUploadError('Please select a file to upload.');
      return;
    }

    const validationError = validateUploadFile(selectedDocFile, 'general');
    if (validationError) {
      setDocUploadError(validationError);
      return;
    }

    setIsUploadingDoc(true);
    setDocUploadProgress({
      phase: 'presigning',
      percent: 0,
      label: 'Requesting presigned URL...',
    });

    try {
      const uploaded = await uploadCollaborationDocument(
        collab.id,
        selectedDocFile,
        setDocUploadProgress
      );
      setDocsState((prev) => {
        const currentItems = prev.collabId === collab.id ? prev.items : [];
        return {
          collabId: collab.id,
          items: [
            uploaded,
            ...currentItems.filter((item) => item.id !== uploaded.id),
          ],
          error: null,
        };
      });
      setSelectedDocFile(null);
      if (docInputRef.current) {
        docInputRef.current.value = '';
      }
    } catch (err) {
      const message = formatCollabDocError(
        err,
        'Unable to upload collaboration document.'
      );
      setDocUploadError(message);
      onNotify(message, 'error');
    } finally {
      setIsUploadingDoc(false);
      setDocUploadProgress(null);
    }
  };

  const handleDownloadCollabDoc = async (doc: DocumentRecord) => {
    if (!collab) return;
    setDownloadingDocId(doc.id);
    setDocsState((prev) =>
      prev.collabId === collab.id ? { ...prev, error: null } : prev
    );
    try {
      const { url } = await getCollaborationDocumentDownloadUrl(
        doc.id,
        doc.originalFilename
      );
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      const message = formatCollabDocError(
        err,
        'Unable to generate presigned download URL.'
      );
      setDocsState((prev) => ({
        collabId: collab.id,
        items: prev.collabId === collab.id ? prev.items : [],
        error: message,
      }));
      onNotify(message, 'error');
    } finally {
      setDownloadingDocId(null);
    }
  };

  const handleConfirmDeleteCollabDoc = async () => {
    if (!collab || !deleteDocTarget || isDeletingDoc) return;
    setIsDeletingDoc(true);
    setDocsState((prev) =>
      prev.collabId === collab.id ? { ...prev, error: null } : prev
    );
    try {
      await deleteCollaborationDocument(deleteDocTarget.id);
      setDocsState((prev) => ({
        collabId: collab.id,
        items:
          prev.collabId === collab.id
            ? prev.items.filter((item) => item.id !== deleteDocTarget.id)
            : [],
        error: null,
      }));
      setDeleteDocTarget(null);
    } catch (err) {
      const message = formatCollabDocError(
        err,
        'Unable to delete collaboration document.'
      );
      setDocsState((prev) => ({
        collabId: collab.id,
        items: prev.collabId === collab.id ? prev.items : [],
        error: message,
      }));
      onNotify(message, 'error');
    } finally {
      setIsDeletingDoc(false);
    }
  };

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        title={
          collab
            ? `Collaboration with ${collab.peerDisplayName}`
            : 'Collaboration Details'
        }
        subtitle={
          collab
            ? [
                collab.subjectCode
                  ? `${collab.subjectCode} · ${collab.subjectName ?? ''}`
                  : collab.subjectName,
                collab.learningGoal,
              ]
                .filter(Boolean)
                .join(' · ')
            : undefined
        }
        maxWidth="xl"
      >
        {loading && !detail ? (
          <LoadingState count={1} variant="detail" />
        ) : error && !detail ? (
          <EmptyState
            icon={<AlertCircle className="h-6 w-6" />}
            title="Unable to load collaboration"
            description={error}
            actionLabel="Retry"
            onAction={() => void loadDetail()}
          />
        ) : detail && collab ? (
          <div className="space-y-6">
            {/* Top Summary & Lifecycle Controls */}
            <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                      COLLAB_STATUS_STYLES[collab.status]
                    }`}
                  >
                    <Handshake className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{collab.status}</span>
                  </span>
                  {collab.compatibilityScore !== undefined && (
                    <span className="inline-flex items-center rounded-full border border-[var(--color-primary)]/45 bg-[var(--color-primary-container)] px-2.5 py-1 text-xs font-semibold text-[var(--color-on-primary-container)]">
                      {collab.compatibilityScore}% ·{' '}
                      {collab.compatibilityBand ?? 'Match'}
                    </span>
                  )}
                  {collab.learningFormat && (
                    <StatusBadge status={collab.learningFormat} />
                  )}
                </div>

                {/* Collaboration Lifecycle Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void loadDetail();
                      if (isParticipant) {
                        void loadCollabDocuments(collab.id);
                      }
                    }}
                    disabled={loading}
                    title="Refresh collaboration details"
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-container)] disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>Refresh</span>
                  </button>

                  {collab.status === 'Active' && (
                    <>
                      <button
                        type="button"
                        disabled={updatingStatus}
                        onClick={() =>
                          void handleUpdateCollaborationStatus('Paused')
                        }
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--color-warning)]/40 bg-[var(--color-warning-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                      >
                        <PauseCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Pause</span>
                      </button>
                      <button
                        type="button"
                        disabled={updatingStatus}
                        onClick={() => setConfirmCollabStatus('Completed')}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--color-accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-on-tertiary)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Mark Completed</span>
                      </button>
                      <button
                        type="button"
                        disabled={updatingStatus}
                        onClick={() => setConfirmCollabStatus('Cancelled')}
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--color-error)]/30 bg-[var(--color-error-container)]/75 px-3 py-1.5 text-xs font-semibold text-[var(--color-on-error-container)] hover:bg-[var(--color-error-container)] disabled:opacity-50 cursor-pointer"
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Cancel Collaboration</span>
                      </button>
                    </>
                  )}

                  {collab.status === 'Paused' && (
                    <>
                      <button
                        type="button"
                        disabled={updatingStatus}
                        onClick={() =>
                          void handleUpdateCollaborationStatus('Active')
                        }
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--color-primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:opacity-50 cursor-pointer"
                      >
                        <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Resume</span>
                      </button>
                      <button
                        type="button"
                        disabled={updatingStatus}
                        onClick={() => setConfirmCollabStatus('Completed')}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--color-accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-on-tertiary)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Mark Completed</span>
                      </button>
                      <button
                        type="button"
                        disabled={updatingStatus}
                        onClick={() => setConfirmCollabStatus('Cancelled')}
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--color-error)]/30 bg-[var(--color-error-container)]/75 px-3 py-1.5 text-xs font-semibold text-[var(--color-on-error-container)] hover:bg-[var(--color-error-container)] disabled:opacity-50 cursor-pointer"
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Cancel Collaboration</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Participants (Privacy-safe: no email, no unshared full weekly schedule) */}
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                      Study Partner
                    </span>
                    <span className="rounded-full bg-[var(--color-secondary-container)] px-2 py-0.5 text-[10px] font-semibold text-[var(--color-on-secondary-container)]">
                      {peerRole}
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-semibold text-[var(--color-text-primary)]">
                    {collab.peerDisplayName}
                  </p>
                  {(collab.peerBranch || collab.peerSemester) && (
                    <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                      {[
                        collab.peerBranch,
                        collab.peerSemester
                          ? `Semester ${collab.peerSemester}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                </div>

                <div className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                      You
                    </span>
                    <span className="rounded-full bg-[var(--color-primary-container)] px-2 py-0.5 text-[10px] font-semibold text-[var(--color-on-primary-container)]">
                      {myRole}
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-semibold text-[var(--color-text-primary)]">
                    {currentUserName}
                  </p>
                  {(currentUserBranch || currentUserSemester) && (
                    <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                      {[
                        currentUserBranch,
                        currentUserSemester
                          ? `Semester ${currentUserSemester}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                </div>
              </div>

              {/* Goals, Topics & Dates */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--color-text-muted)]">
                <div className="flex flex-wrap items-center gap-1.5">
                  {collab.selectedTopics && collab.selectedTopics.length > 0 && (
                    <>
                      <span className="font-semibold text-[var(--color-text-secondary)]">
                        Shared Topics:
                      </span>
                      {collab.selectedTopics.map((topic) => (
                        <SubjectBadge key={topic} label={topic} size="sm" />
                      ))}
                    </>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3 tabular-nums">
                  <span>
                    Started: {formatShortDate(collab.startedAt ?? collab.createdAt)}
                  </span>
                  {collab.completedAt && (
                    <span>Completed: {formatShortDate(collab.completedAt)}</span>
                  )}
                </div>
              </div>
            </section>

            {/* Study Sessions Section */}
            <section className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="font-display text-base font-bold text-[var(--color-text-primary)]">
                    Study Sessions
                  </h3>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Propose, confirm, or reschedule sessions. Times convert cleanly into your selected timezone.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-1">
                    <Globe
                      className="h-3.5 w-3.5 text-[var(--color-info)]"
                      aria-hidden="true"
                    />
                    <select
                      aria-label="Display timezone for sessions"
                      value={displayTimezone}
                      onChange={(e) => setDisplayTimezone(e.target.value)}
                      className="bg-transparent text-xs font-medium text-[var(--color-text-primary)] focus:outline-none"
                    >
                      {timezoneOptions.map((tz) => (
                        <option key={tz} value={tz}>
                          {tz}
                        </option>
                      ))}
                    </select>
                  </div>

                  {collab.status === 'Active' && (
                    <button
                      type="button"
                      onClick={() =>
                        setSchedulerState({ mode: 'create', session: null })
                      }
                      className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-4 py-1.5 text-xs font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] hover:bg-[var(--color-primary-hover)] cursor-pointer"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Propose Session</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Session Sub-tabs */}
              <div
                role="tablist"
                aria-label="Session categories"
                className="inline-flex flex-wrap gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-1"
              >
                {[
                  {
                    id: 'upcoming' as const,
                    label: 'Upcoming',
                    count: categorizedSessions.upcoming.length,
                    Icon: CalendarClock,
                  },
                  {
                    id: 'past' as const,
                    label: 'Past',
                    count: categorizedSessions.past.length,
                    Icon: History,
                  },
                  {
                    id: 'archived' as const,
                    label: 'Declined & Cancelled',
                    count: categorizedSessions.archived.length,
                    Icon: CalendarX2,
                  },
                ].map(({ id, label, count, Icon }) => {
                  const active = sessionTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setSessionTab(id)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-[var(--shadow-xs)]'
                          : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{label}</span>
                      <span className="rounded-full bg-[var(--color-secondary-container)] px-1.5 py-0.2 text-[10px] tabular-nums text-[var(--color-on-secondary-container)]">
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Session List */}
              {visibleSessions.length === 0 ? (
                <EmptyState
                  icon={<CalendarClock className="h-6 w-6" />}
                  title={
                    sessionTab === 'upcoming'
                      ? 'No upcoming study sessions'
                      : sessionTab === 'past'
                        ? 'No past study sessions yet'
                        : 'No declined or cancelled sessions'
                  }
                  description={
                    sessionTab === 'upcoming' && collab.status === 'Active'
                      ? 'Propose a study session time that aligns with your learning goal.'
                      : 'Sessions matching this category will appear here.'
                  }
                  actionLabel={
                    sessionTab === 'upcoming' && collab.status === 'Active'
                      ? 'Propose Session'
                      : undefined
                  }
                  onAction={
                    sessionTab === 'upcoming' && collab.status === 'Active'
                      ? () => setSchedulerState({ mode: 'create', session: null })
                      : undefined
                  }
                />
              ) : (
                <div className="space-y-3">
                  {visibleSessions.map((session) => {
                    const formatted = formatSessionRange(
                      session.startAt,
                      session.endAt,
                      displayTimezone
                    );
                    const pendingLike = isPendingSessionStatus(session.status);
                    const isOtherParticipant =
                      session.proposedBy !== currentUserId;
                    const canConfirmOrDecline =
                      collab.status === 'Active' &&
                      pendingLike &&
                      isOtherParticipant;
                    const canReschedule =
                      collab.status === 'Active' &&
                      (pendingLike || session.status === 'Confirmed');
                    const canCancel =
                      collab.status !== 'Completed' &&
                      collab.status !== 'Cancelled' &&
                      (pendingLike || session.status === 'Confirmed');
                    const canComplete =
                      collab.status !== 'Cancelled' &&
                      session.status === 'Confirmed';

                    const isBusy = respondingSessionId === session.id;
                    const proposerLabel =
                      session.proposedBy === currentUserId
                        ? 'You'
                        : session.proposerName || collab.peerDisplayName;

                    return (
                      <article
                        key={session.id}
                        className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-xs)]"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-sm font-bold text-[var(--color-text-primary)]">
                                {session.title}
                              </h4>
                              <span
                                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                  SESSION_STATUS_STYLES[session.status] ??
                                  SESSION_STATUS_STYLES.Proposed
                                }`}
                              >
                                {getSessionStatusLabel(session.status)}
                              </span>
                            </div>
                            {session.subjectTopic && (
                              <p className="mt-0.5 text-xs font-medium text-[var(--color-info)]">
                                Topic: {session.subjectTopic}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--color-text-muted)]">
                            <StatusBadge status={session.format} />
                            <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2.5 py-0.5 font-medium">
                              Proposed by {proposerLabel}
                            </span>
                          </div>
                        </div>

                        <div className="mt-2.5 grid gap-2 rounded-[var(--radius-input)] bg-[var(--color-bg-subtle)] px-3 py-2.5 text-xs sm:grid-cols-2">
                          <div className="flex items-start gap-2">
                            <Clock
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-info)]"
                              aria-hidden="true"
                            />
                            <div>
                              <p className="font-semibold text-[var(--color-text-primary)]">
                                {formatted.dateLabel} · {formatted.timeRangeLabel}{' '}
                                ({formatted.tzShort})
                              </p>
                              {session.timezone &&
                                session.timezone !== displayTimezone && (
                                  <p className="text-[11px] text-[var(--color-text-muted)]">
                                    Original timezone: {session.timezone}
                                  </p>
                                )}
                            </div>
                          </div>

                          <div className="flex items-start gap-2">
                            <MapPin
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-info)]"
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              {session.locationOrLink ? (
                                isSafeHttpUrl(session.locationOrLink) ? (
                                  <a
                                    href={session.locationOrLink}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 break-all font-medium text-[var(--color-info)] hover:underline"
                                  >
                                    <span>{session.locationOrLink}</span>
                                    <ExternalLink
                                      className="h-3 w-3 shrink-0"
                                      aria-hidden="true"
                                    />
                                  </a>
                                ) : (
                                  <span className="break-words text-[var(--color-text-secondary)]">
                                    {session.locationOrLink}
                                  </span>
                                )
                              ) : (
                                <span className="text-[var(--color-text-muted)]">
                                  No location or link provided
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {session.description && (
                          <p className="mt-2 text-xs leading-relaxed text-[var(--color-text-secondary)]">
                            {session.description}
                          </p>
                        )}

                        {session.note && (
                          <p className="mt-2 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-secondary-container)]/35 px-3 py-1.5 text-xs text-[var(--color-text-secondary)]">
                            <span className="font-semibold">Note:</span>{' '}
                            {session.note}
                          </p>
                        )}

                        {(canConfirmOrDecline ||
                          canReschedule ||
                          canCancel ||
                          canComplete) && (
                          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-3">
                            {canConfirmOrDecline && (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handleRespondSession(session.id, {
                                      action: 'Confirm',
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-full bg-[var(--color-accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-on-tertiary)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                                >
                                  {isBusy ? (
                                    <Loader2
                                      className="h-3.5 w-3.5 animate-spin"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <Check
                                      className="h-3.5 w-3.5"
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span>Confirm</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handleRespondSession(session.id, {
                                      action: 'Decline',
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-full border border-[var(--color-error)]/30 bg-[var(--color-error-container)]/75 px-3.5 py-1.5 text-xs font-semibold text-[var(--color-on-error-container)] hover:bg-[var(--color-error-container)] disabled:opacity-50 cursor-pointer"
                                >
                                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Decline</span>
                                </button>
                              </>
                            )}

                            {canReschedule && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  setSchedulerState({
                                    mode: 'reschedule',
                                    session,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-full border border-[var(--color-secondary)] bg-[var(--color-secondary-container)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-on-secondary-container)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                              >
                                <CalendarClock
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>Request Rescheduling</span>
                              </button>
                            )}

                            {canComplete && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleRespondSession(session.id, {
                                    action: 'Complete',
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-full border border-[var(--color-primary)]/50 bg-[var(--color-primary-container)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-on-primary-container)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                              >
                                <CalendarCheck2
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>Mark Completed</span>
                              </button>
                            )}

                            {canCancel && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmCancelSession(session)}
                                className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-container)] disabled:opacity-50 cursor-pointer"
                              >
                                <XCircle
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>Cancel</span>
                              </button>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Shared Collaboration Documents Section (Visible ONLY to Participants) */}
            {isParticipant && (
              <section className="space-y-4 border-t border-[var(--color-border)] pt-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Paperclip
                      className="h-5 w-5 text-[var(--color-info)]"
                      aria-hidden="true"
                    />
                    <div>
                      <h3 className="font-display text-base font-bold text-[var(--color-text-primary)]">
                        Shared Collaboration Documents
                      </h3>
                      <p className="text-xs text-[var(--color-text-muted)]">
                        Private study notes and worksheets scoped strictly to this collaboration via Amazon S3.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-text-secondary)]">
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      <span>Participants only</span>
                    </span>
                    <span className="font-mono-meta rounded-full bg-[var(--color-surface-container)] px-2.5 py-0.5 text-xs font-semibold text-[var(--color-text-secondary)]">
                      {collabDocs.length} file{collabDocs.length === 1 ? '' : 's'}
                    </span>
                  </div>
                </div>

                {collab.status === 'Active' || collab.status === 'Paused' ? (
                  <form
                    onSubmit={handleUploadCollabDoc}
                    className="space-y-3 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3.5"
                  >
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                      <input
                        ref={docInputRef}
                        type="file"
                        aria-label="Choose collaboration document"
                        accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.png,.jpg,.jpeg"
                        disabled={isUploadingDoc}
                        onChange={(e) => {
                          const file = e.target.files?.[0] ?? null;
                          setSelectedDocFile(file);
                          if (file) {
                            setDocUploadError(validateUploadFile(file, 'general'));
                          } else {
                            setDocUploadError(null);
                          }
                        }}
                        className="block flex-1 text-xs text-[var(--color-text-secondary)] file:mr-3 file:rounded-full file:border-0 file:bg-[var(--color-secondary-container)] file:px-3.5 file:py-1.5 file:text-xs file:font-semibold file:text-[var(--color-on-secondary-container)] hover:file:bg-[var(--color-secondary)] cursor-pointer"
                      />
                      <button
                        type="submit"
                        disabled={
                          isUploadingDoc ||
                          !selectedDocFile ||
                          Boolean(docUploadError && selectedDocFile)
                        }
                        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer"
                      >
                        {isUploadingDoc ? (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {isUploadingDoc
                            ? docUploadProgress?.label ?? 'Uploading...'
                            : 'Upload document'}
                        </span>
                      </button>
                    </div>

                    <p className="text-[11px] text-[var(--color-text-muted)]">
                      Allowed: .pdf, .doc, .docx, .ppt, .pptx, .txt, .png, .jpg (max 25 MB).
                    </p>

                    {isUploadingDoc && docUploadProgress && (
                      <div className="space-y-1.5 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-3">
                        <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                          <span className="text-[var(--color-text-primary)]">
                            {docUploadProgress.label}
                          </span>
                          <span className="font-mono-meta tabular-nums text-[var(--color-info)]">
                            {docUploadProgress.percent}%
                          </span>
                        </div>
                        <div
                          role="progressbar"
                          aria-label={docUploadProgress.label}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={docUploadProgress.percent}
                          className="h-2 w-full overflow-hidden rounded-full bg-[var(--color-surface-container)]"
                        >
                          <div
                            className="h-full rounded-full bg-[var(--color-primary)] transition-all duration-150 ease-out"
                            style={{ width: `${docUploadProgress.percent}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {docUploadError && (
                      <div
                        role="alert"
                        className="flex items-start gap-2 rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3 py-2 text-xs font-medium text-[var(--color-on-error-container)]"
                      >
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{docUploadError}</span>
                      </div>
                    )}
                  </form>
                ) : (
                  <p className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3.5 py-2.5 text-xs text-[var(--color-text-muted)]">
                    Uploads are only enabled for Active or Paused collaborations. Existing shared documents remain downloadable below.
                  </p>
                )}

                {docsError && (
                  <div
                    role="alert"
                    className="flex items-start justify-between gap-2 rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]"
                  >
                    <div className="flex items-start gap-2">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{docsError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadCollabDocuments(collab.id)}
                      className="shrink-0 rounded-full border border-[var(--color-error)]/30 px-2.5 py-0.5 text-[11px] font-semibold hover:bg-[var(--color-bg-surface)]/40 cursor-pointer"
                    >
                      Retry
                    </button>
                  </div>
                )}

                {loadingDocs ? (
                  <div className="flex items-center gap-2 py-2 text-xs text-[var(--color-text-muted)]">
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                    <span>Loading shared collaboration documents...</span>
                  </div>
                ) : collabDocs.length === 0 ? (
                  <p className="text-xs text-[var(--color-text-muted)]">
                    No shared documents uploaded to this collaboration yet.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {collabDocs.map((doc) => {
                      const isDownloading = downloadingDocId === doc.id;
                      const isUploader = Boolean(
                        doc.uploadedBy && doc.uploadedBy === currentUserId
                      );
                      const uploadedDate = (
                        doc.uploadTimestamp ??
                        doc.createdAt ??
                        ''
                      ).slice(0, 10);
                      const uploaderLabel = isUploader
                        ? 'You'
                        : doc.uploadedByName || collab.peerDisplayName;

                      return (
                        <div
                          key={doc.id}
                          className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-3.5 shadow-[var(--shadow-xs)] sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="flex min-w-0 items-start gap-3">
                            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]">
                              <FileText
                                className="h-4 w-4"
                                aria-hidden="true"
                              />
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-[var(--color-text-primary)]">
                                {doc.originalFilename}
                              </p>
                              <p className="mt-0.5 text-xs text-[var(--color-text-muted)] tabular-nums">
                                {doc.fileSizeLabel || `${doc.fileSizeBytes} B`}
                                {uploaderLabel ? ` · Uploaded by ${uploaderLabel}` : ''}
                                {uploadedDate ? ` · ${uploadedDate}` : ''}
                              </p>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            <button
                              type="button"
                              disabled={isDownloading}
                              onClick={() => void handleDownloadCollabDoc(doc)}
                              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-primary-container)] disabled:opacity-60 cursor-pointer"
                            >
                              {isDownloading ? (
                                <Loader2
                                  className="h-3.5 w-3.5 animate-spin"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Download
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                              )}
                              <span>
                                {isDownloading ? 'Opening...' : 'Download'}
                              </span>
                            </button>

                            {isUploader && (
                              <button
                                type="button"
                                disabled={isDeletingDoc}
                                onClick={() => setDeleteDocTarget(doc)}
                                aria-label={`Delete ${doc.originalFilename}`}
                                className="inline-flex items-center gap-1 rounded-full border border-[var(--color-error)]/30 bg-[var(--color-error-container)]/75 px-3 py-1.5 text-xs font-semibold text-[var(--color-on-error-container)] hover:bg-[var(--color-error-container)] disabled:opacity-60 cursor-pointer"
                              >
                                <Trash2
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>Delete</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* Post-Collaboration Feedback Section */}
            {(collab.status === 'Completed' || detail.feedback.length > 0) && (
              <section className="space-y-4 border-t border-[var(--color-border)] pt-5">
                <div className="flex items-center gap-2">
                  <MessageSquareHeart
                    className="h-5 w-5 text-[var(--color-info)]"
                    aria-hidden="true"
                  />
                  <div>
                    <h3 className="font-display text-base font-bold text-[var(--color-text-primary)]">
                      Post-Collaboration Feedback
                    </h3>
                    <p className="text-xs text-[var(--color-text-muted)]">
                      Reflect on your collaboration and support reliable peer learning.
                    </p>
                  </div>
                </div>

                {collab.status === 'Completed' && !hasSubmittedFeedback && (
                  <div className="rounded-[var(--radius-card)] border border-[var(--color-primary)]/45 bg-[var(--color-primary-container)]/35 p-4">
                    <h4 className="mb-3 text-sm font-bold text-[var(--color-text-primary)]">
                      Submit Feedback
                    </h4>
                    <FeedbackForm
                      peerDisplayName={collab.peerDisplayName}
                      isSubmitting={submittingFeedback}
                      onSubmit={handleSubmitFeedback}
                    />
                  </div>
                )}

                {detail.feedback.length > 0 ? (
                  <div className="space-y-3">
                    {detail.feedback.map((entry) => {
                      const isMine = entry.reviewerId === currentUserId;
                      return (
                        <article
                          key={entry.id}
                          className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-bold text-[var(--color-text-primary)]">
                                {isMine
                                  ? 'Your Feedback'
                                  : entry.reviewerName || collab.peerDisplayName}
                              </span>
                              {entry.attended !== undefined && (
                                <span
                                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                    entry.attended
                                      ? 'border-[var(--color-accent)]/45 bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]'
                                      : 'border-[var(--color-border)] bg-[var(--color-surface-container)] text-[var(--color-text-muted)]'
                                  }`}
                                >
                                  <UserCheck
                                    className="h-3 w-3"
                                    aria-hidden="true"
                                  />
                                  {entry.attended ? 'Attended' : 'Not Attended'}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1">
                              {[1, 2, 3, 4, 5].map((star) => (
                                <Star
                                  key={star}
                                  className={`h-3.5 w-3.5 ${
                                    star <= entry.rating
                                      ? 'fill-[var(--color-warning)] text-[var(--color-warning)]'
                                      : 'text-[var(--color-border-strong)]'
                                  }`}
                                  aria-hidden="true"
                                />
                              ))}
                              <span className="ml-1 text-xs font-semibold tabular-nums text-[var(--color-text-secondary)]">
                                {entry.rating}/5
                              </span>
                            </div>
                          </div>

                          {entry.helpfulnessTags &&
                            entry.helpfulnessTags.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {entry.helpfulnessTags.map((tag) => (
                                  <SubjectBadge
                                    key={tag}
                                    label={tag}
                                    size="sm"
                                  />
                                ))}
                              </div>
                            )}

                          {entry.comment && (
                            <p className="mt-2 text-xs leading-relaxed text-[var(--color-text-secondary)]">
                              “{entry.comment}”
                            </p>
                          )}

                          <p className="mt-2 text-[11px] text-[var(--color-text-muted)]">
                            Submitted {formatShortDateTime(entry.createdAt, displayTimezone)}
                          </p>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  collab.status === 'Completed' &&
                  hasSubmittedFeedback && (
                    <p className="text-xs text-[var(--color-text-muted)]">
                      Your feedback has been recorded.
                    </p>
                  )
                )}
              </section>
            )}
          </div>
        ) : null}
      </Modal>

      {/* Session Propose / Reschedule Modal */}
      {collab && schedulerState && (
        <SessionSchedulerModal
          key={`${schedulerState.mode}-${schedulerState.session?.id ?? 'new'}`}
          isOpen
          onClose={() => setSchedulerState(null)}
          mode={schedulerState.mode}
          collaboration={collab}
          session={schedulerState.session}
          defaultTimezone={displayTimezone}
          isSubmitting={submittingSession}
          onSubmitCreate={handleCreateSession}
          onSubmitReschedule={handleRespondSession}
        />
      )}

      {/* Confirm Collaboration Completion / Cancellation */}
      <ConfirmDialog
        isOpen={Boolean(confirmCollabStatus)}
        onClose={() => setConfirmCollabStatus(null)}
        onConfirm={() => {
          if (confirmCollabStatus) {
            void handleUpdateCollaborationStatus(confirmCollabStatus);
          }
        }}
        title={
          confirmCollabStatus === 'Completed'
            ? 'Mark collaboration as completed?'
            : 'Cancel this collaboration?'
        }
        message={
          confirmCollabStatus === 'Completed'
            ? 'Marking this collaboration as completed enables post-collaboration feedback for both participants.'
            : 'Cancelling this collaboration will prevent scheduling new sessions. This cannot be undone.'
        }
        confirmLabel={
          confirmCollabStatus === 'Completed'
            ? 'Mark Completed'
            : 'Cancel Collaboration'
        }
        variant={confirmCollabStatus === 'Cancelled' ? 'danger' : 'primary'}
      />

      {/* Confirm Session Cancellation */}
      <ConfirmDialog
        isOpen={Boolean(confirmCancelSession)}
        onClose={() => setConfirmCancelSession(null)}
        onConfirm={() => {
          if (confirmCancelSession) {
            void handleRespondSession(confirmCancelSession.id, {
              action: 'Cancel',
            });
          }
        }}
        title="Cancel this study session?"
        message={`"${confirmCancelSession?.title ?? 'This session'}" will be marked as cancelled and your study partner will be notified.`}
        confirmLabel="Cancel Session"
        variant="danger"
      />

      {/* Confirm Collaboration Document Deletion */}
      <ConfirmDialog
        isOpen={Boolean(deleteDocTarget)}
        onClose={() => {
          if (!isDeletingDoc) setDeleteDocTarget(null);
        }}
        onConfirm={() => {
          void handleConfirmDeleteCollabDoc();
        }}
        title="Delete shared document?"
        message={
          deleteDocTarget
            ? `Permanently delete "${deleteDocTarget.originalFilename}" from this collaboration and S3?`
            : ''
        }
        confirmLabel={isDeletingDoc ? 'Deleting...' : 'Delete Document'}
        variant="danger"
      />
    </>
  );
}
