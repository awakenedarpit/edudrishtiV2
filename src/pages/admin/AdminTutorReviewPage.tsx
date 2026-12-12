import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  GraduationCap,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { EmptyState, LoadingState, Modal } from '../../components/ui';
import { awsEnvConfig } from '../../config/awsConfig';
import { useAppContext } from '../../context/AppContext';
import { apiClient } from '../../services/apiClient';
import type {
  TutorApplicationRecord,
  TutorApplicationStatus,
} from '../../types';

type StatusFilter = 'ALL' | TutorApplicationStatus;

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'ALL', label: 'All Applications' },
  { value: 'PENDING_REVIEW', label: 'Pending Review' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'RETAKE_REQUIRED', label: 'Retake Required' },
  { value: 'REJECTED', label: 'Rejected' },
];

const STATUS_BADGE_CLASS: Record<TutorApplicationStatus, string> = {
  PENDING_REVIEW: 'bg-amber-100 text-amber-900 border-amber-300',
  APPROVED: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  RETAKE_REQUIRED: 'bg-sky-100 text-sky-900 border-sky-300',
  REJECTED: 'bg-rose-100 text-rose-900 border-rose-300',
};

const SANDBOX_APPLICATIONS: TutorApplicationRecord[] = [
  {
    id: 'sandbox-tutor-app-1',
    studentId: 'stu-demo-101',
    studentName: 'Aarav Sharma',
    studentEmail: 'aarav.sharma@edudrishti.edu',
    branch: 'CSE',
    semester: 6,
    qualification: 'B.Tech CSE (3rd Year, CGPA 9.1)',
    experience:
      'Peer mentor for Data Structures & Algorithms lab; conducted 6 revision workshops.',
    academicLevels: ['Undergraduate', 'High School'],
    preferredLanguages: ['English', 'Hindi'],
    tutoringMode: 'BOTH',
    bio: 'I focus on visual intuition and dry-running edge cases before jumping into code.',
    subjects: [
      {
        subjectName: 'Data Structures & Algorithms',
        subjectCode: 'CS301',
        topics: ['Trees & Graphs', 'Dynamic Programming', 'Greedy Algorithms'],
        academicLevel: 'Undergraduate',
      },
    ],
    latestScorePercent: 88,
    assessmentSummary: {
      scorePercent: 88,
      totalQuestions: 8,
      correctCount: 7,
      attemptNumber: 1,
      topicPerformance: [
        { topic: 'Trees & Graphs', totalQuestions: 3, correctCount: 3, accuracyPercent: 100 },
        { topic: 'Dynamic Programming', totalQuestions: 3, correctCount: 2, accuracyPercent: 67 },
        { topic: 'Greedy Algorithms', totalQuestions: 2, correctCount: 2, accuracyPercent: 100 },
      ],
      submittedAt: new Date().toISOString(),
    },
    approvalStatus: 'PENDING_REVIEW',
    isDiscoverable: false,
    createdAt: new Date().toISOString(),
  },
];

export function AdminTutorReviewPage() {
  const { addToast } = useAppContext();
  const isSandbox = !awsEnvConfig.apiBaseUrl;

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [applications, setApplications] = useState<TutorApplicationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedApp, setSelectedApp] = useState<TutorApplicationRecord | null>(
    null
  );
  const [adminNotes, setAdminNotes] = useState('');
  const [verifiedQualificationNotes, setVerifiedQualificationNotes] =
    useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const loadApplications = useCallback(async () => {
    setLoading(true);
    setError(null);
    if (isSandbox) {
      setApplications((prev) => (prev.length > 0 ? prev : SANDBOX_APPLICATIONS));
      setLoading(false);
      return;
    }

    try {
      const items = await apiClient.listAdminTutorApplications(statusFilter);
      setApplications(items);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load tutor applications.'
      );
    } finally {
      setLoading(false);
    }
  }, [isSandbox, statusFilter]);

  useEffect(() => {
    void loadApplications();
  }, [loadApplications]);

  const filteredApplications = useMemo(() => {
    if (!isSandbox || statusFilter === 'ALL') return applications;
    return applications.filter((a) => a.approvalStatus === statusFilter);
  }, [applications, isSandbox, statusFilter]);

  const openReviewModal = (app: TutorApplicationRecord) => {
    setSelectedApp(app);
    setAdminNotes(app.adminNotes ?? '');
    setVerifiedQualificationNotes(app.verifiedQualificationNotes ?? '');
  };

  const handleReviewAction = async (
    nextStatus: 'APPROVED' | 'REJECTED' | 'RETAKE_REQUIRED'
  ) => {
    if (!selectedApp) return;
    setSubmittingReview(true);

    if (isSandbox) {
      await new Promise((r) => setTimeout(r, 300));
      setApplications((prev) =>
        prev.map((a) =>
          a.id === selectedApp.id
            ? {
                ...a,
                approvalStatus: nextStatus,
                isDiscoverable: nextStatus === 'APPROVED',
                adminNotes: adminNotes.trim() || undefined,
                verifiedQualificationNotes:
                  verifiedQualificationNotes.trim() || undefined,
                reviewedAt: new Date().toISOString(),
              }
            : a
        )
      );
      setSubmittingReview(false);
      setSelectedApp(null);
      addToast(`Application marked as ${nextStatus} (Sandbox).`, 'success');
      return;
    }

    try {
      const updated = await apiClient.reviewTutorApplication(selectedApp.id, {
        status: nextStatus,
        adminNotes: adminNotes.trim() || undefined,
        verifiedQualificationNotes:
          verifiedQualificationNotes.trim() || undefined,
      });
      setApplications((prev) =>
        prev.map((a) => (a.id === updated.id ? updated : a))
      );
      setSelectedApp(null);
      addToast(`Tutor application updated to ${nextStatus}.`, 'success');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to submit review.',
        'error'
      );
    } finally {
      setSubmittingReview(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="rounded-[var(--radius-card-lg)] border border-[var(--color-border)] bg-gradient-hero p-6 shadow-[var(--shadow-card)]">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)]/90 px-3 py-1 text-xs font-semibold text-[var(--color-text-secondary)]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#415A77]" />
              <span>Administrator Tutor Verification</span>
              {isSandbox && (
                <span className="rounded-full bg-[#D4C4A8]/40 px-2 py-0.5 text-[10px]">
                  Sandbox
                </span>
              )}
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--color-text-primary)]">
              Tutor Applications &amp; Qualification Review
            </h1>
            <p className="max-w-2xl text-sm text-[var(--color-text-secondary)]">
              Evaluate student tutor applications by reviewing their automated
              subject assessment performance separately from their verified
              teaching qualifications.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadApplications()}
            className="inline-flex items-center gap-1.5 self-start rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-surface-low)] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </section>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        {STATUS_FILTERS.map((f) => {
          const active = statusFilter === f.value;
          return (
            <button
              key={f.value}
              type="button"
              onClick={() => setStatusFilter(f.value)}
              className={`rounded-full border px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'border-[#0D1B2A] bg-[#0D1B2A] text-[#F4F1DE]'
                  : 'border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-low)]'
              }`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-4 py-3 text-xs text-[var(--color-on-error-container)]">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadApplications()}
            className="inline-flex items-center gap-1 rounded-full bg-[var(--color-bg-surface)] px-3 py-1 font-semibold text-[var(--color-text-primary)] cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" />
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <LoadingState count={3} variant="cards" />
      ) : filteredApplications.length === 0 ? (
        <EmptyState
          icon={<GraduationCap className="h-8 w-8" />}
          title="No tutor applications found"
          description="No applications match the selected status filter."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filteredApplications.map((app) => {
            const score =
              app.assessmentSummary?.scorePercent ?? app.latestScorePercent ?? 0;
            return (
              <article
                key={app.id}
                className="rounded-[var(--radius-card-lg)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] space-y-4"
              >
                {/* Top Row: Applicant & Status */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-border)] pb-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                        {app.studentName || `Student ${app.studentId}`}
                      </h2>
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                          STATUS_BADGE_CLASS[app.approvalStatus]
                        }`}
                      >
                        {app.approvalStatus}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--color-text-muted)]">
                      {app.studentEmail || app.studentId}
                      {app.branch ? ` · ${app.branch}` : ''}
                      {app.semester ? ` · Sem ${app.semester}` : ''}
                      {app.tutoringMode ? ` · Mode: ${app.tutoringMode}` : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => openReviewModal(app)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] cursor-pointer"
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    Review Application
                  </button>
                </div>

                {/* Subjects & Bio */}
                <div className="space-y-2">
                  {app.subjects && app.subjects.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {app.subjects.map((s) => (
                        <div
                          key={s.subjectName}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-3 py-1 text-xs"
                        >
                          <BookOpen className="h-3.5 w-3.5 text-[#415A77]" />
                          <span className="font-semibold text-[var(--color-text-primary)]">
                            {s.subjectName}
                          </span>
                          {s.topics?.length > 0 && (
                            <span className="text-[var(--color-text-muted)]">
                              ({s.topics.join(', ')})
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {app.bio && (
                    <p className="text-xs text-[var(--color-text-secondary)]">
                      {app.bio}
                    </p>
                  )}
                </div>

                {/* Clearly Separated Assessment vs Verified Qualification */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {/* Subject Assessment Score + Topic Breakdown */}
                  <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#415A77]">
                        <ClipboardCheck className="h-4 w-4" />
                        <span>Subject Assessment Score</span>
                      </div>
                      <span className="rounded-full bg-[#0D1B2A] px-2.5 py-0.5 text-xs font-bold text-[#F4F1DE]">
                        {score}%
                      </span>
                    </div>

                    {app.assessmentSummary ? (
                      <div className="space-y-2">
                        <p className="text-xs text-[var(--color-text-muted)]">
                          {app.assessmentSummary.correctCount} /{' '}
                          {app.assessmentSummary.totalQuestions} correct ·
                          Attempt #{app.assessmentSummary.attemptNumber}
                        </p>
                        {app.assessmentSummary.topicPerformance?.length > 0 && (
                          <div className="space-y-1.5">
                            {app.assessmentSummary.topicPerformance.map((tp) => (
                              <div
                                key={tp.topic}
                                className="flex items-center justify-between gap-2 text-xs"
                              >
                                <span className="truncate text-[var(--color-text-secondary)]">
                                  {tp.topic}
                                </span>
                                <span className="shrink-0 font-semibold text-[var(--color-text-primary)]">
                                  {tp.accuracyPercent}% ({tp.correctCount}/
                                  {tp.totalQuestions})
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--color-text-muted)]">
                        No detailed assessment breakdown recorded yet.
                      </p>
                    )}
                  </div>

                  {/* Verified Qualification Notes */}
                  <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-4 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#1B263B]">
                      <Layers className="h-4 w-4" />
                      <span>Qualification &amp; Experience</span>
                    </div>
                    <p className="text-xs font-semibold text-[var(--color-text-primary)]">
                      {app.qualification || 'Qualification not specified'}
                    </p>
                    <p className="text-xs text-[var(--color-text-secondary)]">
                      {app.experience || 'No experience summary provided.'}
                    </p>
                    {app.verifiedQualificationNotes && (
                      <div className="mt-2 rounded-[8px] border border-[#D4C4A8] bg-[#F4F1DE]/70 px-3 py-2 text-xs text-[#0D1B2A]">
                        <span className="font-bold">
                          Verified Qualification Notes:
                        </span>{' '}
                        {app.verifiedQualificationNotes}
                      </div>
                    )}
                    {app.adminNotes && (
                      <p className="text-xs text-[var(--color-text-muted)]">
                        <span className="font-semibold">Admin Notes:</span>{' '}
                        {app.adminNotes}
                      </p>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Review Modal */}
      <Modal
        isOpen={Boolean(selectedApp)}
        onClose={() => setSelectedApp(null)}
        title={
          selectedApp
            ? `Review Tutor Application — ${
                selectedApp.studentName || selectedApp.studentId
              }`
            : 'Review Application'
        }
      >
        {selectedApp && (
          <div className="space-y-4">
            <div className="rounded-[var(--radius-input)] bg-[var(--color-surface-low)] p-3 text-xs space-y-1">
              <p>
                <span className="font-semibold">Subject Assessment Score:</span>{' '}
                {selectedApp.assessmentSummary?.scorePercent ??
                  selectedApp.latestScorePercent ??
                  0}
                %
              </p>
              <p>
                <span className="font-semibold">Declared Qualification:</span>{' '}
                {selectedApp.qualification || '—'}
              </p>
            </div>

            <div>
              <label
                htmlFor="verified-qual-notes"
                className="block text-xs font-semibold text-[var(--color-text-primary)]"
              >
                Verified Qualification Notes (separate from assessment score)
              </label>
              <textarea
                id="verified-qual-notes"
                rows={2}
                value={verifiedQualificationNotes}
                onChange={(e) => setVerifiedQualificationNotes(e.target.value)}
                placeholder="e.g., Verified B.Tech CSE transcript & peer mentoring record."
                className="mt-1.5 w-full rounded-[var(--radius-input)] border border-[var(--color-border-strong)] bg-[var(--color-surface-low)] px-3 py-2 text-xs text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div>
              <label
                htmlFor="admin-review-notes"
                className="block text-xs font-semibold text-[var(--color-text-primary)]"
              >
                Administrator Notes (visible to applicant)
              </label>
              <textarea
                id="admin-review-notes"
                rows={3}
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                placeholder="Provide feedback, approval remarks, or retake instructions..."
                className="mt-1.5 w-full rounded-[var(--radius-input)] border border-[var(--color-border-strong)] bg-[var(--color-surface-low)] px-3 py-2 text-xs text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={submittingReview}
                onClick={() => void handleReviewAction('REJECTED')}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-error)] px-4 py-2 text-xs font-semibold text-[var(--color-on-error)] hover:opacity-90 disabled:opacity-60 cursor-pointer"
              >
                <XCircle className="h-3.5 w-3.5" />
                Reject
              </button>
              <button
                type="button"
                disabled={submittingReview}
                onClick={() => void handleReviewAction('RETAKE_REQUIRED')}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border-strong)] bg-[var(--color-surface-low)] px-4 py-2 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-surface-container)] disabled:opacity-60 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Request Retake
              </button>
              <button
                type="button"
                disabled={submittingReview}
                onClick={() => void handleReviewAction('APPROVED')}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#0D1B2A] px-5 py-2 text-xs font-semibold text-[#F4F1DE] hover:bg-[#1B263B] disabled:opacity-60 cursor-pointer"
              >
                {submittingReview ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                Approve Tutor
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default AdminTutorReviewPage;
