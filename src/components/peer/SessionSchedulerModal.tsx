import { useMemo, useState, type FormEvent } from 'react';
import { CalendarClock, Clock, Globe, Loader2, MapPin } from 'lucide-react';
import { Modal } from '../ui';
import type {
  CollaborationSession,
  CreateCollaborationSessionPayload,
  PeerCollaboration,
  RespondCollaborationSessionPayload,
} from '../../types';
import {
  formatSessionRange,
  getBrowserTimezone,
  getDefaultSessionDateInputs,
  getTimezoneOptions,
  isoToZonedInputs,
  zonedDateTimeToIso,
} from './timezoneUtils';

const DURATION_OPTIONS = [30, 45, 60, 90, 120] as const;
const SESSION_FORMATS = ['Online', 'In-Person', 'Group', 'One-to-one'] as const;

export interface SessionSchedulerModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: 'create' | 'reschedule';
  collaboration: PeerCollaboration;
  session?: CollaborationSession | null;
  defaultTimezone?: string;
  isSubmitting: boolean;
  onSubmitCreate: (payload: CreateCollaborationSessionPayload) => Promise<void>;
  onSubmitReschedule: (
    sessionId: string,
    payload: RespondCollaborationSessionPayload
  ) => Promise<void>;
}

function resolveInitialFormat(
  collaboration: PeerCollaboration,
  session?: CollaborationSession | null
): (typeof SESSION_FORMATS)[number] {
  const candidate = session?.format ?? collaboration.learningFormat ?? 'Online';
  if (
    candidate === 'Online' ||
    candidate === 'In-Person' ||
    candidate === 'Group' ||
    candidate === 'One-to-one'
  ) {
    return candidate;
  }
  return 'Online';
}

function resolveInitialDuration(session?: CollaborationSession | null): number {
  if (!session) return 60;
  const startMs = Date.parse(session.startAt);
  const endMs = Date.parse(session.endAt);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return 60;
  }
  const mins = Math.round((endMs - startMs) / 60_000);
  if (DURATION_OPTIONS.includes(mins as (typeof DURATION_OPTIONS)[number])) {
    return mins;
  }
  return 60;
}

export function SessionSchedulerModal({
  isOpen,
  onClose,
  mode,
  collaboration,
  session,
  defaultTimezone,
  isSubmitting,
  onSubmitCreate,
  onSubmitReschedule,
}: SessionSchedulerModalProps) {
  const browserTimezone = getBrowserTimezone();
  const initialTz =
    (mode === 'reschedule' ? session?.timezone : undefined) ||
    defaultTimezone ||
    browserTimezone ||
    'Asia/Kolkata';

  const initialDateAndTime =
    mode === 'reschedule' && session?.startAt
      ? isoToZonedInputs(session.startAt, initialTz)
      : getDefaultSessionDateInputs(initialTz);

  const [title, setTitle] = useState<string>(() =>
    mode === 'reschedule' && session
      ? session.title
      : collaboration.subjectName
        ? `${collaboration.subjectName} Study Session`
        : 'Peer Study Session'
  );
  const [subjectTopic, setSubjectTopic] = useState<string>(() =>
    mode === 'reschedule' && session?.subjectTopic
      ? session.subjectTopic
      : (collaboration.selectedTopics ?? []).slice(0, 3).join(', ')
  );
  const [description, setDescription] = useState<string>('');
  const [date, setDate] = useState<string>(initialDateAndTime.date);
  const [startTime, setStartTime] = useState<string>(initialDateAndTime.time);
  const [durationMinutes, setDurationMinutes] = useState<number>(() =>
    resolveInitialDuration(mode === 'reschedule' ? session : null)
  );
  const [timezone, setTimezone] = useState<string>(initialTz);
  const [format, setFormat] = useState<(typeof SESSION_FORMATS)[number]>(() =>
    resolveInitialFormat(collaboration, mode === 'reschedule' ? session : null)
  );
  const [locationOrLink, setLocationOrLink] = useState<string>(() =>
    mode === 'reschedule' ? (session?.locationOrLink ?? '') : ''
  );
  const [rescheduleNote, setRescheduleNote] = useState<string>('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const timezoneOptions = useMemo(
    () => getTimezoneOptions([timezone, session?.timezone]),
    [session?.timezone, timezone]
  );

  const computedRange = useMemo(() => {
    if (!date || !startTime || !timezone) return null;
    try {
      const startIso = zonedDateTimeToIso(date, startTime, timezone);
      const startMs = Date.parse(startIso);
      if (Number.isNaN(startMs)) return null;
      const endIso = new Date(startMs + durationMinutes * 60_000).toISOString();
      return {
        startIso,
        endIso,
        selectedPreview: formatSessionRange(startIso, endIso, timezone),
        localPreview:
          timezone !== browserTimezone
            ? formatSessionRange(startIso, endIso, browserTimezone)
            : null,
      };
    } catch {
      return null;
    }
  }, [browserTimezone, date, durationMinutes, startTime, timezone]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setValidationError(null);

    if (mode === 'create' && !title.trim()) {
      setValidationError('Please provide a session title.');
      return;
    }

    if (!date || !startTime) {
      setValidationError('Please select a date and start time.');
      return;
    }

    let startAt: string;
    let endAt: string;
    try {
      startAt = zonedDateTimeToIso(date, startTime, timezone);
      const startMs = Date.parse(startAt);
      if (Number.isNaN(startMs)) {
        setValidationError('Invalid date or start time.');
        return;
      }
      endAt = new Date(startMs + durationMinutes * 60_000).toISOString();
    } catch {
      setValidationError('Unable to resolve the selected date, time, and timezone.');
      return;
    }

    if (Date.parse(endAt) <= Date.parse(startAt)) {
      setValidationError('Session end time must be after start time.');
      return;
    }

    if (mode === 'create') {
      await onSubmitCreate({
        title: title.trim(),
        subjectTopic: subjectTopic.trim() || undefined,
        description: description.trim() || undefined,
        startAt,
        endAt,
        timezone,
        format,
        locationOrLink: locationOrLink.trim() || undefined,
      });
    } else if (session) {
      await onSubmitReschedule(session.id, {
        action: 'Reschedule',
        startAt,
        endAt,
        timezone,
        locationOrLink: locationOrLink.trim() || undefined,
        note: rescheduleNote.trim() || undefined,
      });
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={mode === 'create' ? 'Propose Study Session' : 'Request Rescheduling'}
      subtitle={
        mode === 'create'
          ? `With ${collaboration.peerDisplayName}${collaboration.subjectName ? ` · ${collaboration.subjectName}` : ''}`
          : session
            ? `Current: ${session.title}`
            : undefined
      }
      maxWidth="lg"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-sm font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] disabled:opacity-60 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="session-scheduler-form"
            disabled={isSubmitting}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <CalendarClock className="h-4 w-4" aria-hidden="true" />
            )}
            <span>
              {mode === 'create' ? 'Send Session Proposal' : 'Submit Reschedule'}
            </span>
          </button>
        </>
      }
    >
      <form
        id="session-scheduler-form"
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-4"
      >
        {validationError && (
          <div
            role="alert"
            className="rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)]/70 px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]"
          >
            {validationError}
          </div>
        )}

        {mode === 'create' && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="session-title"
                  className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                >
                  Session Title <span className="text-[var(--color-error)]">*</span>
                </label>
                <input
                  id="session-title"
                  type="text"
                  required
                  maxLength={150}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., B-Trees & Indexing Walkthrough"
                  className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                />
              </div>

              <div>
                <label
                  htmlFor="session-topic"
                  className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
                >
                  Subject / Topic Focus
                </label>
                <input
                  id="session-topic"
                  type="text"
                  maxLength={150}
                  value={subjectTopic}
                  onChange={(e) => setSubjectTopic(e.target.value)}
                  placeholder="e.g., Normalization, Joins"
                  className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="session-description"
                className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
              >
                Session Agenda / Notes (optional)
              </label>
              <textarea
                id="session-description"
                rows={2}
                maxLength={1000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Outline what you would like to cover together..."
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>
          </>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label
              htmlFor="session-date"
              className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
            >
              Date <span className="text-[var(--color-error)]">*</span>
            </label>
            <input
              id="session-date"
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            />
          </div>

          <div>
            <label
              htmlFor="session-start-time"
              className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
            >
              Start Time <span className="text-[var(--color-error)]">*</span>
            </label>
            <input
              id="session-start-time"
              type="time"
              required
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            />
          </div>

          <div>
            <label
              htmlFor="session-duration"
              className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
            >
              Duration
            </label>
            <select
              id="session-duration"
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              {DURATION_OPTIONS.map((mins) => (
                <option key={mins} value={mins}>
                  {mins} minutes
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="session-timezone"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--color-text-primary)]"
            >
              <Globe className="h-3.5 w-3.5 text-[var(--color-info)]" aria-hidden="true" />
              <span>Timezone (IANA)</span>
            </label>
            <select
              id="session-timezone"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              {timezoneOptions.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>

          {mode === 'create' ? (
            <div>
              <label
                htmlFor="session-format"
                className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
              >
                Learning Format
              </label>
              <select
                id="session-format"
                value={format}
                onChange={(e) =>
                  setFormat(e.target.value as (typeof SESSION_FORMATS)[number])
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                {SESSION_FORMATS.map((fmt) => (
                  <option key={fmt} value={fmt}>
                    {fmt}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div>
              <label
                htmlFor="session-location"
                className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--color-text-primary)]"
              >
                <MapPin className="h-3.5 w-3.5 text-[var(--color-info)]" aria-hidden="true" />
                <span>Location or Meeting Link (optional)</span>
              </label>
              <input
                id="session-location"
                type="text"
                maxLength={500}
                value={locationOrLink}
                onChange={(e) => setLocationOrLink(e.target.value)}
                placeholder="e.g., Library Room 204 or your meeting URL"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>
          )}
        </div>

        {mode === 'create' && (
          <div>
            <label
              htmlFor="session-location-create"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--color-text-primary)]"
            >
              <MapPin className="h-3.5 w-3.5 text-[var(--color-info)]" aria-hidden="true" />
              <span>Location or Meeting Link (optional)</span>
            </label>
            <input
              id="session-location-create"
              type="text"
              maxLength={500}
              value={locationOrLink}
              onChange={(e) => setLocationOrLink(e.target.value)}
              placeholder="Enter campus room or paste your own meeting link (leave blank if deciding later)"
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            />
          </div>
        )}

        {mode === 'reschedule' && (
          <div>
            <label
              htmlFor="session-reschedule-note"
              className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
            >
              Reason / Note for Rescheduling (optional)
            </label>
            <textarea
              id="session-reschedule-note"
              rows={2}
              maxLength={1000}
              value={rescheduleNote}
              onChange={(e) => setRescheduleNote(e.target.value)}
              placeholder="Share why you are proposing a new time..."
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            />
          </div>
        )}

        {computedRange && (
          <div className="rounded-[var(--radius-input)] border border-[var(--color-primary)]/40 bg-[var(--color-primary-container)] px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--color-on-primary-container)]">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                Scheduled window ({timezone}): {computedRange.selectedPreview.dateLabel} ·{' '}
                {computedRange.selectedPreview.timeRangeLabel} ({computedRange.selectedPreview.tzShort})
              </span>
            </div>
            {computedRange.localPreview && (
              <p className="mt-1 text-[11px] text-[var(--color-text-secondary)]">
                In your browser timezone ({browserTimezone}):{' '}
                {computedRange.localPreview.dateLabel} ·{' '}
                {computedRange.localPreview.timeRangeLabel} ({computedRange.localPreview.tzShort})
              </p>
            )}
          </div>
        )}
      </form>
    </Modal>
  );
}
