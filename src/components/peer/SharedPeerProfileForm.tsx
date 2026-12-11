import { useEffect, useState, type FormEvent } from 'react';
import {
  BookOpen,
  Check,
  GraduationCap,
  Loader2,
  Plus,
  Trash2,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import type {
  KnowledgeLevel,
  PeerAvailabilitySlot,
  PeerConnectProfile,
  StructuredLearnTopic,
  SubjectItem,
  TeachTopicEntry,
  UpsertPeerProfilePayload,
} from '../../types';
import {
  COMMON_TIMEZONES,
  DAY_NAMES,
  KNOWLEDGE_LEVELS,
  LEARNING_FORMATS,
  LEARNING_GOALS,
  LEARNING_METHODS,
  addUniqueTokens,
  formatSlotLabel,
  parseTopicTokens,
  timeInputToMinutes,
  toggleStringInList,
} from './peerUtils';
import { SubjectTopicSelector } from './SubjectTopicSelector';
import { useSubjectTopicsCatalog } from './useSubjectTopicsCatalog';
import { getBrowserTimezone } from './timezoneUtils';

interface EditableTeachTopicRow {
  localId: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  topicIds: string[];
  topics: string[];
  maxTeachLevel: KnowledgeLevel;
  goals: string[];
}

interface EditableLearnTopicRow {
  localId: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  topicIds: string[];
  topics: string[];
}

function matchSubject(
  entry: { subjectId?: string; subjectCode?: string; subjectName: string },
  subjects: SubjectItem[]
): SubjectItem | undefined {
  return subjects.find(
    (s) =>
      (entry.subjectId && s.id === entry.subjectId) ||
      (entry.subjectCode &&
        s.code.toLowerCase() === entry.subjectCode.toLowerCase()) ||
      s.name.toLowerCase() === entry.subjectName.toLowerCase()
  );
}

function toEditableTeachRows(
  entries: TeachTopicEntry[],
  subjects: SubjectItem[]
): EditableTeachTopicRow[] {
  return entries.map((entry, idx) => {
    const matched = matchSubject(entry, subjects);
    return {
      localId: `teach-${idx}-${entry.subjectId ?? entry.subjectName}`,
      subjectId: matched?.id ?? entry.subjectId ?? '',
      subjectCode: matched?.code ?? entry.subjectCode ?? '',
      subjectName: matched?.name ?? entry.subjectName,
      topicIds: entry.topicIds ?? [],
      topics: entry.topics ?? [],
      maxTeachLevel: entry.maxTeachLevel ?? 'Intermediate',
      goals:
        entry.goals && entry.goals.length > 0
          ? entry.goals
          : ['Conceptual understanding'],
    };
  });
}

function toEditableLearnRows(
  entries: StructuredLearnTopic[] | undefined,
  subjects: SubjectItem[]
): EditableLearnTopicRow[] {
  if (!entries || entries.length === 0) return [];
  return entries.map((entry, idx) => {
    const matched = matchSubject(entry, subjects);
    return {
      localId: `learn-${idx}-${entry.subjectId ?? entry.subjectName}`,
      subjectId: matched?.id ?? entry.subjectId ?? '',
      subjectCode: matched?.code ?? entry.subjectCode ?? '',
      subjectName: matched?.name ?? entry.subjectName,
      topicIds: entry.topicIds ?? [],
      topics: entry.topics ?? [],
    };
  });
}

export interface SharedPeerProfileFormProps {
  profile: PeerConnectProfile | null;
  orderedSubjects: SubjectItem[];
  isSandboxMode: boolean;
  mode?: 'connect' | 'teach';
  onProfileSaved: (updated: PeerConnectProfile) => void;
  onNotify: (
    message: string,
    type: 'success' | 'error' | 'info' | 'warning'
  ) => void;
}

/**
 * Shared Peer Profile form reused in both Smart Peer Connect (/student/peer-connect)
 * and Peer-to-Teach (/student/tutoring), backed by the single PUT /api/v1/peer/profile endpoint.
 */
export function SharedPeerProfileForm({
  profile,
  orderedSubjects,
  isSandboxMode,
  mode = 'connect',
  onProfileSaved,
  onNotify,
}: SharedPeerProfileFormProps) {
  const { topicsBySubject, loadingSubjectId, ensureSubjectTopics } =
    useSubjectTopicsCatalog(isSandboxMode);

  const [discoverable, setDiscoverable] = useState(
    () => profile?.discoverable ?? true
  );
  const [isAvailable, setIsAvailable] = useState(
    () => profile?.isAvailable ?? true
  );
  const [learningIntro, setLearningIntro] = useState(
    () => profile?.learningIntro ?? ''
  );
  const [hourlyNote, setHourlyNote] = useState(
    () => profile?.hourlyNote ?? ''
  );
  const [knowledgeLevel, setKnowledgeLevel] = useState<KnowledgeLevel>(
    () => profile?.currentKnowledgeLevel ?? 'Intermediate'
  );

  const [teachRows, setTeachRows] = useState<EditableTeachTopicRow[]>(() =>
    toEditableTeachRows(profile?.teachTopics ?? [], orderedSubjects)
  );
  const [learnRows, setLearnRows] = useState<EditableLearnTopicRow[]>(() =>
    toEditableLearnRows(profile?.learnTopicsStructured, orderedSubjects)
  );
  const [extraLearnTopics, setExtraLearnTopics] = useState<string[]>(() => {
    const structuredNames = new Set(
      (profile?.learnTopicsStructured ?? []).flatMap((item) =>
        item.topics.map((t) => t.toLowerCase())
      )
    );
    return (profile?.learnTopics ?? []).filter(
      (t) => !structuredNames.has(t.toLowerCase())
    );
  });
  const [learnDraft, setLearnDraft] = useState('');

  const [methods, setMethods] = useState<string[]>(
    () => profile?.preferredLearningMethods ?? []
  );
  const [languages, setLanguages] = useState<string[]>(() =>
    profile?.languages && profile.languages.length > 0
      ? profile.languages
      : ['English']
  );
  const [langDraft, setLangDraft] = useState('');
  const [formats, setFormats] = useState<string[]>(() =>
    profile?.preferredFormats && profile.preferredFormats.length > 0
      ? profile.preferredFormats
      : ['Online']
  );

  const [limitCapacity, setLimitCapacity] = useState<boolean>(
    () =>
      profile?.maxActiveCollaborations !== null &&
      profile?.maxActiveCollaborations !== undefined
  );
  const [maxCollaborationsInput, setMaxCollaborationsInput] = useState<string>(
    () =>
      profile?.maxActiveCollaborations != null
        ? String(profile.maxActiveCollaborations)
        : '5'
  );

  const [slots, setSlots] = useState<PeerAvailabilitySlot[]>(
    () => profile?.availabilitySlots ?? []
  );
  const [newSlotDay, setNewSlotDay] = useState<number>(1);
  const [newSlotStart, setNewSlotStart] = useState<string>('18:00');
  const [newSlotEnd, setNewSlotEnd] = useState<string>('20:00');
  const [newSlotTimezone, setNewSlotTimezone] = useState<string>(() =>
    getBrowserTimezone()
  );

  const [isSaving, setIsSaving] = useState(false);

  // Preload catalog topics for subjects already in the profile
  useEffect(() => {
    const subjectIds = new Set<string>();
    for (const row of teachRows) {
      if (row.subjectId) subjectIds.add(row.subjectId);
    }
    for (const row of learnRows) {
      if (row.subjectId) subjectIds.add(row.subjectId);
    }
    for (const id of subjectIds) {
      void ensureSubjectTopics(id);
    }
  }, [ensureSubjectTopics, learnRows, teachRows]);

  const handleAddTeachRow = () => {
    const defaultSubj = orderedSubjects[0];
    if (defaultSubj) {
      void ensureSubjectTopics(defaultSubj.id);
    }
    setTeachRows((prev) => [
      ...prev,
      {
        localId: `teach-${Date.now()}-${prev.length}`,
        subjectId: defaultSubj?.id ?? '',
        subjectCode: defaultSubj?.code ?? '',
        subjectName: defaultSubj?.name ?? '',
        topicIds: [],
        topics: [],
        maxTeachLevel: 'Intermediate',
        goals: ['Conceptual understanding'],
      },
    ]);
  };

  const handleUpdateTeachRowSubject = (localId: string, subjectId: string) => {
    const subj = orderedSubjects.find((s) => s.id === subjectId);
    if (subjectId) {
      void ensureSubjectTopics(subjectId);
    }
    setTeachRows((prev) =>
      prev.map((row) =>
        row.localId === localId
          ? {
              ...row,
              subjectId: subj?.id ?? subjectId,
              subjectCode: subj?.code ?? '',
              subjectName: subj?.name ?? '',
              topicIds: [],
            }
          : row
      )
    );
  };

  const handleAddLearnRow = () => {
    const defaultSubj = orderedSubjects[0];
    if (defaultSubj) {
      void ensureSubjectTopics(defaultSubj.id);
    }
    setLearnRows((prev) => [
      ...prev,
      {
        localId: `learn-${Date.now()}-${prev.length}`,
        subjectId: defaultSubj?.id ?? '',
        subjectCode: defaultSubj?.code ?? '',
        subjectName: defaultSubj?.name ?? '',
        topicIds: [],
        topics: [],
      },
    ]);
  };

  const handleUpdateLearnRowSubject = (localId: string, subjectId: string) => {
    const subj = orderedSubjects.find((s) => s.id === subjectId);
    if (subjectId) {
      void ensureSubjectTopics(subjectId);
    }
    setLearnRows((prev) =>
      prev.map((row) =>
        row.localId === localId
          ? {
              ...row,
              subjectId: subj?.id ?? subjectId,
              subjectCode: subj?.code ?? '',
              subjectName: subj?.name ?? '',
              topicIds: [],
            }
          : row
      )
    );
  };

  const handleAddAvailabilitySlot = () => {
    const startMinute = timeInputToMinutes(newSlotStart);
    const endMinute = timeInputToMinutes(newSlotEnd);
    if (endMinute <= startMinute) {
      onNotify('End time must be after start time.', 'warning');
      return;
    }
    const tz = newSlotTimezone.trim() || 'Asia/Kolkata';
    setSlots((prev) => [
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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    let maxActiveCollaborations: number | null = null;
    if (limitCapacity) {
      const parsed = Number(maxCollaborationsInput);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50) {
        onNotify(
          'Maximum active collaborations must be a whole number between 1 and 50 (or uncheck to leave unrestricted).',
          'warning'
        );
        return;
      }
      maxActiveCollaborations = parsed;
    }

    const teachTopics: TeachTopicEntry[] = teachRows
      .filter((row) => row.subjectName.trim().length > 0)
      .map((row) => ({
        subjectId: row.subjectId || undefined,
        subjectCode: row.subjectCode || undefined,
        subjectName: row.subjectName.trim(),
        topicIds: row.topicIds.length > 0 ? row.topicIds : undefined,
        topics: row.topics,
        maxTeachLevel: row.maxTeachLevel,
        goals: row.goals,
      }));

    const learnTopicsStructured: StructuredLearnTopic[] = learnRows
      .filter(
        (row) => row.subjectName.trim().length > 0 && row.topics.length > 0
      )
      .map((row) => ({
        subjectId: row.subjectId || undefined,
        subjectCode: row.subjectCode || undefined,
        subjectName: row.subjectName.trim(),
        topicIds: row.topicIds.length > 0 ? row.topicIds : undefined,
        topics: row.topics,
      }));

    const flushedExtraLearn = addUniqueTokens(
      extraLearnTopics,
      parseTopicTokens(learnDraft)
    );
    if (learnDraft.trim()) {
      setExtraLearnTopics(flushedExtraLearn);
      setLearnDraft('');
    }

    const combinedLearnTopics = addUniqueTokens(
      learnTopicsStructured.flatMap((row) => row.topics),
      flushedExtraLearn
    );

    const finalLanguages = addUniqueTokens(
      languages,
      parseTopicTokens(langDraft)
    );
    if (langDraft.trim()) {
      setLanguages(finalLanguages);
      setLangDraft('');
    }

    const payload: UpsertPeerProfilePayload = {
      discoverable,
      isAvailable,
      learningIntro: learningIntro.trim(),
      hourlyNote: hourlyNote.trim() || undefined,
      teachTopics,
      learnTopics: combinedLearnTopics,
      learnTopicsStructured,
      currentKnowledgeLevel: knowledgeLevel,
      preferredLearningMethods: methods,
      languages: finalLanguages.length > 0 ? finalLanguages : ['English'],
      preferredFormats: formats.length > 0 ? formats : ['Online'],
      availabilitySlots: slots,
      maxActiveCollaborations,
    };

    if (isSandboxMode) {
      const localUpdated: PeerConnectProfile = {
        ...(profile ?? {
          userId: 'sandbox-user',
          discoverable,
          learningIntro: '',
          teachTopics: [],
          learnTopics: [],
          currentKnowledgeLevel: knowledgeLevel,
          preferredLearningMethods: [],
          languages: ['English'],
          preferredFormats: ['Online'],
          availabilitySlots: [],
        }),
        ...payload,
        updatedAt: new Date().toISOString(),
      };
      onProfileSaved(localUpdated);
      onNotify(
        'Shared peer profile updated locally (connect backend API to persist to Neon).',
        'info'
      );
      return;
    }

    setIsSaving(true);
    try {
      const updated = await apiClient.updatePeerProfile(payload);
      onProfileSaved(updated);
      onNotify(
        'Shared peer profile saved! Changes apply to both Smart Peer Connect and Peer-to-Teach.',
        'success'
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Unable to save shared peer profile.',
        'error'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Shared Profile Sync Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[var(--color-primary)]/40 bg-[linear-gradient(135deg,rgba(154,208,255,0.16),rgba(199,210,254,0.24))] px-5 py-3.5">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary)] text-[var(--color-on-primary)]">
            <Users className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="text-sm font-semibold text-[var(--color-text-primary)]">
              Unified Peer Profile ({mode === 'teach' ? 'Peer-to-Teach & Peer Connect' : 'Smart Peer Connect & Peer-to-Teach'})
            </p>
            <p className="text-xs text-[var(--color-text-muted)]">
              One shared profile powers your availability, teachable subjects, learning topics, and discovery across both experiences.
            </p>
          </div>
        </div>
        {profile?.activeCollaborationsCount !== undefined && (
          <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1 text-xs font-semibold tabular-nums text-[var(--color-text-primary)]">
            Active collaborations: {profile.activeCollaborationsCount}
            {limitCapacity && maxCollaborationsInput
              ? ` / ${maxCollaborationsInput}`
              : ' (Unrestricted)'}
          </span>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Column: Discovery, Intro, Learning Topics, Methods, Formats, Languages, Capacity */}
        <section className="space-y-5 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] sm:p-6 lg:col-span-6">
          <div className="flex items-center gap-2.5 border-b border-[var(--color-border)] pb-3">
            <UserCog
              className="h-5 w-5 text-[var(--color-info)]"
              aria-hidden="true"
            />
            <div>
              <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                Discovery, Capacity &amp; Learning Preferences
              </h2>
              <p className="text-xs text-[var(--color-text-muted)]">
                Control visibility, collaboration limits, and how peers match with you.
              </p>
            </div>
          </div>

          {/* Discovery & Teaching Availability Toggles */}
          <div className="space-y-2.5">
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-[var(--color-text-primary)]">
                  Discoverable by Peers
                </p>
                <p className="text-xs text-[var(--color-text-muted)]">
                  Opt in so classmates can find you when your topics and schedules align.
                </p>
              </div>
              <input
                type="checkbox"
                checked={discoverable}
                onChange={(e) => setDiscoverable(e.target.checked)}
                className="h-4 w-4 rounded accent-[var(--color-accent)]"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-[var(--color-text-primary)]">
                  Open to Teaching / Mentoring Peers
                </p>
                <p className="text-xs text-[var(--color-text-muted)]">
                  Include my teaching profile &amp; topics in Peer-to-Teach recommendations.
                </p>
              </div>
              <input
                type="checkbox"
                checked={isAvailable}
                onChange={(e) => setIsAvailable(e.target.checked)}
                className="h-4 w-4 rounded accent-[var(--color-primary)]"
              />
            </label>
          </div>

          {/* Learning Intro */}
          <div>
            <label
              htmlFor="shared-profile-intro"
              className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
            >
              Learning &amp; Collaboration Intro
            </label>
            <textarea
              id="shared-profile-intro"
              rows={3}
              value={learningIntro}
              onChange={(e) => setLearningIntro(e.target.value)}
              placeholder="Introduce your study strengths, how you explain concepts, and what you're focusing on..."
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            />
          </div>

          {/* Teaching Note / Hourly Expertise Note */}
          <div>
            <label
              htmlFor="shared-profile-hourly-note"
              className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
            >
              Teaching Session / Expertise Note
            </label>
            <input
              id="shared-profile-hourly-note"
              type="text"
              value={hourlyNote}
              onChange={(e) => setHourlyNote(e.target.value)}
              placeholder="e.g. Free peer support — 45–60 min structured walkthroughs & doubt clearing"
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            />
          </div>

          {/* Optional Max Active Collaborations Capacity */}
          <div className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3.5">
            <label className="flex cursor-pointer items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[var(--color-text-primary)]">
                  Limit Maximum Active Collaborations
                </p>
                <p className="text-[11px] text-[var(--color-text-muted)]">
                  Leave unchecked for unrestricted capacity. When set (1–50), new recommendations pause once reached.
                </p>
              </div>
              <input
                type="checkbox"
                checked={limitCapacity}
                onChange={(e) => setLimitCapacity(e.target.checked)}
                className="h-4 w-4 rounded accent-[var(--color-primary)]"
              />
            </label>

            {limitCapacity && (
              <div className="mt-3 flex items-center gap-3 border-t border-[var(--color-border)] pt-3">
                <label
                  htmlFor="shared-profile-max-collabs"
                  className="text-xs font-medium text-[var(--color-text-secondary)]"
                >
                  Max concurrent collaborations (1–50):
                </label>
                <input
                  id="shared-profile-max-collabs"
                  type="number"
                  min={1}
                  max={50}
                  value={maxCollaborationsInput}
                  onChange={(e) => setMaxCollaborationsInput(e.target.value)}
                  className="w-24 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-sm tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                />
              </div>
            )}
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
                  onClick={() => setKnowledgeLevel(level)}
                  aria-pressed={knowledgeLevel === level}
                  className={`rounded-[var(--radius-input)] border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    knowledgeLevel === level
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                      : 'border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-container)]'
                  }`}
                >
                  {level}
                </button>
              ))}
            </div>
          </div>

          {/* Structured Topics I Want to Learn */}
          <div className="space-y-3 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)]/50 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <BookOpen className="h-4 w-4 text-[var(--color-info)]" aria-hidden="true" />
                <span className="text-xs font-semibold text-[var(--color-text-primary)]">
                  Subjects &amp; Topics I Want to Learn
                </span>
              </div>
              <button
                type="button"
                disabled={orderedSubjects.length === 0}
                onClick={handleAddLearnRow}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--color-secondary-container)] px-3 py-1 text-[11px] font-semibold text-[var(--color-on-secondary-container)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                <span>Add Subject</span>
              </button>
            </div>

            {learnRows.map((row) => (
              <div
                key={row.localId}
                className="space-y-2.5 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1">
                    <label className="mb-1 block text-[11px] font-semibold text-[var(--color-text-muted)]">
                      Academic Subject
                    </label>
                    <select
                      value={row.subjectId}
                      onChange={(e) =>
                        handleUpdateLearnRowSubject(row.localId, e.target.value)
                      }
                      className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-1.5 text-xs text-[var(--color-text-primary)]"
                    >
                      {orderedSubjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.code} — {s.name} (Sem {s.semesterNumber})
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    aria-label="Remove learn subject entry"
                    onClick={() =>
                      setLearnRows((prev) =>
                        prev.filter((r) => r.localId !== row.localId)
                      )
                    }
                    className="mt-5 inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--color-error)] hover:bg-[var(--color-error-container)] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <SubjectTopicSelector
                  compact
                  subjectId={row.subjectId}
                  availableCatalogTopics={
                    row.subjectId ? (topicsBySubject[row.subjectId] ?? []) : []
                  }
                  loadingCatalogTopics={
                    Boolean(row.subjectId) && loadingSubjectId === row.subjectId
                  }
                  selectedTopicIds={row.topicIds}
                  selectedTopics={row.topics}
                  onChange={(nextIds, nextTopics) =>
                    setLearnRows((prev) =>
                      prev.map((r) =>
                        r.localId === row.localId
                          ? { ...r, topicIds: nextIds, topics: nextTopics }
                          : r
                      )
                    )
                  }
                  placeholder="Add topic to learn (e.g. Dynamic Programming)"
                />
              </div>
            ))}

            {/* Additional Freeform Learn Topics */}
            <div>
              <label
                htmlFor="shared-profile-learn"
                className="mb-1 block text-[11px] font-semibold text-[var(--color-text-muted)]"
              >
                Additional General Topics to Learn
              </label>
              <div className="flex gap-2">
                <input
                  id="shared-profile-learn"
                  type="text"
                  value={learnDraft}
                  onChange={(e) => setLearnDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      const tokens = parseTopicTokens(learnDraft);
                      if (tokens.length > 0) {
                        setExtraLearnTopics((prev) =>
                          addUniqueTokens(prev, tokens)
                        );
                        setLearnDraft('');
                      }
                    }
                  }}
                  placeholder="Add topic (e.g. Graph Algorithms) + Enter"
                  className="flex-1 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const tokens = parseTopicTokens(learnDraft);
                    if (tokens.length > 0) {
                      setExtraLearnTopics((prev) =>
                        addUniqueTokens(prev, tokens)
                      );
                      setLearnDraft('');
                    }
                  }}
                  className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] cursor-pointer"
                >
                  Add
                </button>
              </div>
              {extraLearnTopics.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {extraLearnTopics.map((topic) => (
                    <span
                      key={topic}
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--color-secondary)]/55 bg-[var(--color-secondary-container)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-on-secondary-container)]"
                    >
                      <span>{topic}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${topic}`}
                        onClick={() =>
                          setExtraLearnTopics((prev) =>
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
          </div>

          {/* Preferred Learning Methods */}
          <div>
            <span className="mb-2 block text-xs font-semibold text-[var(--color-text-primary)]">
              Preferred Learning &amp; Teaching Methods
            </span>
            <div className="flex flex-wrap gap-2">
              {LEARNING_METHODS.map((method) => {
                const checked = methods.includes(method);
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
                        setMethods((prev) => toggleStringInList(prev, method))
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
                const checked = formats.includes(fmt);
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
                        setFormats((prev) => toggleStringInList(prev, fmt))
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
              htmlFor="shared-profile-langs"
              className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
            >
              Languages
            </label>
            <div className="flex gap-2">
              <input
                id="shared-profile-langs"
                type="text"
                value={langDraft}
                onChange={(e) => setLangDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    const tokens = parseTopicTokens(langDraft);
                    if (tokens.length > 0) {
                      setLanguages((prev) => addUniqueTokens(prev, tokens));
                      setLangDraft('');
                    }
                  }
                }}
                placeholder="Add language (e.g. Hindi, English)"
                className="flex-1 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
              <button
                type="button"
                onClick={() => {
                  const tokens = parseTopicTokens(langDraft);
                  if (tokens.length > 0) {
                    setLanguages((prev) => addUniqueTokens(prev, tokens));
                    setLangDraft('');
                  }
                }}
                className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] cursor-pointer"
              >
                Add
              </button>
            </div>
            {languages.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {languages.map((lang) => (
                  <span
                    key={lang}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--color-text-primary)]"
                  >
                    <span>{lang}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${lang}`}
                      onClick={() =>
                        setLanguages((prev) => prev.filter((l) => l !== lang))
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
        </section>

        {/* Right Column: Structured Teach Topics + Weekly Availability Slots */}
        <section className="space-y-6 lg:col-span-6">
          {/* Teach Topics Editor */}
          <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] pb-3">
              <div className="flex items-center gap-2">
                <GraduationCap
                  className="h-5 w-5 text-[var(--color-primary)]"
                  aria-hidden="true"
                />
                <div>
                  <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                    Subjects &amp; Topics I Can Teach
                  </h2>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Used for Peer-to-Teach, Smart Peer Connect, and reciprocal matching.
                  </p>
                </div>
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

            {teachRows.length === 0 ? (
              <div className="rounded-[var(--radius-input)] border border-dashed border-[var(--color-border-strong)] bg-[var(--color-bg-subtle)] p-4 text-center text-xs text-[var(--color-text-muted)]">
                No teach subjects added yet. Click &ldquo;Add Subject&rdquo; to
                declare structured subjects &amp; topics you can help peers with.
              </div>
            ) : (
              <div className="space-y-4">
                {teachRows.map((row) => (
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
                              {s.code} — {s.name} (Sem {s.semesterNumber})
                            </option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="button"
                        aria-label="Remove teach subject entry"
                        onClick={() =>
                          setTeachRows((prev) =>
                            prev.filter((r) => r.localId !== row.localId)
                          )
                        }
                        className="mt-5 inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--color-error)] hover:bg-[var(--color-error-container)] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>

                    <SubjectTopicSelector
                      compact
                      label="Topics Covered"
                      subjectId={row.subjectId}
                      availableCatalogTopics={
                        row.subjectId ? (topicsBySubject[row.subjectId] ?? []) : []
                      }
                      loadingCatalogTopics={
                        Boolean(row.subjectId) &&
                        loadingSubjectId === row.subjectId
                      }
                      selectedTopicIds={row.topicIds}
                      selectedTopics={row.topics}
                      onChange={(nextIds, nextTopics) =>
                        setTeachRows((prev) =>
                          prev.map((r) =>
                            r.localId === row.localId
                              ? { ...r, topicIds: nextIds, topics: nextTopics }
                              : r
                          )
                        )
                      }
                      placeholder="Add teachable topic (e.g. Trees, Normalization)"
                    />

                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[var(--color-text-muted)]">
                        Max Teaching Level
                      </label>
                      <select
                        value={row.maxTeachLevel}
                        onChange={(e) =>
                          setTeachRows((prev) =>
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
                                  setTeachRows((prev) =>
                                    prev.map((r) =>
                                      r.localId === row.localId
                                        ? {
                                            ...r,
                                            goals: checked
                                              ? r.goals.filter((g) => g !== goal)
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
                Weekly Recurring Availability Slots
              </h2>
              <p className="text-xs text-[var(--color-text-muted)]">
                Shared across Smart Peer Connect and Peer-to-Teach for timezone-aware overlap scoring.
              </p>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="shared-slot-day"
                  className="mb-1 block text-[11px] font-semibold text-[var(--color-text-muted)]"
                >
                  Day of Week
                </label>
                <select
                  id="shared-slot-day"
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
                  htmlFor="shared-slot-tz"
                  className="mb-1 block text-[11px] font-semibold text-[var(--color-text-muted)]"
                >
                  Timezone
                </label>
                <select
                  id="shared-slot-tz"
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
                  htmlFor="shared-slot-start"
                  className="mb-1 block text-[11px] font-semibold text-[var(--color-text-muted)]"
                >
                  Start Time
                </label>
                <input
                  id="shared-slot-start"
                  type="time"
                  value={newSlotStart}
                  onChange={(e) => setNewSlotStart(e.target.value)}
                  className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-xs text-[var(--color-text-primary)]"
                />
              </div>

              <div>
                <label
                  htmlFor="shared-slot-end"
                  className="mb-1 block text-[11px] font-semibold text-[var(--color-text-muted)]"
                >
                  End Time
                </label>
                <input
                  id="shared-slot-end"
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

            {slots.length > 0 && (
              <div className="mt-4 space-y-2">
                {slots.map((slot, index) => (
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
                        setSlots((prev) => prev.filter((_, i) => i !== index))
                      }
                      className="rounded-full p-1 text-[var(--color-error)] hover:bg-[var(--color-error-container)] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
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
          {profile?.completedCollaborations
            ? `Completed collaborations: ${profile.completedCollaborations} · Updates apply to both Smart Peer Connect & Peer-to-Teach.`
            : 'Saving updates your shared matching profile across Smart Peer Connect & Peer-to-Teach immediately.'}
        </p>

        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-6 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
        >
          {isSaving ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Check className="h-4 w-4" aria-hidden="true" />
          )}
          <span>Save Shared Peer Profile</span>
        </button>
      </div>
    </form>
  );
}
