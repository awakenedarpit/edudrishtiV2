import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  GraduationCap,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { EmptyState, LoadingState } from '../../components/ui';
import { awsEnvConfig } from '../../config/awsConfig';
import { useAppContext } from '../../context/AppContext';
import { apiClient } from '../../services/apiClient';
import type {
  TutorApplicationRecord,
  TutorApplicationStatus,
  TutorAssessmentQuestion,
  TutorAssessmentQuestionReview,
  TutorAssessmentResult,
  TutorAssessmentSession,
  TutorOnboardingProfile,
  TutorSubjectInput,
} from '../../types';

type OnboardingStep = 1 | 2 | 3 | 4;

const ACADEMIC_LEVEL_OPTIONS = [
  'High School',
  'Undergraduate',
  'Postgraduate',
  'Diploma / Polytechnic',
  'Competitive / Entrance Prep',
] as const;

const LANGUAGE_OPTIONS = [
  'English',
  'Hindi',
  'Telugu',
  'Tamil',
  'Kannada',
  'Marathi',
  'Bengali',
] as const;

const TUTORING_MODES = [
  { value: 'INDIVIDUAL', label: '1-on-1 Individual' },
  { value: 'GROUP', label: 'Small Group Pods' },
  { value: 'BOTH', label: 'Both Individual & Group' },
] as const;

const STATUS_META: Record<
  TutorApplicationStatus,
  {
    label: string;
    badgeClass: string;
    description: string;
  }
> = {
  PENDING_REVIEW: {
    label: 'Pending Admin Review',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
    description:
      'Your preferences and subject assessment have been submitted. An administrator will review your qualification and assessment results shortly.',
  },
  APPROVED: {
    label: 'Approved Tutor',
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    description:
      'Congratulations! Your tutor profile is approved and discoverable in Peer Tutoring.',
  },
  REJECTED: {
    label: 'Not Approved',
    badgeClass: 'bg-rose-100 text-rose-900 border-rose-300',
    description:
      'Your current application was not approved. Review the admin notes below for details.',
  },
  RETAKE_REQUIRED: {
    label: 'Retake Requested',
    badgeClass: 'bg-sky-100 text-sky-900 border-sky-300',
    description:
      'An administrator requested a fresh subject assessment before final approval. You can retake the assessment in Step 2.',
  },
};

function buildSandboxQuestions(
  subjectName: string,
  topics: string[],
  count: number
): TutorAssessmentQuestion[] {
  const safeTopics = topics.length > 0 ? topics : ['Core Concepts', 'Problem Solving', 'Applications'];
  return Array.from({ length: count }, (_, idx) => {
    const topic = safeTopics[idx % safeTopics.length];
    return {
      id: `sandbox-q-${idx + 1}`,
      questionIndex: idx,
      topic,
      difficulty: idx % 3 === 0 ? 'Foundational' : idx % 3 === 1 ? 'Intermediate' : 'Applied',
      questionText: `[${subjectName} · ${topic}] Question ${idx + 1}: Which approach best demonstrates mastery when teaching ${topic} to a peer?`,
      options: [
        `Start with the core intuition, verify assumptions, and walk through a concrete ${topic} example`,
        `Skip foundational definitions and memorize only final formulas`,
        `Avoid edge cases to keep explanations brief`,
        `Present unrelated derivations without connecting to ${subjectName}`,
      ],
    };
  });
}

function evaluateSandboxAssessment(
  session: TutorAssessmentSession,
  answers: Record<string, number>
): TutorAssessmentResult {
  const reviews: TutorAssessmentQuestionReview[] = session.questions.map((q) => {
    const selected = answers[q.id] ?? null;
    const correctIndex = 0;
    const isCorrect = selected === correctIndex;
    return {
      id: q.id,
      questionIndex: q.questionIndex,
      topic: q.topic,
      difficulty: q.difficulty,
      questionText: q.questionText,
      options: q.options,
      selectedOptionIndex: selected,
      correctOptionIndex: correctIndex,
      isCorrect,
      explanation: `Option A grounds ${q.topic} in clear intuition, verified assumptions, and a concrete worked example.`,
    };
  });

  const correctCount = reviews.filter((r) => r.isCorrect).length;
  const totalQuestions = reviews.length;
  const scorePercent = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;

  const topicMap = new Map<string, { total: number; correct: number }>();
  for (const r of reviews) {
    const entry = topicMap.get(r.topic) ?? { total: 0, correct: 0 };
    entry.total += 1;
    if (r.isCorrect) entry.correct += 1;
    topicMap.set(r.topic, entry);
  }

  const topicPerformance = Array.from(topicMap.entries()).map(([topic, stat]) => ({
    topic,
    totalQuestions: stat.total,
    correctCount: stat.correct,
    accuracyPercent: Math.round((stat.correct / stat.total) * 100),
    status: stat.correct / stat.total >= 0.7 ? 'Strong' : 'Needs Review',
  }));

  const passed = scorePercent >= 80;
  return {
    assessmentId: session.id,
    subjectName: session.subjectName,
    academicLevel: session.academicLevel,
    status: passed
      ? 'PASSED'
      : scorePercent >= 60
      ? 'NEEDS_FURTHER_ASSESSMENT'
      : 'NOT_PASSED',
    attemptNumber: session.attemptNumber,
    maxAttempts: session.maxAttempts ?? 3,
    totalQuestions,
    correctCount,
    scorePercent,
    passingScore: 80,
    passed,
    eligibleForReview: scorePercent >= 60,
    topicPerformance,
    questions: reviews,
    submittedAt: new Date().toISOString(),
  };
}

export function BecomeTutorPage() {
  const { currentUser, subjects: catalogSubjects, addToast } = useAppContext();
  const isSandbox = !awsEnvConfig.apiBaseUrl;

  const [activeStep, setActiveStep] = useState<OnboardingStep>(1);
  const [onboardingRoleMode, setOnboardingRoleMode] = useState<
    'STUDENT' | 'STUDENT_PLUS_TUTOR'
  >(() => {
    try {
      const saved = window.localStorage.getItem(
        'edudrishti:onboarding-role-mode'
      );
      return saved === 'STUDENT' ? 'STUDENT' : 'STUDENT_PLUS_TUTOR';
    } catch {
      return 'STUDENT_PLUS_TUTOR';
    }
  });
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Step 1: Preferences state
  const [selectedSubjects, setSelectedSubjects] = useState<TutorSubjectInput[]>([]);
  const [catalogSubjectPick, setCatalogSubjectPick] = useState('');
  const [customSubjectName, setCustomSubjectName] = useState('');
  const [topicInputs, setTopicInputs] = useState<Record<string, string>>({});
  const [academicLevels, setAcademicLevels] = useState<string[]>(['Undergraduate']);
  const [qualification, setQualification] = useState('');
  const [experience, setExperience] = useState('');
  const [preferredLanguages, setPreferredLanguages] = useState<string[]>(['English']);
  const [tutoringMode, setTutoringMode] = useState<string>('BOTH');
  const [bio, setBio] = useState('');
  const [savingPreferences, setSavingPreferences] = useState(false);

  // Step 2: Assessment generation & answering state
  const [assessSubjectName, setAssessSubjectName] = useState('');
  const [questionCount, setQuestionCount] = useState<number>(6);
  const [generatingAssessment, setGeneratingAssessment] = useState(false);
  const [activeAssessment, setActiveAssessment] = useState<TutorAssessmentSession | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [submittingAssessment, setSubmittingAssessment] = useState(false);

  // Step 3 & 4: Result & Application state
  const [latestResult, setLatestResult] = useState<TutorAssessmentResult | null>(null);
  const [application, setApplication] = useState<TutorApplicationRecord | null>(null);
  const [attemptsUsed, setAttemptsUsed] = useState<number>(0);
  const [maxAttempts, setMaxAttempts] = useState<number>(3);

  const availableCatalogSubjects = useMemo(() => {
    const names = Array.from(
      new Set(catalogSubjects.map((s) => s.name.trim()).filter(Boolean))
    );
    return names.sort((a, b) => a.localeCompare(b));
  }, [catalogSubjects]);

  const hydrateFromProfile = useCallback((profile: TutorOnboardingProfile) => {
    if (profile.qualification) setQualification(profile.qualification);
    if (profile.experience) setExperience(profile.experience);
    if (profile.academicLevels?.length) setAcademicLevels(profile.academicLevels);
    if (profile.preferredLanguages?.length) setPreferredLanguages(profile.preferredLanguages);
    if (profile.tutoringMode) setTutoringMode(profile.tutoringMode);
    if (profile.bio) setBio(profile.bio);
    if (profile.subjects?.length) {
      setSelectedSubjects(profile.subjects);
      const nextTopics: Record<string, string> = {};
      profile.subjects.forEach((s) => {
        nextTopics[s.subjectName] = (s.topics ?? []).join(', ');
      });
      setTopicInputs(nextTopics);
      setAssessSubjectName((prev) => prev || profile.subjects[0].subjectName);
    }
    setActiveAssessment(profile.activeAssessment ?? null);
    setLatestResult(profile.latestAssessment ?? null);
    setApplication(profile.application ?? null);
    setAttemptsUsed(profile.attemptsUsed ?? 0);
    setMaxAttempts(profile.maxAttempts ?? 3);

    if (profile.application) {
      setActiveStep(4);
    } else if (profile.latestAssessment) {
      setActiveStep(3);
    } else if (profile.activeAssessment) {
      setActiveStep(2);
    }
  }, []);

  const loadOnboarding = useCallback(async () => {
    setLoadingProfile(true);
    setProfileError(null);
    if (isSandbox) {
      setLoadingProfile(false);
      return;
    }
    try {
      const profile = await apiClient.getTutorOnboardingProfile();
      hydrateFromProfile(profile);
    } catch (err) {
      setProfileError(
        err instanceof Error
          ? err.message
          : 'Unable to load your tutor onboarding profile.'
      );
    } finally {
      setLoadingProfile(false);
    }
  }, [hydrateFromProfile, isSandbox]);

  useEffect(() => {
    void loadOnboarding();
  }, [loadOnboarding]);

  const addSubject = (rawName: string, subjectId?: string, subjectCode?: string) => {
    const trimmed = rawName.trim();
    if (!trimmed) return;
    if (
      selectedSubjects.some(
        (s) => s.subjectName.toLowerCase() === trimmed.toLowerCase()
      )
    ) {
      addToast(`"${trimmed}" is already added.`, 'info');
      return;
    }
    const nextSubject: TutorSubjectInput = {
      subjectId,
      subjectCode,
      subjectName: trimmed,
      topics: [],
      academicLevel: academicLevels[0] || 'Undergraduate',
    };
    setSelectedSubjects((prev) => [...prev, nextSubject]);
    setTopicInputs((prev) => ({ ...prev, [trimmed]: '' }));
    if (!assessSubjectName) {
      setAssessSubjectName(trimmed);
    }
  };

  const handleAddCatalogSubject = () => {
    if (!catalogSubjectPick) return;
    const match = catalogSubjects.find((s) => s.name === catalogSubjectPick);
    addSubject(catalogSubjectPick, match?.id, match?.code);
    setCatalogSubjectPick('');
  };

  const handleAddCustomSubject = () => {
    if (!customSubjectName.trim()) return;
    addSubject(customSubjectName);
    setCustomSubjectName('');
  };

  const removeSubject = (subjectName: string) => {
    setSelectedSubjects((prev) =>
      prev.filter((s) => s.subjectName !== subjectName)
    );
    setTopicInputs((prev) => {
      const copy = { ...prev };
      delete copy[subjectName];
      return copy;
    });
    if (assessSubjectName === subjectName) {
      const remaining = selectedSubjects.filter(
        (s) => s.subjectName !== subjectName
      );
      setAssessSubjectName(remaining[0]?.subjectName ?? '');
    }
  };

  const updateSubjectLevel = (subjectName: string, level: string) => {
    setSelectedSubjects((prev) =>
      prev.map((s) =>
        s.subjectName === subjectName ? { ...s, academicLevel: level } : s
      )
    );
  };

  const toggleItem = (list: string[], value: string, setter: (v: string[]) => void) => {
    if (list.includes(value)) {
      if (list.length === 1) return;
      setter(list.filter((item) => item !== value));
    } else {
      setter([...list, value]);
    }
  };

  const preparedSubjects: TutorSubjectInput[] = useMemo(
    () =>
      selectedSubjects.map((s) => {
        const rawTopics = topicInputs[s.subjectName] ?? '';
        const parsed = rawTopics
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean);
        return {
          ...s,
          topics: parsed.length > 0 ? parsed : ['Core Concepts'],
        };
      }),
    [selectedSubjects, topicInputs]
  );

  const handleSavePreferences = async (e: FormEvent) => {
    e.preventDefault();
    if (preparedSubjects.length === 0) {
      addToast('Please select at least one subject to teach.', 'error');
      return;
    }
    if (!qualification.trim()) {
      addToast('Please enter your current educational qualification.', 'error');
      return;
    }
    if (!experience.trim()) {
      addToast('Please summarize your teaching or peer-learning experience.', 'error');
      return;
    }

    setSavingPreferences(true);
    const payload = {
      qualification: qualification.trim(),
      experience: experience.trim(),
      academicLevels,
      preferredLanguages,
      tutoringMode,
      bio: bio.trim(),
      subjects: preparedSubjects,
    };

    if (isSandbox) {
      await new Promise((r) => setTimeout(r, 300));
      setSelectedSubjects(preparedSubjects);
      if (!assessSubjectName) {
        setAssessSubjectName(preparedSubjects[0].subjectName);
      }
      setSavingPreferences(false);
      addToast('Tutor preferences saved (Sandbox). Proceed to your assessment.', 'success');
      setActiveStep(2);
      return;
    }

    try {
      const updated = await apiClient.saveTutorPreferences(payload);
      hydrateFromProfile(updated);
      setActiveStep(2);
      addToast('Tutor preferences saved. Ready for subject assessment.', 'success');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to save tutor preferences.',
        'error'
      );
    } finally {
      setSavingPreferences(false);
    }
  };

  const handleGenerateAssessment = async () => {
    const targetSubject =
      preparedSubjects.find((s) => s.subjectName === assessSubjectName) ??
      preparedSubjects[0];
    if (!targetSubject) {
      addToast('Save at least one subject in Step 1 first.', 'error');
      setActiveStep(1);
      return;
    }

    setGeneratingAssessment(true);
    setAnswers({});

    if (isSandbox) {
      await new Promise((r) => setTimeout(r, 400));
      const nextAttempt = attemptsUsed + 1;
      const session: TutorAssessmentSession = {
        id: `sandbox-assess-${Date.now()}`,
        subjectName: targetSubject.subjectName,
        academicLevel: targetSubject.academicLevel,
        topics: targetSubject.topics,
        status: 'IN_PROGRESS',
        attemptNumber: nextAttempt,
        maxAttempts,
        totalQuestions: questionCount,
        questions: buildSandboxQuestions(
          targetSubject.subjectName,
          targetSubject.topics,
          questionCount
        ),
        createdAt: new Date().toISOString(),
      };
      setActiveAssessment(session);
      setGeneratingAssessment(false);
      return;
    }

    try {
      const session = await apiClient.generateTutorAssessment({
        subjectName: targetSubject.subjectName,
        subjectId: targetSubject.subjectId,
        topics: targetSubject.topics,
        academicLevel: targetSubject.academicLevel,
        questionCount,
      });
      setActiveAssessment(session);
      addToast(
        `Generated ${session.questions.length} assessment questions for ${session.subjectName}.`,
        'success'
      );
    } catch (err) {
      addToast(
        err instanceof Error
          ? err.message
          : 'Unable to generate qualification assessment.',
        'error'
      );
    } finally {
      setGeneratingAssessment(false);
    }
  };

  const handleSubmitAssessment = async () => {
    if (!activeAssessment) return;
    const unanswered = activeAssessment.questions.filter(
      (q) => answers[q.id] === undefined
    );
    if (unanswered.length > 0) {
      addToast(
        `Please answer all questions (${unanswered.length} remaining).`,
        'error'
      );
      return;
    }

    setSubmittingAssessment(true);
    const payload = {
      answers: activeAssessment.questions.map((q) => ({
        questionId: q.id,
        selectedOptionIndex: answers[q.id],
      })),
    };

    if (isSandbox) {
      await new Promise((r) => setTimeout(r, 400));
      const result = evaluateSandboxAssessment(activeAssessment, answers);
      setLatestResult(result);
      setAttemptsUsed((prev) => prev + 1);
      setActiveAssessment(null);
      setApplication({
        id: `sandbox-app-${currentUser.id}`,
        studentId: currentUser.id,
        studentName: currentUser.name,
        studentEmail: currentUser.email,
        branch: currentUser.branch,
        semester: currentUser.semester,
        qualification,
        experience,
        academicLevels,
        preferredLanguages,
        tutoringMode,
        bio,
        subjects: preparedSubjects,
        latestAssessmentId: result.assessmentId,
        latestScorePercent: result.scorePercent,
        assessmentSummary: {
          scorePercent: result.scorePercent,
          totalQuestions: result.totalQuestions,
          correctCount: result.correctCount,
          topicPerformance: result.topicPerformance,
          attemptNumber: result.attemptNumber,
          submittedAt: result.submittedAt,
        },
        approvalStatus: result.passed ? 'PENDING_REVIEW' : 'RETAKE_REQUIRED',
        isDiscoverable: false,
        createdAt: new Date().toISOString(),
      });
      setSubmittingAssessment(false);
      setActiveStep(3);
      return;
    }

    try {
      const result = await apiClient.submitTutorAssessment(
        activeAssessment.id,
        payload
      );
      setLatestResult(result);
      setActiveAssessment(null);
      setAttemptsUsed((prev) => prev + 1);
      const refreshedApp = await apiClient.getTutorApplication().catch(() => null);
      if (refreshedApp) setApplication(refreshedApp);
      setActiveStep(3);
      addToast('Assessment submitted! Review your evaluation summary.', 'success');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to submit assessment.',
        'error'
      );
    } finally {
      setSubmittingAssessment(false);
    }
  };

  const canRetake =
    attemptsUsed < maxAttempts ||
    application?.approvalStatus === 'RETAKE_REQUIRED';

  const steps: { num: OnboardingStep; title: string; subtitle: string }[] = [
    { num: 1, title: 'Tutor Preferences', subtitle: 'Subjects, topics & bio' },
    { num: 2, title: 'Assessment', subtitle: 'Dynamic MCQ check' },
    { num: 3, title: 'Evaluation', subtitle: 'Score & breakdown' },
    { num: 4, title: 'Status', subtitle: 'Admin verification' },
  ];

  if (loadingProfile) {
    return (
      <div className="space-y-6">
        <LoadingState count={3} variant="cards" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="rounded-[var(--radius-card-lg)] border border-[var(--color-border)] bg-gradient-hero p-6 shadow-[var(--shadow-card)]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)]/90 px-3 py-1 text-xs font-semibold text-[var(--color-text-secondary)]">
              <GraduationCap className="h-3.5 w-3.5 text-[#415A77]" />
              <span>Peer Tutor Onboarding</span>
              {isSandbox && (
                <span className="rounded-full bg-[#D4C4A8]/40 px-2 py-0.5 text-[10px]">
                  Sandbox
                </span>
              )}
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--color-text-primary)] sm:text-[28px]">
              Become a Verified EduDrishti Tutor
            </h1>
            <p className="max-w-2xl text-sm text-[var(--color-text-secondary)]">
              Share your subject strengths, complete a short dynamic subject
              assessment, and get verified by an administrator to mentor peers.
            </p>
          </div>
          <Link
            to="/student/tutoring"
            className="inline-flex items-center gap-1.5 self-start rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-surface-low)]"
          >
            Back to Peer Tutoring
          </Link>
        </div>
      </section>

      {profileError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-4 py-3 text-xs text-[var(--color-on-error-container)]">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{profileError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadOnboarding()}
            className="inline-flex items-center gap-1 rounded-full bg-[var(--color-bg-surface)] px-3 py-1 font-semibold text-[var(--color-text-primary)] cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" />
            Retry
          </button>
        </div>
      )}

      {/* Onboarding Role Mode Selector */}
      <section className="rounded-[var(--radius-card-lg)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-[var(--color-text-primary)]">
              Onboarding Role Mode
            </h2>
            <p className="text-xs text-[var(--color-text-muted)]">
              Choose how you want to participate on EduDrishti. Choosing{' '}
              <span className="font-semibold text-[var(--color-text-primary)]">
                Student + Tutor
              </span>{' '}
              requires completing and passing the subject qualification
              assessment (80–100%) before appearing as an assessment-passed
              tutor.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => {
              setOnboardingRoleMode('STUDENT');
              try {
                window.localStorage.setItem(
                  'edudrishti:onboarding-role-mode',
                  'STUDENT'
                );
              } catch {
                // ignore storage errors
              }
            }}
            className={`rounded-[var(--radius-card)] border p-4 text-left transition-all cursor-pointer ${
              onboardingRoleMode === 'STUDENT'
                ? 'border-[#0D1B2A] bg-[#F4F1DE]/70 shadow-[var(--shadow-xs)]'
                : 'border-[var(--color-border)] bg-[var(--color-surface-low)] hover:bg-[var(--color-bg-surface)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-[var(--color-text-primary)]">
                1. Student
              </span>
              {onboardingRoleMode === 'STUDENT' && (
                <span className="rounded-full bg-[#0D1B2A] px-2.5 py-0.5 text-[11px] font-semibold text-[#F4F1DE]">
                  Selected
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
              Learn with AI study tools, join peer study groups, and connect
              with approved tutors without taking a teaching assessment.
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setOnboardingRoleMode('STUDENT_PLUS_TUTOR');
              try {
                window.localStorage.setItem(
                  'edudrishti:onboarding-role-mode',
                  'STUDENT_PLUS_TUTOR'
                );
              } catch {
                // ignore storage errors
              }
            }}
            className={`rounded-[var(--radius-card)] border p-4 text-left transition-all cursor-pointer ${
              onboardingRoleMode === 'STUDENT_PLUS_TUTOR'
                ? 'border-[#0D1B2A] bg-[#F4F1DE]/70 shadow-[var(--shadow-xs)]'
                : 'border-[var(--color-border)] bg-[var(--color-surface-low)] hover:bg-[var(--color-bg-surface)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-[var(--color-text-primary)]">
                2. Student + Tutor
              </span>
              {onboardingRoleMode === 'STUDENT_PLUS_TUTOR' && (
                <span className="rounded-full bg-[#0D1B2A] px-2.5 py-0.5 text-[11px] font-semibold text-[#F4F1DE]">
                  Selected
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
              Requires completing &amp; passing the subject qualification
              assessment before appearing as an assessment-passed tutor.
            </p>
          </button>
        </div>

        {onboardingRoleMode === 'STUDENT' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-input)] border border-[#D4C4A8] bg-[#F4F1DE]/60 px-4 py-3 text-xs text-[#0D1B2A]">
            <span>
              You are currently in <strong>1. Student</strong> mode. Switch to{' '}
              <strong>2. Student + Tutor</strong> whenever you are ready to
              complete the subject qualification assessment.
            </span>
            <Link
              to="/student/tutoring"
              className="font-semibold underline hover:text-[#415A77]"
            >
              Browse Approved Tutors →
            </Link>
          </div>
        )}
      </section>

      {/* 4-Step Stepper */}
      <nav
        aria-label="Tutor onboarding steps"
        className="grid grid-cols-2 gap-2.5 sm:grid-cols-4"
      >
        {steps.map((step) => {
          const isCurrent = activeStep === step.num;
          const isCompleted =
            (step.num === 1 && selectedSubjects.length > 0 && Boolean(qualification)) ||
            (step.num === 2 && Boolean(latestResult)) ||
            (step.num === 3 && Boolean(latestResult)) ||
            (step.num === 4 && application?.approvalStatus === 'APPROVED');

          return (
            <button
              key={step.num}
              type="button"
              onClick={() => setActiveStep(step.num)}
              className={`flex items-center gap-3 rounded-[var(--radius-card)] border p-3.5 text-left transition-all cursor-pointer ${
                isCurrent
                  ? 'border-[var(--color-primary)] bg-[var(--color-primary-soft)] shadow-[var(--shadow-xs)]'
                  : 'border-[var(--color-border)] bg-[var(--color-bg-surface)] hover:bg-[var(--color-surface-low)]'
              }`}
            >
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  isCurrent
                    ? 'bg-[#0D1B2A] text-[#F4F1DE]'
                    : isCompleted
                    ? 'bg-[var(--color-success-soft)] text-[var(--color-success)]'
                    : 'bg-[var(--color-surface-container)] text-[var(--color-text-muted)]'
                }`}
              >
                {isCompleted && !isCurrent ? (
                  <Check className="h-4 w-4" />
                ) : (
                  step.num
                )}
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-[var(--color-text-primary)]">
                  {step.title}
                </p>
                <p className="truncate text-[11px] text-[var(--color-text-muted)]">
                  {step.subtitle}
                </p>
              </div>
            </button>
          );
        })}
      </nav>

      {/* STEP 1: Tutor Preferences */}
      {activeStep === 1 && (
        <form
          onSubmit={handleSavePreferences}
          className="rounded-[var(--radius-card-lg)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-6 shadow-[var(--shadow-card)] space-y-6"
        >
          <div className="border-b border-[var(--color-border)] pb-4">
            <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
              Step 1 — Tutor Preferences &amp; Teaching Profile
            </h2>
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              Select the subjects and specific topics you are confident teaching,
              along with your academic background and preferred format.
            </p>
          </div>

          {/* Subject Picker */}
          <div className="space-y-3">
            <label className="block text-xs font-bold uppercase tracking-wide text-[var(--color-text-secondary)]">
              Subjects &amp; Topics
            </label>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="flex gap-2">
                <select
                  value={catalogSubjectPick}
                  onChange={(e) => setCatalogSubjectPick(e.target.value)}
                  className="flex-1 rounded-[var(--radius-input)] border border-[var(--color-border-strong)] bg-[var(--color-surface-low)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                >
                  <option value="">Select from academic subjects...</option>
                  {availableCatalogSubjects.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleAddCatalogSubject}
                  disabled={!catalogSubjectPick}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </button>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={customSubjectName}
                  onChange={(e) => setCustomSubjectName(e.target.value)}
                  placeholder="Or type a custom subject name..."
                  className="flex-1 rounded-[var(--radius-input)] border border-[var(--color-border-strong)] bg-[var(--color-surface-low)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                />
                <button
                  type="button"
                  onClick={handleAddCustomSubject}
                  disabled={!customSubjectName.trim()}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] px-4 py-2 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-surface-low)] disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Custom
                </button>
              </div>
            </div>

            {selectedSubjects.length === 0 ? (
              <div className="rounded-[var(--radius-input)] border border-dashed border-[var(--color-border-strong)] bg-[var(--color-surface-low)] p-4 text-center text-xs text-[var(--color-text-muted)]">
                No subjects added yet. Pick from the catalog or add a custom
                subject above.
              </div>
            ) : (
              <div className="space-y-3">
                {selectedSubjects.map((subj) => (
                  <div
                    key={subj.subjectName}
                    className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <BookOpen className="h-4 w-4 text-[#415A77]" />
                        <span className="text-sm font-bold text-[var(--color-text-primary)]">
                          {subj.subjectName}
                        </span>
                        {subj.subjectCode && (
                          <span className="rounded-full bg-[#1B263B] px-2 py-0.5 text-[10px] font-semibold text-[#F4F1DE]">
                            {subj.subjectCode}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          value={subj.academicLevel}
                          onChange={(e) =>
                            updateSubjectLevel(subj.subjectName, e.target.value)
                          }
                          className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1 text-xs text-[var(--color-text-primary)]"
                        >
                          {ACADEMIC_LEVEL_OPTIONS.map((lvl) => (
                            <option key={lvl} value={lvl}>
                              {lvl}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => removeSubject(subj.subjectName)}
                          className="rounded-full p-1.5 text-[var(--color-error)] hover:bg-[var(--color-error-container)] cursor-pointer"
                          aria-label={`Remove ${subj.subjectName}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--color-text-muted)]">
                        Specific Topics (comma-separated)
                      </label>
                      <input
                        type="text"
                        value={topicInputs[subj.subjectName] ?? ''}
                        onChange={(e) =>
                          setTopicInputs((prev) => ({
                            ...prev,
                            [subj.subjectName]: e.target.value,
                          }))
                        }
                        placeholder="e.g., Dynamic Programming, Trees & Graphs, Complexity Analysis"
                        className="mt-1 w-full rounded-[var(--radius-input)] border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Academic Levels */}
          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wide text-[var(--color-text-secondary)]">
              Academic Levels You Can Teach
            </label>
            <div className="flex flex-wrap gap-2">
              {ACADEMIC_LEVEL_OPTIONS.map((lvl) => {
                const active = academicLevels.includes(lvl);
                return (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() =>
                      toggleItem(academicLevels, lvl, setAcademicLevels)
                    }
                    className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'border-[#1B263B] bg-[#1B263B] text-[#F4F1DE]'
                        : 'border-[var(--color-border)] bg-[var(--color-surface-low)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-container)]'
                    }`}
                  >
                    {lvl}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Qualification & Tutoring Mode */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="tutor-qualification"
                className="block text-xs font-bold uppercase tracking-wide text-[var(--color-text-secondary)]"
              >
                Current Educational Qualification *
              </label>
              <input
                id="tutor-qualification"
                type="text"
                required
                value={qualification}
                onChange={(e) => setQualification(e.target.value)}
                placeholder="e.g., B.Tech CSE (3rd Year, CGPA 8.9)"
                className="mt-1.5 w-full rounded-[var(--radius-input)] border border-[var(--color-border-strong)] bg-[var(--color-surface-low)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div>
              <label
                htmlFor="tutor-mode"
                className="block text-xs font-bold uppercase tracking-wide text-[var(--color-text-secondary)]"
              >
                Tutoring Mode
              </label>
              <select
                id="tutor-mode"
                value={tutoringMode}
                onChange={(e) => setTutoringMode(e.target.value)}
                className="mt-1.5 w-full rounded-[var(--radius-input)] border border-[var(--color-border-strong)] bg-[var(--color-surface-low)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                {TUTORING_MODES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Languages */}
          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wide text-[var(--color-text-secondary)]">
              Preferred Languages
            </label>
            <div className="flex flex-wrap gap-2">
              {LANGUAGE_OPTIONS.map((lang) => {
                const active = preferredLanguages.includes(lang);
                return (
                  <button
                    key={lang}
                    type="button"
                    onClick={() =>
                      toggleItem(preferredLanguages, lang, setPreferredLanguages)
                    }
                    className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary-soft)] text-[var(--color-text-primary)]'
                        : 'border-[var(--color-border)] bg-[var(--color-surface-low)] text-[var(--color-text-muted)]'
                    }`}
                  >
                    {lang}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Experience & Bio */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="tutor-experience"
                className="block text-xs font-bold uppercase tracking-wide text-[var(--color-text-secondary)]"
              >
                Teaching / Peer-Learning Experience *
              </label>
              <textarea
                id="tutor-experience"
                rows={3}
                required
                value={experience}
                onChange={(e) => setExperience(e.target.value)}
                placeholder="e.g., Led weekly DSA study pods for 2 semesters and mentored 12 juniors in DBMS."
                className="mt-1.5 w-full rounded-[var(--radius-input)] border border-[var(--color-border-strong)] bg-[var(--color-surface-low)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div>
              <label
                htmlFor="tutor-bio"
                className="block text-xs font-bold uppercase tracking-wide text-[var(--color-text-secondary)]"
              >
                Short Tutor Bio
              </label>
              <textarea
                id="tutor-bio"
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Describe your teaching style and how you help students build intuition..."
                className="mt-1.5 w-full rounded-[var(--radius-input)] border border-[var(--color-border-strong)] bg-[var(--color-surface-low)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={savingPreferences}
              className="inline-flex items-center gap-2 rounded-full bg-[var(--color-primary)] px-6 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-xs)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
            >
              {savingPreferences && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Preferences &amp; Continue
            </button>
          </div>
        </form>
      )}

      {/* STEP 2: Dynamic Qualification Assessment */}
      {activeStep === 2 && (
        <section className="rounded-[var(--radius-card-lg)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-6 shadow-[var(--shadow-card)] space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] pb-4">
            <div>
              <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                Step 2 — Dynamic Subject Qualification Assessment
              </h2>
              <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                Generate a tailored multiple-choice assessment for your chosen
                subject. Answer keys are revealed only after submission.
              </p>
            </div>
            <span className="rounded-full bg-[var(--color-surface-low)] border border-[var(--color-border)] px-3 py-1 text-xs font-semibold text-[var(--color-text-secondary)]">
              Attempts: {attemptsUsed} / {maxAttempts}
            </span>
          </div>

          {preparedSubjects.length === 0 ? (
            <EmptyState
              icon={<BookOpen className="h-8 w-8" />}
              title="Complete Step 1 first"
              description="Add at least one subject and save your tutor preferences before generating an assessment."
              actionLabel="Go to Step 1"
              onAction={() => setActiveStep(1)}
            />
          ) : !activeAssessment ? (
            <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-5 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="assess-subject"
                    className="block text-xs font-semibold text-[var(--color-text-primary)]"
                  >
                    Subject to Assess
                  </label>
                  <select
                    id="assess-subject"
                    value={assessSubjectName || preparedSubjects[0].subjectName}
                    onChange={(e) => setAssessSubjectName(e.target.value)}
                    className="mt-1.5 w-full rounded-[var(--radius-input)] border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] px-3 py-2 text-sm text-[var(--color-text-primary)]"
                  >
                    {preparedSubjects.map((s) => (
                      <option key={s.subjectName} value={s.subjectName}>
                        {s.subjectName} ({s.academicLevel})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="assess-count"
                    className="block text-xs font-semibold text-[var(--color-text-primary)]"
                  >
                    Number of Questions (5–10)
                  </label>
                  <select
                    id="assess-count"
                    value={questionCount}
                    onChange={(e) => setQuestionCount(Number(e.target.value))}
                    className="mt-1.5 w-full rounded-[var(--radius-input)] border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] px-3 py-2 text-sm text-[var(--color-text-primary)]"
                  >
                    {[5, 6, 7, 8, 9, 10].map((n) => (
                      <option key={n} value={n}>
                        {n} questions
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="rounded-[var(--radius-input)] border border-[#D4C4A8] bg-[#F4F1DE]/55 p-3.5 text-xs text-[#0D1B2A] space-y-1.5">
                <p className="font-bold text-[#1B263B]">
                  Assessment Scoring Thresholds
                </p>
                <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                  <li className="rounded-lg bg-white/80 px-2.5 py-1.5 border border-emerald-300/70">
                    <span className="font-bold text-emerald-800">80–100%:</span>{' '}
                    Passed subject assessment
                  </li>
                  <li className="rounded-lg bg-white/80 px-2.5 py-1.5 border border-amber-300/70">
                    <span className="font-bold text-amber-800">60–79%:</span>{' '}
                    Needs further assessment
                  </li>
                  <li className="rounded-lg bg-white/80 px-2.5 py-1.5 border border-rose-300/70">
                    <span className="font-bold text-rose-800">Below 60%:</span>{' '}
                    Not passed; eligible for a retake after cooldown
                  </li>
                </ul>
                <p className="text-[11px] text-[#415A77]">
                  Note: Quiz results measure subject-question accuracy only and
                  are not a guarantee of teaching ability.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <p className="text-xs text-[var(--color-text-muted)]">
                  Questions are dynamically generated across your selected topics.
                </p>
                <button
                  type="button"
                  disabled={generatingAssessment || !canRetake}
                  onClick={() => void handleGenerateAssessment()}
                  className="inline-flex items-center gap-2 rounded-full bg-[#0D1B2A] px-5 py-2.5 text-xs font-semibold text-[#F4F1DE] hover:bg-[#1B263B] disabled:opacity-50 cursor-pointer"
                >
                  {generatingAssessment ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  Generate Assessment
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-input)] bg-[#1B263B] px-4 py-3 text-xs text-[#F4F1DE]">
                <div className="flex items-center gap-2">
                  <ClipboardCheck className="h-4 w-4 text-[#D4C4A8]" />
                  <span className="font-semibold">
                    {activeAssessment.subjectName} · Attempt #
                    {activeAssessment.attemptNumber}
                  </span>
                </div>
                <span>
                  Answered {Object.keys(answers).length} /{' '}
                  {activeAssessment.questions.length}
                </span>
              </div>

              <div className="space-y-4">
                {activeAssessment.questions.map((q, qIdx) => (
                  <div
                    key={q.id}
                    className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[var(--color-info)]">
                        Question {qIdx + 1} of {activeAssessment.questions.length}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-full bg-[#D4C4A8]/35 px-2.5 py-0.5 text-[11px] font-medium text-[var(--color-text-primary)]">
                          {q.topic}
                        </span>
                        {q.difficulty && (
                          <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-2.5 py-0.5 text-[11px] text-[var(--color-text-muted)]">
                            {q.difficulty}
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="text-sm font-semibold text-[var(--color-text-primary)]">
                      {q.questionText}
                    </p>

                    <div className="space-y-2">
                      {q.options.map((opt, optIdx) => {
                        const selected = answers[q.id] === optIdx;
                        return (
                          <label
                            key={optIdx}
                            className={`flex items-start gap-3 rounded-[var(--radius-input)] border px-3.5 py-2.5 text-sm transition-colors cursor-pointer ${
                              selected
                                ? 'border-[var(--color-primary)] bg-[var(--color-primary-soft)] font-medium text-[var(--color-text-primary)]'
                                : 'border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-low)]'
                            }`}
                          >
                            <input
                              type="radio"
                              name={`question-${q.id}`}
                              checked={selected}
                              onChange={() =>
                                setAnswers((prev) => ({
                                  ...prev,
                                  [q.id]: optIdx,
                                }))
                              }
                              className="mt-1 accent-[#1B263B]"
                            />
                            <span>{opt}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div className="rounded-[var(--radius-input)] border border-[#D4C4A8] bg-[#F4F1DE]/55 p-3.5 text-xs text-[#0D1B2A] space-y-1.5">
                <p className="font-bold text-[#1B263B]">
                  Assessment Scoring Thresholds
                </p>
                <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                  <li className="rounded-lg bg-white/80 px-2.5 py-1.5 border border-emerald-300/70">
                    <span className="font-bold text-emerald-800">80–100%:</span>{' '}
                    Passed subject assessment
                  </li>
                  <li className="rounded-lg bg-white/80 px-2.5 py-1.5 border border-amber-300/70">
                    <span className="font-bold text-amber-800">60–79%:</span>{' '}
                    Needs further assessment
                  </li>
                  <li className="rounded-lg bg-white/80 px-2.5 py-1.5 border border-rose-300/70">
                    <span className="font-bold text-rose-800">Below 60%:</span>{' '}
                    Not passed; eligible for a retake after cooldown
                  </li>
                </ul>
                <p className="text-[11px] text-[#415A77]">
                  Note: Quiz results measure subject-question accuracy only and
                  are not a guarantee of teaching ability.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveAssessment(null)}
                  className="rounded-full border border-[var(--color-border)] px-4 py-2 text-xs font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-low)] cursor-pointer"
                >
                  Discard &amp; Reconfigure
                </button>
                <button
                  type="button"
                  disabled={submittingAssessment}
                  onClick={() => void handleSubmitAssessment()}
                  className="inline-flex items-center gap-2 rounded-full bg-[var(--color-primary)] px-6 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
                >
                  {submittingAssessment && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Submit Assessment
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* STEP 3: Evaluation Summary */}
      {activeStep === 3 && (
        <section className="rounded-[var(--radius-card-lg)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-6 shadow-[var(--shadow-card)] space-y-6">
          <div className="border-b border-[var(--color-border)] pb-4">
            <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
              Step 3 — Subject Assessment Evaluation Summary
            </h2>
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              Review your overall score, topic-wise strengths, and detailed
              explanations for each question.
            </p>
          </div>

          {!latestResult ? (
            <EmptyState
              icon={<Award className="h-8 w-8" />}
              title="No assessment submitted yet"
              description="Complete the dynamic qualification assessment in Step 2 to view your evaluation summary."
              actionLabel="Go to Assessment"
              onAction={() => setActiveStep(2)}
            />
          ) : (
            <div className="space-y-6">
              {/* Score Overview */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="rounded-[var(--radius-card)] bg-[#0D1B2A] p-5 text-[#F4F1DE]">
                  <p className="text-xs font-medium text-[#D4C4A8]">
                    Overall Score
                  </p>
                  <p className="mt-1 font-display text-3xl font-bold">
                    {latestResult.scorePercent}%
                  </p>
                  <p className="mt-1 text-xs text-[#778DA9]">
                    {latestResult.correctCount} of {latestResult.totalQuestions}{' '}
                    correct · Attempt #{latestResult.attemptNumber}
                  </p>
                </div>

                <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-5">
                  <p className="text-xs font-medium text-[var(--color-text-muted)]">
                    Assessment Outcome
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    {latestResult.scorePercent >= 80 || latestResult.passed ? (
                      <CheckCircle2 className="h-5 w-5 text-[var(--color-success)]" />
                    ) : (
                      <Clock className="h-5 w-5 text-[var(--color-warning)]" />
                    )}
                    <span className="text-base font-bold text-[var(--color-text-primary)]">
                      {latestResult.scorePercent >= 80 || latestResult.passed
                        ? 'Passed subject assessment'
                        : latestResult.scorePercent >= 60
                        ? 'Needs further assessment'
                        : 'Not passed; eligible for a retake after cooldown'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                    Subject: {latestResult.subjectName} · 80–100% Passed ·
                    60–79% Needs further assessment · Below 60% Retake after
                    cooldown
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--color-text-muted)]">
                    Quiz results are not a guarantee of teaching ability.
                  </p>
                </div>

                <div className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-5">
                  <div>
                    <p className="text-xs font-medium text-[var(--color-text-muted)]">
                      Next Actions
                    </p>
                    <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
                      Check your application status or retake if you want to
                      improve your score.
                    </p>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveStep(4)}
                      className="rounded-full bg-[var(--color-primary)] px-4 py-1.5 text-xs font-semibold text-[var(--color-on-primary)] cursor-pointer"
                    >
                      View Status
                    </button>
                    {canRetake && (
                      <button
                        type="button"
                        onClick={() => setActiveStep(2)}
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Retake
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Topic-wise Breakdown */}
              {latestResult.topicPerformance.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-[var(--color-text-primary)]">
                    Topic-Wise Performance Breakdown
                  </h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {latestResult.topicPerformance.map((tp) => (
                      <div
                        key={tp.topic}
                        className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-bold text-[var(--color-text-primary)]">
                            {tp.topic}
                          </span>
                          <span className="text-xs font-bold text-[var(--color-info)]">
                            {tp.accuracyPercent}%
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--color-border)]">
                          <div
                            className="h-full rounded-full bg-[#415A77]"
                            style={{ width: `${tp.accuracyPercent}%` }}
                          />
                        </div>
                        <p className="text-[11px] text-[var(--color-text-muted)]">
                          {tp.correctCount} / {tp.totalQuestions} correct
                          {tp.status ? ` · ${tp.status}` : ''}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Per-Question Explanations */}
              {latestResult.questions && latestResult.questions.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-[var(--color-text-primary)]">
                    Question-by-Question Review
                  </h3>
                  <div className="space-y-3">
                    {latestResult.questions.map((q, idx) => (
                      <div
                        key={q.id}
                        className={`rounded-[var(--radius-card)] border p-4 space-y-2 ${
                          q.isCorrect
                            ? 'border-emerald-300/70 bg-emerald-50/40'
                            : 'border-rose-300/70 bg-rose-50/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[var(--color-text-primary)]">
                            Q{idx + 1} · {q.topic}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              q.isCorrect
                                ? 'bg-emerald-100 text-emerald-900'
                                : 'bg-rose-100 text-rose-900'
                            }`}
                          >
                            {q.isCorrect ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : (
                              <XCircle className="h-3 w-3" />
                            )}
                            {q.isCorrect ? 'Correct' : 'Incorrect'}
                          </span>
                        </div>
                        <p className="text-sm font-medium text-[var(--color-text-primary)]">
                          {q.questionText}
                        </p>
                        <p className="text-xs text-[var(--color-text-secondary)]">
                          <span className="font-semibold">Correct answer:</span>{' '}
                          {q.options[q.correctOptionIndex]}
                        </p>
                        {q.explanation && (
                          <p className="text-xs text-[var(--color-text-muted)]">
                            <span className="font-semibold">Explanation:</span>{' '}
                            {q.explanation}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* STEP 4: Application Status */}
      {activeStep === 4 && (
        <section className="rounded-[var(--radius-card-lg)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-6 shadow-[var(--shadow-card)] space-y-6">
          <div className="border-b border-[var(--color-border)] pb-4">
            <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
              Step 4 — Tutor Application Status &amp; Verification
            </h2>
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              Track administrator review of your subject assessment and teaching
              qualifications.
            </p>
          </div>

          {!application ? (
            <EmptyState
              icon={<ShieldCheck className="h-8 w-8" />}
              title="Application not submitted yet"
              description="Save your tutor preferences and submit your subject assessment to create a reviewable tutor application."
              actionLabel="Start Onboarding"
              onAction={() => setActiveStep(1)}
            />
          ) : (
            <div className="space-y-5">
              {/* Status Banner */}
              <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                      Current Status
                    </p>
                    <div className="mt-1.5 flex items-center gap-2.5">
                      <span
                        className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold ${
                          STATUS_META[application.approvalStatus].badgeClass
                        }`}
                      >
                        {STATUS_META[application.approvalStatus].label}
                      </span>
                      <span className="text-xs text-[var(--color-text-muted)]">
                        {application.approvalStatus}
                      </span>
                    </div>
                  </div>
                  {application.approvalStatus === 'RETAKE_REQUIRED' &&
                    canRetake && (
                      <button
                        type="button"
                        onClick={() => setActiveStep(2)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Retake Assessment
                      </button>
                    )}
                </div>
                <p className="mt-3 text-sm text-[var(--color-text-secondary)]">
                  {STATUS_META[application.approvalStatus].description}
                </p>
              </div>

              {/* Clearly separated: Subject Assessment Result vs Verified Teaching Qualification */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#415A77]">
                    <Layers className="h-4 w-4" />
                    <span>Subject Assessment Result</span>
                  </div>
                  <p className="font-display text-2xl font-bold text-[var(--color-text-primary)]">
                    {application.assessmentSummary?.scorePercent ??
                      application.latestScorePercent ??
                      latestResult?.scorePercent ??
                      0}
                    %
                  </p>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Automated MCQ evaluation across your selected subject
                    topics (80–100% Passed · 60–79% Needs further assessment ·
                    Below 60% Not passed; retake after cooldown). Quiz results
                    are not a guarantee of teaching ability.
                  </p>
                </div>

                <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#1B263B]">
                    <ShieldCheck className="h-4 w-4" />
                    <span>Verified Teaching Qualification</span>
                  </div>
                  <p className="text-sm font-semibold text-[var(--color-text-primary)]">
                    {application.qualification || qualification || 'Provided in Step 1'}
                  </p>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    {application.verifiedQualificationNotes
                      ? application.verifiedQualificationNotes
                      : application.approvalStatus === 'APPROVED'
                      ? 'Verified by EduDrishti Administrator.'
                      : 'Pending administrator credential & experience verification.'}
                  </p>
                </div>
              </div>

              {application.adminNotes && (
                <div className="rounded-[var(--radius-input)] border border-[#D4C4A8] bg-[#F4F1DE]/60 p-4 text-sm text-[#0D1B2A]">
                  <p className="text-xs font-bold uppercase tracking-wide text-[#415A77]">
                    Administrator Review Notes
                  </p>
                  <p className="mt-1">{application.adminNotes}</p>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export default BecomeTutorPage;
