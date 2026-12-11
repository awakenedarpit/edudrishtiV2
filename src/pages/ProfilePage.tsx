import { useState, type FormEvent } from 'react';
import {
  Award,
  BookOpen,
  Calendar,
  Check,
  Edit3,
  GraduationCap,
  IdCard,
  Lock,
  Mail,
  Plus,
  ShieldCheck,
  Sparkles,
  User,
  Users,
  X,
} from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { AVAILABILITY_SLOTS } from '../data/mockData';
import type { StudyMode } from '../types';
import { Modal, StatusBadge, SubjectBadge } from '../components/ui';

const STUDY_MODES: StudyMode[] = ['Online', 'In-Person', 'Hybrid'];

const STUDY_PREFERENCE_PRESETS: string[] = [
  'Problem Solving',
  'Whiteboard Review',
  'Mock Interviews',
  'Pair Programming',
  'Code Walkthroughs',
  'Group Discussions',
  'Paper Reading',
  'Weekly Check-ins',
];

const DAYS_OF_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

interface ProfileFormErrors {
  bio?: string;
  availabilitySlots?: string;
}

export function ProfilePage() {
  const {
    currentUser,
    updateStudentProfileSelf,
    connectedStudentIds,
    joinedGroupIds,
    addToast,
  } = useAppContext();

  const userBranch = currentUser.branch ?? 'Not assigned';
  const userSemester = currentUser.semester ?? 1;
  const userAcademicYear = currentUser.academicYear ?? '2025–2026';
  const userStudyMode: StudyMode = currentUser.studyMode ?? 'Online';
  const userBio = currentUser.bio ?? '';
  const userSubjects = currentUser.subjects ?? [];
  const userSkills = currentUser.skills ?? [];
  const userPreferences = currentUser.studyPreferences ?? [];
  const userAvailability = currentUser.availabilitySlots ?? [];

  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Editable student preference state
  const [bio, setBio] = useState(userBio);
  const [studyMode, setStudyMode] = useState<StudyMode>(userStudyMode);
  const [skills, setSkills] = useState<string[]>(userSkills);
  const [skillInput, setSkillInput] = useState('');
  const [studyPreferences, setStudyPreferences] = useState<string[]>(userPreferences);
  const [prefInput, setPrefInput] = useState('');
  const [availabilitySlots, setAvailabilitySlots] = useState<string[]>(userAvailability);
  const [errors, setErrors] = useState<ProfileFormErrors>({});

  const openEditModal = () => {
    setBio(userBio);
    setStudyMode(userStudyMode);
    setSkills([...userSkills]);
    setSkillInput('');
    setStudyPreferences([...userPreferences]);
    setPrefInput('');
    setAvailabilitySlots([...userAvailability]);
    setErrors({});
    setIsEditOpen(true);
  };

  const toggleSlot = (slot: string) => {
    setAvailabilitySlots((prev) =>
      prev.includes(slot) ? prev.filter((s) => s !== slot) : [...prev, slot]
    );
    setErrors((prev) => ({ ...prev, availabilitySlots: undefined }));
  };

  const handleAddSkill = () => {
    const trimmed = skillInput.trim();
    if (!trimmed) return;
    if (!skills.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
      setSkills((prev) => [...prev, trimmed]);
    }
    setSkillInput('');
  };

  const handleRemoveSkill = (skill: string) => {
    setSkills((prev) => prev.filter((s) => s !== skill));
  };

  const togglePreference = (pref: string) => {
    setStudyPreferences((prev) =>
      prev.includes(pref) ? prev.filter((p) => p !== pref) : [...prev, pref]
    );
  };

  const handleAddPreference = () => {
    const trimmed = prefInput.trim();
    if (!trimmed) return;
    if (!studyPreferences.some((p) => p.toLowerCase() === trimmed.toLowerCase())) {
      setStudyPreferences((prev) => [...prev, trimmed]);
    }
    setPrefInput('');
  };

  const validateForm = (): boolean => {
    const nextErrors: ProfileFormErrors = {};

    if (bio.trim().length < 15) {
      nextErrors.bio = 'Please write at least 15 characters about your study goals.';
    }

    if (availabilitySlots.length === 0) {
      nextErrors.availabilitySlots = 'Choose at least one weekly availability slot.';
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!validateForm() || isSaving) return;

    setIsSaving(true);
    try {
      await updateStudentProfileSelf({
        bio: bio.trim(),
        studyMode,
        skills,
        studyPreferences,
        availabilitySlots,
      });
      setIsEditOpen(false);
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to save profile updates.',
        'error'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-display font-bold tracking-tight text-[var(--color-text-primary)]">
            My profile
          </h1>
          <p className="text-sm text-[var(--color-text-muted)] mt-1">
            Review your institutional academic record and update your study preferences, skills, and availability.
          </p>
        </div>

        <button
          type="button"
          onClick={openEditModal}
          className="inline-flex items-center gap-2 self-start sm:self-auto px-4 py-2.5 rounded-full text-sm font-semibold bg-[var(--color-primary)] text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] hover:bg-[var(--color-primary-hover)] transition-colors duration-150 cursor-pointer"
        >
          <Edit3 className="w-4 h-4" />
          Edit study preferences
        </button>
      </div>

      {/* Hero Profile Summary Card */}
      <section className="bg-[var(--color-bg-surface)] border border-[var(--color-border)] rounded-[var(--radius-card)] shadow-[var(--shadow-card)] p-6">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="w-20 h-20 rounded-full bg-[var(--color-primary)] text-[var(--color-on-primary)] flex items-center justify-center text-2xl font-bold shrink-0">
              {currentUser.avatarInitials}
            </div>

            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-2xl font-display font-semibold text-[var(--color-text-primary)]">
                  {currentUser.name}
                </h2>
                <StatusBadge status={currentUser.status} />
                <StatusBadge status={userStudyMode} />
                {currentUser.isTutor && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[var(--color-tertiary-container)] text-[var(--color-on-tertiary-container)] border border-[var(--color-tertiary)]/40">
                    <Award className="w-3.5 h-3.5" />
                    Peer tutor
                  </span>
                )}
              </div>

              <p className="text-sm text-[var(--color-text-secondary)] mt-1">
                <span className="font-mono-meta font-semibold">{currentUser.memberId}</span>
                {' · '}
                {userBranch} · Semester {userSemester} ·{' '}
                <span className="font-mono-meta">{userAcademicYear}</span>
                {currentUser.gpa ? (
                  <span className="font-mono-meta"> · GPA {currentUser.gpa}</span>
                ) : null}
              </p>

              <p className="text-sm text-[var(--color-text-muted)] mt-2 max-w-2xl leading-relaxed">
                {userBio || 'No academic bio added yet. Click "Edit study preferences" to share your study goals.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 shrink-0">
            <div className="px-4 py-3 rounded-[var(--radius-card)] bg-[var(--color-surface-low)] border border-[var(--color-border)] text-center">
              <p className="text-lg font-bold font-mono-meta text-[var(--color-text-primary)]">
                {userSubjects.length}
              </p>
              <p className="text-[11px] font-medium text-[var(--color-text-muted)]">
                Subjects
              </p>
            </div>
            <div className="px-4 py-3 rounded-[var(--radius-card)] bg-[var(--color-surface-low)] border border-[var(--color-border)] text-center">
              <p className="text-lg font-bold font-mono-meta text-[var(--color-text-primary)]">
                {connectedStudentIds.length}
              </p>
              <p className="text-[11px] font-medium text-[var(--color-text-muted)]">
                Peers
              </p>
            </div>
            <div className="px-4 py-3 rounded-[var(--radius-card)] bg-[var(--color-surface-low)] border border-[var(--color-border)] text-center">
              <p className="text-lg font-bold font-mono-meta text-[var(--color-text-primary)]">
                {joinedGroupIds.length}
              </p>
              <p className="text-[11px] font-medium text-[var(--color-text-muted)]">
                Groups
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Admin-Managed Enrollment Notice */}
      <div className="flex items-start gap-3 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface-low)] px-4 py-3 text-xs text-[var(--color-text-secondary)]">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-info)]" aria-hidden="true" />
        <p>
          <span className="font-semibold text-[var(--color-text-primary)]">
            Academic enrollment and account role are managed by your administrator.
          </span>{' '}
          Your Student ID, Branch, Semester, Academic Year, Role, and Account Status are read-only for students.
        </p>
      </div>

      {/* Personal & Academic Information */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[var(--color-bg-surface)] border border-[var(--color-border)] rounded-[var(--radius-card)] shadow-[var(--shadow-card)] p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--color-border)] pb-3">
            <div className="flex items-center gap-2">
              <User className="w-4 h-4 text-[var(--color-info)]" />
              <h2 className="text-lg font-display font-bold tracking-tight text-[var(--color-text-primary)]">
                Identity &amp; account
              </h2>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--color-text-muted)]">
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--color-info)]" />
              Admin-managed
            </span>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs font-medium text-[var(--color-text-muted)]">
                Full name
              </dt>
              <dd className="font-medium text-[var(--color-text-primary)] mt-0.5">
                {currentUser.name}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-medium text-[var(--color-text-muted)] flex items-center gap-1">
                <IdCard className="w-3.5 h-3.5" />
                Student ID
              </dt>
              <dd className="font-medium font-mono-meta text-[var(--color-text-primary)] mt-0.5">
                {currentUser.memberId || 'Not assigned'}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-medium text-[var(--color-text-muted)] flex items-center gap-1">
                <Mail className="w-3.5 h-3.5" />
                College email
              </dt>
              <dd className="font-medium text-[var(--color-text-primary)] mt-0.5 break-all">
                {currentUser.email}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-medium text-[var(--color-text-muted)] flex items-center gap-1">
                <Users className="w-3.5 h-3.5" />
                Account role &amp; status
              </dt>
              <dd className="mt-1 flex flex-wrap items-center gap-1.5">
                <StatusBadge status={currentUser.role} />
                <StatusBadge status={currentUser.status} />
              </dd>
            </div>
          </dl>
        </section>

        <section className="bg-[var(--color-bg-surface)] border border-[var(--color-border)] rounded-[var(--radius-card)] shadow-[var(--shadow-card)] p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--color-border)] pb-3">
            <div className="flex items-center gap-2">
              <GraduationCap className="w-4 h-4 text-[var(--color-info)]" />
              <h2 className="text-lg font-display font-bold tracking-tight text-[var(--color-text-primary)]">
                Academic enrollment
              </h2>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--color-text-muted)]">
              <Lock className="w-3.5 h-3.5" />
              Read-only
            </span>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs font-medium text-[var(--color-text-muted)]">
                Branch / Department
              </dt>
              <dd className="font-medium text-[var(--color-text-primary)] mt-0.5">
                {userBranch}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-medium text-[var(--color-text-muted)]">
                Current semester
              </dt>
              <dd className="font-medium font-mono-meta text-[var(--color-text-primary)] mt-0.5">
                Semester {userSemester}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-medium text-[var(--color-text-muted)]">
                Academic year
              </dt>
              <dd className="font-medium font-mono-meta text-[var(--color-text-primary)] mt-0.5">
                {userAcademicYear}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-medium text-[var(--color-text-muted)]">
                Preferred study mode
              </dt>
              <dd className="mt-1">
                <StatusBadge status={userStudyMode} />
              </dd>
            </div>
          </dl>
        </section>
      </div>

      {/* Subjects, Skills & Study Preferences */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[var(--color-bg-surface)] border border-[var(--color-border)] rounded-[var(--radius-card)] shadow-[var(--shadow-card)] p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--color-border)] pb-3">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[var(--color-info)]" />
              <h2 className="text-lg font-display font-bold tracking-tight text-[var(--color-text-primary)]">
                Enrolled &amp; focus subjects
              </h2>
            </div>
            <span className="text-xs font-mono-meta text-[var(--color-text-muted)]">
              {userSubjects.length} listed
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {userSubjects.length > 0 ? (
              userSubjects.map((subject) => (
                <SubjectBadge key={subject} label={subject} size="md" active />
              ))
            ) : (
              <span className="text-xs text-[var(--color-text-muted)]">
                No subjects assigned yet. View Subject Discovery for your semester curriculum.
              </span>
            )}
          </div>

          <div className="pt-2 border-t border-[var(--color-border)]">
            <h3 className="text-xs font-semibold text-[var(--color-text-muted)] mb-2">
              Study preferences
            </h3>
            <div className="flex flex-wrap gap-2">
              {userPreferences.length > 0 ? (
                userPreferences.map((pref) => (
                  <span
                    key={pref}
                    className="px-3 py-1 text-xs font-medium rounded-full bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]"
                  >
                    {pref}
                  </span>
                ))
              ) : (
                <span className="text-xs text-[var(--color-text-muted)]">
                  No study preferences added yet.
                </span>
              )}
            </div>
          </div>
        </section>

        <section className="bg-[var(--color-bg-surface)] border border-[var(--color-border)] rounded-[var(--radius-card)] shadow-[var(--shadow-card)] p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--color-border)] pb-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--color-info)]" />
              <h2 className="text-lg font-display font-bold tracking-tight text-[var(--color-text-primary)]">
                Skills &amp; expertise
              </h2>
            </div>
            <span className="text-xs font-mono-meta text-[var(--color-text-muted)]">
              {userSkills.length} skills
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {userSkills.length > 0 ? (
              userSkills.map((skill) => (
                <span
                  key={skill}
                  className="px-3 py-1 text-xs font-medium rounded-full bg-[var(--color-surface-low)] text-[var(--color-text-primary)] border border-[var(--color-border)]"
                >
                  {skill}
                </span>
              ))
            ) : (
              <span className="text-xs text-[var(--color-text-muted)]">
                Add technical or academic skills in Edit study preferences.
              </span>
            )}
          </div>

          {currentUser.isTutor && currentUser.tutorProfile && (
            <div className="p-3.5 rounded-[var(--radius-card)] bg-[var(--color-tertiary-container)]/60 border border-[var(--color-tertiary)]/40 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--color-on-tertiary-container)]">
                  Peer tutor expertise
                </span>
                <span className="text-xs font-medium font-mono-meta text-[var(--color-on-tertiary-container)]">
                  ★ {currentUser.tutorProfile.rating.toFixed(1)} ·{' '}
                  {currentUser.tutorProfile.sessionsCompleted} sessions
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {currentUser.tutorProfile.expertise.map((item) => (
                  <span
                    key={item}
                    className="px-2.5 py-0.5 text-[11px] font-medium rounded-full bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] border border-[var(--color-tertiary)]/30"
                  >
                    {item}
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Weekly Availability Schedule Grid */}
      <section className="bg-[var(--color-bg-surface)] border border-[var(--color-border)] rounded-[var(--radius-card)] shadow-[var(--shadow-card)] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-[var(--color-border)] pb-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[var(--color-info)]" />
            <h2 className="text-lg font-display font-bold tracking-tight text-[var(--color-text-primary)]">
              Weekly availability schedule
            </h2>
          </div>
          <div className="flex items-center gap-4 text-xs text-[var(--color-text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[var(--color-accent)]" />
              <span>
                Available (<span className="font-mono-meta">{userAvailability.length}</span>)
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[var(--color-border-strong)]" />
              Unscheduled
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          {DAYS_OF_WEEK.map((day) => {
            const daySlots = AVAILABILITY_SLOTS.filter((slot) =>
              slot.startsWith(day)
            );
            return (
              <div
                key={day}
                className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface-container)]/40 p-3 space-y-2"
              >
                <div className="text-xs font-semibold text-[var(--color-text-secondary)]">
                  {day}
                </div>
                <div className="space-y-1.5">
                  {daySlots.map((slot) => {
                    const isSelected = userAvailability.includes(slot);
                    const timeLabel = slot.replace(`${day} `, '');
                    return (
                      <div
                        key={slot}
                        className={`px-2.5 py-2 rounded-[var(--radius-input)] text-xs font-medium font-mono-meta border flex items-center justify-between gap-1 ${
                          isSelected
                            ? 'bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)] border-[var(--color-accent)]/45'
                            : 'bg-[var(--color-surface-low)] text-[var(--color-text-muted)] border-[var(--color-border)]'
                        }`}
                      >
                        <span className="truncate">{timeLabel}</span>
                        {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Edit Student Preferences Modal */}
      <Modal
        isOpen={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        title="Edit study preferences"
        subtitle="Update your bio, study mode, skills, preferences, and weekly availability."
        maxWidth="xl"
        footer={
          <div className="flex items-center justify-end gap-2.5 w-full">
            <button
              type="button"
              onClick={() => setIsEditOpen(false)}
              className="px-4 py-2 text-sm font-medium rounded-full text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-low)] transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="edit-profile-form"
              disabled={isSaving}
              className="px-5 py-2 text-sm font-medium rounded-full bg-[var(--color-primary)] text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {isSaving ? 'Saving...' : 'Save changes'}
            </button>
          </div>
        }
      >
        <form id="edit-profile-form" onSubmit={(e) => void handleSaveProfile(e)} className="space-y-5">
          {/* Locked Institutional Fields */}
          <div className="rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--color-text-secondary)]">
              <Lock className="w-3.5 h-3.5 text-[var(--color-info)]" />
              <span>Academic enrollment and account role are managed by your administrator.</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <span className="text-[var(--color-text-muted)]">Student ID</span>
                <p className="font-mono-meta font-semibold text-[var(--color-text-primary)] mt-0.5">
                  {currentUser.memberId}
                </p>
              </div>
              <div>
                <span className="text-[var(--color-text-muted)]">Role &amp; Status</span>
                <p className="font-semibold text-[var(--color-text-primary)] mt-0.5">
                  {currentUser.role} · {currentUser.status}
                </p>
              </div>
              <div>
                <span className="text-[var(--color-text-muted)]">Branch &amp; Semester</span>
                <p className="font-semibold text-[var(--color-text-primary)] mt-0.5">
                  {userBranch} · Sem {userSemester}
                </p>
              </div>
              <div>
                <span className="text-[var(--color-text-muted)]">Academic Year</span>
                <p className="font-mono-meta font-semibold text-[var(--color-text-primary)] mt-0.5">
                  {userAcademicYear}
                </p>
              </div>
            </div>
          </div>

          {/* Study Mode */}
          <div>
            <span className="block text-xs font-semibold text-[var(--color-text-secondary)] mb-1.5">
              Preferred study mode
            </span>
            <div className="flex flex-wrap gap-2">
              {STUDY_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setStudyMode(mode)}
                  className={`px-4 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                    studyMode === mode
                      ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)] border-[var(--color-primary)]'
                      : 'bg-[var(--color-surface-low)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:bg-[var(--color-surface-container)]'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          {/* Bio */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="profile-bio"
                className="block text-xs font-semibold text-[var(--color-text-secondary)]"
              >
                Academic bio *
              </label>
              <span className="text-[11px] font-mono-meta text-[var(--color-text-muted)]">
                {bio.trim().length} chars
              </span>
            </div>
            <textarea
              id="profile-bio"
              rows={3}
              value={bio}
              onChange={(e) => {
                setBio(e.target.value);
                setErrors((prev) => ({ ...prev, bio: undefined }));
              }}
              className="w-full px-3 py-2 text-sm rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            />
            {errors.bio && (
              <p className="text-xs text-[var(--color-error)] mt-1">{errors.bio}</p>
            )}
          </div>

          {/* Skills */}
          <div>
            <span className="block text-xs font-semibold text-[var(--color-text-secondary)] mb-1.5">
              Skills &amp; tools
            </span>
            <div className="flex gap-2 mb-2">
              <input
                type="text"
                value={skillInput}
                onChange={(e) => setSkillInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddSkill();
                  }
                }}
                placeholder="Add a skill (e.g. Docker, TypeScript)"
                className="flex-1 px-3 py-1.5 text-sm rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
              <button
                type="button"
                onClick={handleAddSkill}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium rounded-full border border-[var(--color-border-strong)] bg-[var(--color-surface-low)] text-[var(--color-text-primary)] hover:bg-[var(--color-surface-container)] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {skills.map((skill) => (
                <span
                  key={skill}
                  className="inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded-full bg-[var(--color-surface-low)] text-[var(--color-text-primary)] border border-[var(--color-border)]"
                >
                  {skill}
                  <button
                    type="button"
                    aria-label={`Remove ${skill}`}
                    onClick={() => handleRemoveSkill(skill)}
                    className="text-[var(--color-text-muted)] hover:text-[var(--color-error)] cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          {/* Study Preferences */}
          <div>
            <span className="block text-xs font-semibold text-[var(--color-text-secondary)] mb-1.5">
              Study preferences
            </span>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {STUDY_PREFERENCE_PRESETS.map((pref) => {
                const active = studyPreferences.includes(pref);
                return (
                  <button
                    key={pref}
                    type="button"
                    onClick={() => togglePreference(pref)}
                    className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)] border-[var(--color-secondary)]/40'
                        : 'bg-[var(--color-surface-low)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:bg-[var(--color-surface-container)]'
                    }`}
                  >
                    {pref}
                  </button>
                );
              })}
              {studyPreferences
                .filter((p) => !STUDY_PREFERENCE_PRESETS.includes(p))
                .map((customPref) => (
                  <button
                    key={customPref}
                    type="button"
                    onClick={() => togglePreference(customPref)}
                    className="px-3 py-1 rounded-full text-xs font-medium border bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)] border-[var(--color-secondary)]/40 cursor-pointer"
                  >
                    {customPref} ×
                  </button>
                ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={prefInput}
                onChange={(e) => setPrefInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddPreference();
                  }
                }}
                placeholder="Add custom study preference..."
                className="flex-1 px-3 py-1.5 text-sm rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
              <button
                type="button"
                onClick={handleAddPreference}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium rounded-full border border-[var(--color-border-strong)] bg-[var(--color-surface-low)] text-[var(--color-text-primary)] hover:bg-[var(--color-surface-container)] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>
          </div>

          {/* Availability Slots */}
          <div>
            <span className="block text-xs font-semibold text-[var(--color-text-secondary)] mb-2">
              Weekly availability windows *
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {AVAILABILITY_SLOTS.map((slot) => {
                const selected = availabilitySlots.includes(slot);
                return (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => toggleSlot(slot)}
                    className={`px-3 py-2 rounded-full text-xs font-medium font-mono-meta border text-left flex items-center justify-between transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)] border-[var(--color-accent)]/45'
                        : 'bg-[var(--color-surface-low)] text-[var(--color-text-muted)] border-[var(--color-border)] hover:bg-[var(--color-surface-container)]'
                    }`}
                  >
                    <span>{slot}</span>
                    {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>
            {errors.availabilitySlots && (
              <p className="text-xs text-[var(--color-error)] mt-1">
                {errors.availabilitySlots}
              </p>
            )}
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default ProfilePage;
