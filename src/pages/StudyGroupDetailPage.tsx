import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  Globe,
  ListChecks,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  MessageSquare,
  Paperclip,
  Plus,
  Send,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { ApiClientError, validateUploadFile } from '../services/apiClient';
import type {
  AuthUser,
  DocumentRecord,
  GroupJoinPolicy,
  GroupMemberSummary,
  GroupStatus,
  Student,
  StudyMode,
  UpdateGroupPayload,
  UploadProgressState,
} from '../types';
import {
  AvailabilityIndicator,
  ConfirmDialog,
  EmptyState,
  Modal,
  StatusBadge,
  SubjectBadge,
} from '../components/ui';

const STUDY_MODES: StudyMode[] = ['Online', 'In-Person', 'Hybrid'];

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

function memberSummaryToStudent(
  member: GroupMemberSummary,
  fallbackStudent?: Student
): Student {
  return {
    id: member.userId || member.id,
    name: member.name || fallbackStudent?.name || 'Campus Peer',
    email: member.email || fallbackStudent?.email || '',
    avatarInitials:
      member.avatarInitials || fallbackStudent?.avatarInitials || 'CP',
    branch: member.branch ?? fallbackStudent?.branch ?? 'Campus Peer',
    semester: member.semester ?? fallbackStudent?.semester ?? 1,
    bio: member.bio ?? fallbackStudent?.bio ?? '',
    subjects: member.subjects ?? fallbackStudent?.subjects ?? [],
    skills: fallbackStudent?.skills ?? [],
    studyPreferences: fallbackStudent?.studyPreferences ?? [],
    studyMode: member.studyMode ?? fallbackStudent?.studyMode ?? 'Hybrid',
    availabilitySlots:
      member.availabilitySlots ?? fallbackStudent?.availabilitySlots ?? [],
    isTutor: fallbackStudent?.isTutor ?? false,
    tutorProfile: fallbackStudent?.tutorProfile,
    gpa: fallbackStudent?.gpa,
    studentId: member.memberId ?? fallbackStudent?.studentId,
    academicYear: fallbackStudent?.academicYear,
    status: fallbackStudent?.status,
  };
}

interface AgendaNoteItem {
  id: string;
  authorName: string;
  kind: 'Agenda' | 'Note';
  text: string;
  timestamp: string;
  completed?: boolean;
}

function buildInitialDiscussion(
  subject: string,
  nextSession: string
): AgendaNoteItem[] {
  return [
    {
      id: 'init-1',
      authorName: 'Group Coordinator',
      kind: 'Agenda',
      text: `Warm-up recap on core ${subject} concepts and unresolved doubts from last session.`,
      timestamp: 'Pinned',
      completed: true,
    },
    {
      id: 'init-2',
      authorName: 'Group Coordinator',
      kind: 'Agenda',
      text: `Deep-dive practice walkthrough scheduled for ${nextSession}. Bring 1–2 questions to share.`,
      timestamp: '2 hours ago',
      completed: false,
    },
    {
      id: 'init-3',
      authorName: 'Peer Member',
      kind: 'Note',
      text: `Uploaded summary checklist and edge-case examples for ${subject} ahead of our next meetup.`,
      timestamp: 'Yesterday',
    },
  ];
}

interface EditGroupFormState {
  name: string;
  subject: string;
  description: string;
  schedule: string;
  studyMode: StudyMode;
  joinPolicy: GroupJoinPolicy;
  locationOrLink: string;
  maxMembers: string;
  nextSession: string;
  tags: string;
}

export function StudyGroupDetailPage() {
  const { groupId } = useParams<{ groupId: string }>();
  const navigate = useNavigate();
  const {
    groups,
    subjects,
    joinedGroupIds,
    joinGroup,
    leaveGroup,
    updateGroup,
    archiveGroup,
    deleteGroup,
    fetchGroupDetail,
    groupJoinRequests,
    loadGroupJoinRequests,
    submitGroupJoinRequest,
    respondGroupJoinRequest,
    listGroupAttachments,
    uploadGroupAttachment,
    getGroupAttachmentAccessUrl,
    deleteGroupAttachment,
    students,
    currentUser,
    connectedStudentIds,
    connectWithStudent,
    startConversationWith,
    sendMessage,
    addToast,
  } = useAppContext();

  const groupFromContext = useMemo(
    () => groups.find((g) => g.id === groupId),
    [groups, groupId]
  );

  const [detailMembers, setDetailMembers] = useState<GroupMemberSummary[]>([]);
  const [loadedGroupId, setLoadedGroupId] = useState<string | null>(null);
  const isLoadingDetail = Boolean(groupId && loadedGroupId !== groupId);

  const [discussionByGroup, setDiscussionByGroup] = useState<
    Record<string, AgendaNoteItem[]>
  >({});
  const [newEntryKind, setNewEntryKind] = useState<'Agenda' | 'Note'>('Agenda');
  const [newEntryText, setNewEntryText] = useState('');
  const [entryError, setEntryError] = useState('');
  const [previewMember, setPreviewMember] = useState<Student | null>(null);
  const [isMembershipPending, setIsMembershipPending] = useState(false);
  const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);
  const [joinRequestMessage, setJoinRequestMessage] = useState('');
  const [isSubmittingRequest, setIsSubmittingRequest] = useState(false);
  const [respondingRequestId, setRespondingRequestId] = useState<string | null>(
    null
  );
  const [messageTarget, setMessageTarget] = useState<Student | null>(null);
  const [messageDraft, setMessageDraft] = useState('');

  // Edit / Archive / Delete states
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editForm, setEditForm] = useState<EditGroupFormState | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isArchiveConfirmOpen, setIsArchiveConfirmOpen] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Group Attachments state
  const attachmentInputRef = useRef<HTMLInputElement | null>(null);
  const [attachments, setAttachments] = useState<DocumentRecord[]>([]);
  const [loadedAttachmentsGroupId, setLoadedAttachmentsGroupId] = useState<
    string | null
  >(null);
  const [attachmentsError, setAttachmentsError] = useState<string | null>(null);
  const [selectedAttachmentFile, setSelectedAttachmentFile] =
    useState<File | null>(null);
  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
  const [attachmentProgress, setAttachmentProgress] =
    useState<UploadProgressState | null>(null);
  const [attachmentUploadError, setAttachmentUploadError] = useState<
    string | null
  >(null);
  const [downloadingAttachmentId, setDownloadingAttachmentId] = useState<
    string | null
  >(null);
  const [deleteAttachmentTarget, setDeleteAttachmentTarget] =
    useState<DocumentRecord | null>(null);
  const [isDeletingAttachment, setIsDeletingAttachment] = useState(false);

  const group = groupFromContext;

  useEffect(() => {
    if (!groupId) return;
    let cancelled = false;
    void fetchGroupDetail(groupId)
      .then((detail) => {
        if (!cancelled) {
          setDetailMembers(detail.members);
        }
      })
      .catch(() => {
        // Fallback to context group if detail fetch fails
      })
      .finally(() => {
        if (!cancelled) {
          setLoadedGroupId(groupId);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [fetchGroupDetail, groupId]);

  const resolvedGroupId = group?.id;
  const resolvedGroupCreatorId = group?.creatorId;

  const isCreatorOrAdmin = Boolean(
    resolvedGroupId &&
      (resolvedGroupCreatorId === currentUser.id ||
        currentUser.role === 'ADMIN' ||
        currentUser.role === 'SUPER_ADMIN')
  );

  const canAccessAttachments = Boolean(
    resolvedGroupId &&
      (group?.isMember ||
        joinedGroupIds.includes(resolvedGroupId) ||
        group?.memberIds.includes(currentUser.id) ||
        detailMembers.some((m) => (m.userId || m.id) === currentUser.id) ||
        isCreatorOrAdmin)
  );

  useEffect(() => {
    if (!resolvedGroupId || !isCreatorOrAdmin) return;
    void loadGroupJoinRequests(resolvedGroupId).catch(() => {
      // Non-blocking: silent if creator has no requests or endpoint unavailable
    });
  }, [
    groupId,
    resolvedGroupId,
    resolvedGroupCreatorId,
    isCreatorOrAdmin,
    loadGroupJoinRequests,
  ]);

  const isLoadingAttachments = Boolean(
    resolvedGroupId &&
      canAccessAttachments &&
      loadedAttachmentsGroupId !== resolvedGroupId
  );

  useEffect(() => {
    if (!resolvedGroupId || !canAccessAttachments) {
      return;
    }
    let cancelled = false;
    void listGroupAttachments(resolvedGroupId)
      .then((items) => {
        if (!cancelled) {
          setAttachments(items);
          setAttachmentsError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setAttachmentsError(
            err instanceof Error
              ? err.message
              : 'Unable to load group attachments.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadedAttachmentsGroupId(resolvedGroupId);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [canAccessAttachments, listGroupAttachments, resolvedGroupId]);

  const currentUserStudent = useMemo(
    () => toStudentProfile(currentUser),
    [currentUser]
  );

  const memberRoster = useMemo(() => {
    if (!group) return [];
    const studentLookup = new Map<string, Student>();
    students.forEach((s) => studentLookup.set(s.id, s));
    studentLookup.set(currentUserStudent.id, currentUserStudent);

    const liveMembers =
      detailMembers.length > 0 ? detailMembers : group.members ?? [];

    if (liveMembers.length > 0) {
      return liveMembers.map((member) => {
        const uid = member.userId || member.id;
        const fallback = studentLookup.get(uid);
        return {
          student: memberSummaryToStudent(member, fallback),
          memberRole: member.memberRole,
          joinedAt: member.joinedAt,
        };
      });
    }

    return group.memberIds
      .map((id) => {
        const stu = studentLookup.get(id);
        if (!stu) return null;
        return {
          student: stu,
          memberRole: (id === group.creatorId
            ? 'CREATOR'
            : 'MEMBER') as GroupMemberSummary['memberRole'],
          joinedAt: '',
        };
      })
      .filter(
        (
          entry
        ): entry is {
          student: Student;
          memberRole: GroupMemberSummary['memberRole'];
          joinedAt: string;
        } => Boolean(entry)
      );
  }, [currentUserStudent, detailMembers, group, students]);

  const creatorName = useMemo(() => {
    if (!group) return '';
    if (group.creatorName) return group.creatorName;
    if (group.creatorId === currentUser.id) return `${currentUser.name} (You)`;
    const creatorMember = memberRoster.find(
      (entry) => entry.student.id === group.creatorId
    );
    if (creatorMember) return creatorMember.student.name;
    const creator = students.find((s) => s.id === group.creatorId);
    return creator ? creator.name : 'Campus Peer';
  }, [currentUser.id, currentUser.name, group, memberRoster, students]);

  const groupSubject = group?.subject;
  const subjectOptions = useMemo(() => {
    const set = new Set<string>();
    subjects.forEach((s) => {
      if (s.name) set.add(s.name);
    });
    if (groupSubject) set.add(groupSubject);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [groupSubject, subjects]);

  if (isLoadingDetail && !group) {
    return (
      <div className="flex min-h-[280px] flex-col items-center justify-center gap-3 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-8">
        <Loader2
          className="h-6 w-6 animate-spin text-[var(--color-info)]"
          aria-hidden="true"
        />
        <p className="text-sm font-medium text-[var(--color-text-secondary)]">
          Loading study group details...
        </p>
      </div>
    );
  }

  if (!group) {
    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => navigate('/student/groups')}
          className="inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-sm font-medium text-[var(--color-text-secondary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-low)] hover:text-[var(--color-info)] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to study groups</span>
        </button>

        <EmptyState
          icon={<Users className="h-8 w-8 text-[var(--color-text-muted)]" />}
          title="Study group not found"
          description="This study group may have been removed or the link may be incorrect."
          actionLabel="Back to study groups"
          onAction={() => navigate('/student/groups')}
        />
      </div>
    );
  }

  const effectivePolicy: GroupJoinPolicy =
    group.joinPolicy === 'RESTRICTED' ? 'RESTRICTED' : 'OPEN';
  const effectiveStatus: GroupStatus =
    group.status === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE';
  const isArchived = effectiveStatus === 'ARCHIVED';
  const isCreator = group.creatorId === currentUser.id;
  const isJoined =
    Boolean(group.isMember) ||
    joinedGroupIds.includes(group.id) ||
    group.memberIds.includes(currentUser.id) ||
    memberRoster.some((m) => m.student.id === currentUser.id);
  const memberCount = Math.max(
    group.memberIds.length,
    memberRoster.length,
    group.memberCount ?? 0
  );
  const capacityPct = Math.min(
    100,
    Math.round((memberCount / Math.max(1, group.maxMembers)) * 100)
  );
  const isFull = memberCount >= group.maxMembers;
  const isMeetingUrl = group.locationOrLink.startsWith('http');
  const currentGroupRequests = groupJoinRequests[group.id] ?? [];
  const pendingJoinRequests = currentGroupRequests.filter(
    (req) => req.status === 'PENDING'
  );
  const myPendingRequest =
    group.myJoinRequestStatus === 'PENDING' ||
    currentGroupRequests.some(
      (req) => req.userId === currentUser.id && req.status === 'PENDING'
    );

  const discussionItems =
    discussionByGroup[group.id] ??
    buildInitialDiscussion(group.subject, group.nextSession);

  const handleAddDiscussionItem = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newEntryText.trim();
    if (trimmed.length < 4) {
      setEntryError('Please enter at least 4 characters.');
      return;
    }

    const nextItem: AgendaNoteItem = {
      id: `item-${Date.now()}`,
      authorName: currentUser.name,
      kind: newEntryKind,
      text: trimmed,
      timestamp: 'Just now',
      completed: newEntryKind === 'Agenda' ? false : undefined,
    };

    setDiscussionByGroup((prev) => {
      const existing =
        prev[group.id] ??
        buildInitialDiscussion(group.subject, group.nextSession);
      return {
        ...prev,
        [group.id]: [nextItem, ...existing],
      };
    });

    setNewEntryText('');
    setEntryError('');
    addToast(
      newEntryKind === 'Agenda'
        ? 'Agenda item added to session plan.'
        : 'Study note posted to group.',
      'success'
    );
  };

  const handleToggleAgendaComplete = (itemId: string) => {
    setDiscussionByGroup((prev) => {
      const existing =
        prev[group.id] ??
        buildInitialDiscussion(group.subject, group.nextSession);
      return {
        ...prev,
        [group.id]: existing.map((item) =>
          item.id === itemId && item.kind === 'Agenda'
            ? { ...item, completed: !item.completed }
            : item
        ),
      };
    });
  };

  const handleMessageMember = (student: Student) => {
    if (student.id === currentUser.id) return;
    setPreviewMember(null);
    setMessageDraft('');
    setMessageTarget(student);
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

  const handleToggleMembership = async () => {
    if (isMembershipPending) return;
    setIsMembershipPending(true);
    try {
      if (isJoined) {
        await leaveGroup(group.id);
      } else {
        await joinGroup(group.id);
      }
      const detail = await fetchGroupDetail(group.id).catch(() => null);
      if (detail) setDetailMembers(detail.members);
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to update group membership.',
        'error'
      );
    } finally {
      setIsMembershipPending(false);
    }
  };

  const handleSubmitJoinRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmittingRequest) return;
    setIsSubmittingRequest(true);
    try {
      await submitGroupJoinRequest(group.id, joinRequestMessage.trim());
      setJoinRequestMessage('');
      setIsRequestModalOpen(false);
      await fetchGroupDetail(group.id).catch(() => {});
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to submit join request.',
        'error'
      );
    } finally {
      setIsSubmittingRequest(false);
    }
  };

  const handleRespondJoinRequest = async (
    requestId: string,
    status: 'APPROVED' | 'REJECTED'
  ) => {
    setRespondingRequestId(requestId);
    try {
      await respondGroupJoinRequest(group.id, requestId, status);
      const detail = await fetchGroupDetail(group.id).catch(() => null);
      if (detail) setDetailMembers(detail.members);
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to update join request.',
        'error'
      );
    } finally {
      setRespondingRequestId(null);
    }
  };

  const openEditModal = () => {
    setEditForm({
      name: group.name,
      subject: group.subject,
      description: group.description,
      schedule: group.schedule,
      studyMode: group.studyMode,
      joinPolicy: effectivePolicy,
      locationOrLink: group.locationOrLink,
      maxMembers: String(group.maxMembers),
      nextSession: group.nextSession,
      tags: group.tags.join(', '),
    });
    setEditError(null);
    setIsEditOpen(true);
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editForm || isSavingEdit) return;
    setEditError(null);

    if (editForm.name.trim().length < 3) {
      setEditError('Group name must be at least 3 characters.');
      return;
    }
    if (!editForm.subject.trim()) {
      setEditError('Subject is required.');
      return;
    }
    const parsedMax = Number(editForm.maxMembers);
    if (!Number.isInteger(parsedMax) || parsedMax < memberCount || parsedMax > 100) {
      setEditError(
        `Max members must be a whole number from ${Math.max(2, memberCount)} to 100.`
      );
      return;
    }

    const parsedTags = editForm.tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const matchedSubject = subjects.find(
      (s) => s.name.toLowerCase() === editForm.subject.trim().toLowerCase()
    );

    const payload: UpdateGroupPayload = {
      name: editForm.name.trim(),
      subject: editForm.subject.trim(),
      ...(matchedSubject ? { subjectId: matchedSubject.id } : {}),
      description: editForm.description.trim(),
      schedule: editForm.schedule.trim(),
      studyMode: editForm.studyMode,
      joinPolicy: editForm.joinPolicy,
      locationOrLink: editForm.locationOrLink.trim(),
      maxMembers: parsedMax,
      nextSession: editForm.nextSession.trim(),
      tags: parsedTags,
    };

    setIsSavingEdit(true);
    try {
      await updateGroup(group.id, payload);
      const detail = await fetchGroupDetail(group.id).catch(() => null);
      if (detail) setDetailMembers(detail.members);
      setIsEditOpen(false);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : 'Unable to update study group.'
      );
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleArchiveConfirm = async () => {
    if (isArchiving) return;
    setIsArchiving(true);
    try {
      await archiveGroup(group.id);
      const detail = await fetchGroupDetail(group.id).catch(() => null);
      if (detail) setDetailMembers(detail.members);
      setIsArchiveConfirmOpen(false);
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to archive study group.',
        'error'
      );
    } finally {
      setIsArchiving(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (isDeleting) return;
    setIsDeleting(true);
    try {
      await deleteGroup(group.id);
      setIsDeleteConfirmOpen(false);
      navigate('/student/groups');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to delete study group.',
        'error'
      );
      setIsDeleting(false);
    }
  };

  const canDeleteAttachment = (doc: DocumentRecord) => {
    if (currentUser.role === 'SUPER_ADMIN' || currentUser.role === 'ADMIN') {
      return true;
    }
    if (isCreator) return true;
    return Boolean(doc.uploadedBy && doc.uploadedBy === currentUser.id);
  };

  const handleUploadAttachmentSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isUploadingAttachment) return;
    setAttachmentUploadError(null);

    if (!selectedAttachmentFile) {
      setAttachmentUploadError('Please select a file to attach.');
      return;
    }

    const validationError = validateUploadFile(selectedAttachmentFile, 'general');
    if (validationError) {
      setAttachmentUploadError(validationError);
      return;
    }

    setIsUploadingAttachment(true);
    setAttachmentProgress({
      phase: 'presigning',
      percent: 0,
      label: 'Requesting presigned URL...',
    });

    try {
      const uploaded = await uploadGroupAttachment(
        group.id,
        selectedAttachmentFile,
        setAttachmentProgress
      );
      setAttachments((prev) => [
        uploaded,
        ...prev.filter((item) => item.id !== uploaded.id),
      ]);
      setSelectedAttachmentFile(null);
      if (attachmentInputRef.current) {
        attachmentInputRef.current.value = '';
      }
    } catch (err) {
      const message =
        err instanceof ApiClientError && err.code === 'S3_NOT_CONFIGURED'
          ? 'AWS S3 storage is not configured on the backend (S3_NOT_CONFIGURED). Configure AWS_S3_BUCKET and AWS credentials to enable group file uploads.'
          : err instanceof Error
            ? err.message
            : 'Unable to upload attachment to S3.';
      setAttachmentUploadError(message);
      addToast(message, 'error');
    } finally {
      setIsUploadingAttachment(false);
      setAttachmentProgress(null);
    }
  };

  const handleDownloadAttachment = async (doc: DocumentRecord) => {
    setDownloadingAttachmentId(doc.id);
    try {
      const { url } = await getGroupAttachmentAccessUrl(
        doc.id,
        doc.originalFilename
      );
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      const message =
        err instanceof ApiClientError && err.code === 'S3_NOT_CONFIGURED'
          ? 'AWS S3 storage is not configured on the backend (S3_NOT_CONFIGURED).'
          : err instanceof Error
            ? err.message
            : 'Unable to generate presigned download URL.';
      addToast(message, 'error');
    } finally {
      setDownloadingAttachmentId(null);
    }
  };

  const handleConfirmDeleteAttachment = async () => {
    if (!deleteAttachmentTarget || isDeletingAttachment) return;
    setIsDeletingAttachment(true);
    try {
      await deleteGroupAttachment(group.id, deleteAttachmentTarget.id);
      setAttachments((prev) =>
        prev.filter((item) => item.id !== deleteAttachmentTarget.id)
      );
      setDeleteAttachmentTarget(null);
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to delete attachment.',
        'error'
      );
    } finally {
      setIsDeletingAttachment(false);
    }
  };

  const isPreviewConnected = previewMember
    ? connectedStudentIds.includes(previewMember.id)
    : false;

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb Action */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate('/student/groups')}
          className="inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-sm font-medium text-[var(--color-text-secondary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-low)] hover:text-[var(--color-info)] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to study groups</span>
        </button>

        {isCreatorOrAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openEditModal}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-secondary)]/55 bg-[var(--color-secondary-container)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-on-secondary-container)] transition-colors hover:bg-[var(--color-secondary)] cursor-pointer"
            >
              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Edit Group</span>
            </button>

            {!isArchived && (
              <button
                type="button"
                onClick={() => setIsArchiveConfirmOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-low)] cursor-pointer"
              >
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Archive</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsDeleteConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-on-error-container)] transition-opacity hover:opacity-90 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Delete</span>
            </button>
          </div>
        )}
      </div>

      {/* Archived Banner */}
      {isArchived && (
        <div className="flex items-start gap-3 rounded-[var(--radius-card)] border border-[var(--color-border-strong)] bg-[var(--color-surface-container)] p-4 text-xs text-[var(--color-text-secondary)]">
          <Archive className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-text-muted)]" />
          <div>
            <p className="font-semibold text-[var(--color-text-primary)]">
              This study group is archived
            </p>
            <p className="mt-0.5">
              Archived groups remain readable for reference, but new joins and
              join requests are closed.
            </p>
          </div>
        </div>
      )}

      {/* Group Header Card */}
      <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)] p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <SubjectBadge label={group.subject} size="md" />
              <StatusBadge status={group.studyMode} />

              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                  effectivePolicy === 'RESTRICTED'
                    ? 'border-[var(--color-warning)]/35 bg-[var(--color-warning-soft)] text-[var(--color-text-primary)]'
                    : 'border-[var(--color-accent)]/45 bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]'
                }`}
              >
                {effectivePolicy === 'RESTRICTED' ? (
                  <Lock className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <Globe className="h-3 w-3" aria-hidden="true" />
                )}
                <span>
                  {effectivePolicy === 'RESTRICTED'
                    ? 'Restricted · Approval Required'
                    : 'Open Join'}
                </span>
              </span>

              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                  isArchived
                    ? 'border-[var(--color-border-strong)] bg-[var(--color-surface-container)] text-[var(--color-text-muted)]'
                    : 'border-[var(--color-primary)]/35 bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]'
                }`}
              >
                {isArchived && <Archive className="h-3 w-3" aria-hidden="true" />}
                <span>{effectiveStatus}</span>
              </span>

              {isJoined && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-accent-soft)] border border-[var(--color-accent)]/40 px-2.5 py-0.5 text-xs font-semibold text-[var(--color-on-tertiary-container)]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Joined
                </span>
              )}
            </div>

            <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[var(--color-text-primary)]">
              {group.name}
            </h1>

            <p className="text-sm text-[var(--color-text-muted)]">
              Created by{' '}
              <span className="font-medium text-[var(--color-text-secondary)]">
                {creatorName}
              </span>
              {group.branch ? ` · ${group.branch}` : ''}
              {group.semester ? ` · Sem ${group.semester}` : ''}
            </p>
          </div>

          <div className="flex flex-col items-stretch gap-3 sm:min-w-[240px]">
            {/* Capacity Bar */}
            <div className="rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-3">
              <div className="mb-1.5 flex items-center justify-between text-xs font-semibold">
                <span className="text-[var(--color-text-secondary)]">
                  Member capacity
                </span>
                <span
                  className={`font-mono-meta ${
                    isFull
                      ? 'text-[var(--color-warning)]'
                      : 'text-[var(--color-text-primary)]'
                  }`}
                >
                  {memberCount} / {group.maxMembers} members
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--color-border)]">
                <div
                  className={`h-full rounded-full transition-all duration-[120ms] ease-out ${
                    isFull ? 'bg-[var(--color-accent)]' : 'bg-[var(--color-primary)]'
                  }`}
                  style={{ width: `${capacityPct}%` }}
                />
              </div>
            </div>

            {/* JoinPolicy-specific membership actions */}
            {isArchived ? (
              <div className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-container)] px-4 py-2.5 text-xs font-semibold text-[var(--color-text-muted)]">
                <Archive className="h-3.5 w-3.5" />
                <span>Archived (Read-only)</span>
              </div>
            ) : isJoined ? (
              isCreator ? (
                <div className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[var(--color-primary)]/40 bg-[var(--color-primary-container)] px-4 py-2.5 text-xs font-semibold text-[var(--color-on-primary-container)]">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>You host this group</span>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isMembershipPending}
                  onClick={() => void handleToggleMembership()}
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2.5 text-sm font-semibold text-[var(--color-text-secondary)] transition-colors duration-[120ms] ease-out hover:border-[var(--color-error)] hover:bg-[var(--color-error-container)] hover:text-[var(--color-on-error-container)] disabled:opacity-60 cursor-pointer"
                >
                  <LogOut className="h-4 w-4" />
                  <span>{isMembershipPending ? 'Updating...' : 'Leave group'}</span>
                </button>
              )
            ) : effectivePolicy === 'OPEN' ? (
              <button
                type="button"
                disabled={isFull || isMembershipPending}
                onClick={() => void handleToggleMembership()}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                <UserPlus className="h-4 w-4" />
                <span>
                  {isFull
                    ? 'Group is full'
                    : isMembershipPending
                      ? 'Joining...'
                      : 'Join study group'}
                </span>
              </button>
            ) : myPendingRequest ? (
              <span className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[var(--color-secondary)]/50 bg-[var(--color-secondary-container)] px-4 py-2.5 text-xs font-semibold text-[var(--color-on-secondary-container)]">
                <Clock className="h-3.5 w-3.5" />
                <span>Join request pending approval</span>
              </span>
            ) : (
              <button
                type="button"
                disabled={isFull}
                onClick={() => setIsRequestModalOpen(true)}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-4 w-4" />
                <span>{isFull ? 'Group is full' : 'Request to join'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Content Two-Column Layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Left Column: Details + Agenda */}
        <div className="space-y-6 lg:col-span-2">
          {/* Description & Tags */}
          <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)] p-5">
            <h2 className="font-display text-lg font-bold tracking-tight text-[var(--color-text-primary)]">
              About this group
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--color-text-secondary)]">
              {group.description || 'No description provided yet.'}
            </p>

            {group.tags.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-4">
                <Tag className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
                {group.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-text-secondary)]"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* Schedule & Location + Next Session */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)] p-5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--color-text-muted)]">
                <Clock className="h-4 w-4 text-[var(--color-info)]" />
                <span>Schedule &amp; location</span>
              </div>
              <p className="font-mono-meta mt-2.5 text-sm font-semibold text-[var(--color-text-primary)]">
                {group.schedule}
              </p>
              <div className="mt-2 flex items-start gap-2 text-xs text-[var(--color-text-secondary)]">
                {isMeetingUrl ? (
                  <Video className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-info)]" />
                ) : (
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-info)]" />
                )}
                {isMeetingUrl ? (
                  <a
                    href={group.locationOrLink}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 break-all font-medium text-[var(--color-info)] hover:underline"
                  >
                    <span>{group.locationOrLink}</span>
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                ) : (
                  <span>{group.locationOrLink}</span>
                )}
              </div>
            </div>

            <div className="rounded-[var(--radius-card)] border border-[var(--color-secondary)]/50 bg-[var(--color-secondary-container)] shadow-[var(--shadow-card)] p-5 text-[var(--color-on-secondary-container)]">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Calendar className="h-4 w-4" />
                <span>Next session</span>
              </div>
              <p className="font-mono-meta mt-2.5 text-base font-bold">
                {group.nextSession}
              </p>
              <p className="mt-1 text-xs opacity-90">
                Mode: <span className="font-semibold">{group.studyMode}</span> ·{' '}
                <span className="font-mono-meta">{memberCount}</span> peers
                confirmed
              </p>
            </div>
          </div>

          {/* Interactive Group Discussion & Session Agenda */}
          <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ListChecks className="h-5 w-5 text-[var(--color-info)]" />
                <h2 className="font-display text-lg font-bold tracking-tight text-[var(--color-text-primary)]">
                  Session agenda &amp; study notes
                </h2>
              </div>
              <span className="font-mono-meta text-xs text-[var(--color-text-muted)]">
                {discussionItems.length} items
              </span>
            </div>

            {/* Add Agenda / Note Form */}
            <form
              onSubmit={handleAddDiscussionItem}
              className="mt-4 space-y-2.5 rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--color-text-secondary)]">
                  Add to upcoming session
                </span>
                <div className="inline-flex rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-0.5">
                  {(['Agenda', 'Note'] as const).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => setNewEntryKind(kind)}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition-colors duration-[120ms] ease-out ${
                        newEntryKind === kind
                          ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                          : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
                      }`}
                    >
                      {kind === 'Agenda' ? 'Agenda item' : 'Study note'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={newEntryText}
                  onChange={(e) => {
                    setNewEntryText(e.target.value);
                    if (entryError) setEntryError('');
                  }}
                  placeholder={
                    newEntryKind === 'Agenda'
                      ? 'Add a topic or problem set for the next session...'
                      : 'Share a quick resource link, formula reminder, or note...'
                  }
                  className="flex-1 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none transition-colors duration-[120ms] ease-out focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-[var(--color-on-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)]"
                >
                  <Plus className="h-4 w-4" />
                  <span>Post</span>
                </button>
              </div>
              {entryError && (
                <p className="text-xs text-[var(--color-error)]">
                  {entryError}
                </p>
              )}
            </form>

            {/* Items List */}
            <div className="mt-4 space-y-2.5">
              {discussionItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start justify-between gap-3 rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-3.5 transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-low)]"
                >
                  <div className="flex items-start gap-3">
                    {item.kind === 'Agenda' ? (
                      <button
                        type="button"
                        onClick={() => handleToggleAgendaComplete(item.id)}
                        aria-label={
                          item.completed
                            ? 'Mark agenda item incomplete'
                            : 'Mark agenda item complete'
                        }
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors duration-[120ms] ease-out ${
                          item.completed
                            ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]'
                            : 'border-[var(--color-border-strong)] bg-[var(--color-surface-lowest)] hover:border-[var(--color-primary)]'
                        }`}
                      >
                        {item.completed && <CheckCircle2 className="h-3.5 w-3.5" />}
                      </button>
                    ) : (
                      <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]">
                        <Sparkles className="h-3 w-3" />
                      </div>
                    )}

                    <div>
                      <p
                        className={`text-sm ${
                          item.completed
                            ? 'text-[var(--color-text-muted)] line-through'
                            : 'text-[var(--color-text-primary)]'
                        }`}
                      >
                        {item.text}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
                        <span className="rounded-full bg-[var(--color-surface-container)] px-2 py-0.5 font-medium text-[var(--color-text-secondary)]">
                          {item.kind}
                        </span>
                        <span>{item.authorName}</span>
                        <span>·</span>
                        <span className="font-mono-meta">{item.timestamp}</span>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Group Attachments (Private S3 Files) */}
          <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Paperclip className="h-5 w-5 text-[var(--color-info)]" />
                <h2 className="font-display text-lg font-bold tracking-tight text-[var(--color-text-primary)]">
                  Group attachments
                </h2>
              </div>
              {canAccessAttachments && (
                <span className="font-mono-meta rounded-full bg-[var(--color-surface-container)] px-2.5 py-0.5 text-xs font-semibold text-[var(--color-text-secondary)]">
                  {attachments.length} file{attachments.length === 1 ? '' : 's'}
                </span>
              )}
            </div>

            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              Private study files, slides, and practice sheets shared securely with active group members via Amazon S3.
            </p>

            {!canAccessAttachments ? (
              <div className="mt-4 flex items-start gap-2.5 rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-3.5 text-xs text-[var(--color-text-secondary)]">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-text-muted)]" />
                <span>
                  Join this study group to view, download, or upload shared group attachments.
                </span>
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                {!isArchived && (
                  <form
                    onSubmit={handleUploadAttachmentSubmit}
                    className="space-y-3 rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-3.5"
                  >
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                      <input
                        ref={attachmentInputRef}
                        type="file"
                        aria-label="Choose group attachment file"
                        accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.png,.jpg,.jpeg"
                        disabled={isUploadingAttachment}
                        onChange={(e) => {
                          setSelectedAttachmentFile(e.target.files?.[0] ?? null);
                          setAttachmentUploadError(null);
                        }}
                        className="block flex-1 text-xs text-[var(--color-text-secondary)] file:mr-3 file:rounded-full file:border-0 file:bg-[var(--color-secondary-container)] file:px-3.5 file:py-1.5 file:text-xs file:font-semibold file:text-[var(--color-on-secondary-container)] hover:file:bg-[var(--color-secondary)] cursor-pointer"
                      />
                      <button
                        type="submit"
                        disabled={isUploadingAttachment || !selectedAttachmentFile}
                        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer"
                      >
                        {isUploadingAttachment ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {isUploadingAttachment
                            ? attachmentProgress?.label ?? 'Uploading...'
                            : 'Upload attachment'}
                        </span>
                      </button>
                    </div>

                    <p className="text-[11px] text-[var(--color-text-muted)]">
                      Allowed: .pdf, .doc, .docx, .ppt, .pptx, .txt, .png, .jpg (max 25 MB).
                    </p>

                    {isUploadingAttachment && attachmentProgress && (
                      <div className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-3 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                          <span className="text-[var(--color-text-primary)]">
                            {attachmentProgress.label}
                          </span>
                          <span className="font-mono-meta tabular-nums text-[var(--color-info)]">
                            {attachmentProgress.percent}%
                          </span>
                        </div>
                        <div
                          role="progressbar"
                          aria-label={attachmentProgress.label}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={attachmentProgress.percent}
                          className="h-2 w-full overflow-hidden rounded-full bg-[var(--color-surface-container)]"
                        >
                          <div
                            className="h-full rounded-full bg-[var(--color-primary)] transition-all duration-150 ease-out"
                            style={{ width: `${attachmentProgress.percent}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {attachmentUploadError && (
                      <div
                        role="alert"
                        className="flex items-start gap-2 rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3 py-2 text-xs font-medium text-[var(--color-on-error-container)]"
                      >
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{attachmentUploadError}</span>
                      </div>
                    )}
                  </form>
                )}

                {attachmentsError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{attachmentsError}</span>
                  </div>
                )}

                {isLoadingAttachments ? (
                  <div className="flex items-center gap-2 py-3 text-xs text-[var(--color-text-muted)]">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Loading group attachments...</span>
                  </div>
                ) : attachments.length === 0 ? (
                  <p className="text-xs text-[var(--color-text-muted)]">
                    No files attached to this study group yet.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {attachments.map((doc) => {
                      const isDownloading = downloadingAttachmentId === doc.id;
                      const showDelete = canDeleteAttachment(doc);
                      const uploadedDate = (
                        doc.uploadTimestamp ??
                        doc.createdAt ??
                        ''
                      ).slice(0, 10);

                      return (
                        <div
                          key={doc.id}
                          className="flex flex-col gap-3 rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-3.5 transition-colors hover:bg-[var(--color-surface-low)] sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="flex min-w-0 items-start gap-3">
                            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]">
                              <FileText className="h-4 w-4" aria-hidden="true" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="truncate text-sm font-semibold text-[var(--color-text-primary)]">
                                  {doc.originalFilename}
                                </p>
                                {doc.approvalStatus &&
                                  doc.approvalStatus !== 'APPROVED' && (
                                    <span
                                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                                        doc.approvalStatus === 'REJECTED'
                                          ? 'border-[var(--color-error)]/30 bg-[var(--color-error-container)] text-[var(--color-on-error-container)]'
                                          : 'border-[var(--color-warning)]/35 bg-[var(--color-warning-soft)] text-[var(--color-text-primary)]'
                                      }`}
                                    >
                                      {doc.approvalStatus}
                                    </span>
                                  )}
                              </div>
                              <p className="mt-0.5 text-xs text-[var(--color-text-muted)] tabular-nums">
                                {doc.fileSizeLabel || `${doc.fileSizeBytes} B`}
                                {doc.uploadedByName ? ` · ${doc.uploadedByName}` : ''}
                                {uploadedDate ? ` · ${uploadedDate}` : ''}
                              </p>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            <button
                              type="button"
                              disabled={isDownloading}
                              onClick={() => void handleDownloadAttachment(doc)}
                              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-primary-container)] disabled:opacity-60 cursor-pointer"
                            >
                              {isDownloading ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              <span>{isDownloading ? 'Opening...' : 'Download'}</span>
                            </button>

                            {showDelete && (
                              <button
                                type="button"
                                onClick={() => setDeleteAttachmentTarget(doc)}
                                aria-label={`Delete ${doc.originalFilename}`}
                                className="inline-flex items-center justify-center rounded-full border border-[var(--color-error)]/25 bg-[var(--color-error-container)] p-1.5 text-[var(--color-on-error-container)] hover:opacity-90 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Join Requests (Host/Admin) + Members Roster */}
        <aside className="space-y-4">
          {isCreatorOrAdmin && (
            <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)] p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <UserPlus className="h-4 w-4 text-[var(--color-info)]" />
                  <h2 className="font-display text-lg font-bold tracking-tight text-[var(--color-text-primary)]">
                    Join requests
                  </h2>
                </div>
                <span className="font-mono-meta rounded-full bg-[var(--color-secondary-container)] px-2.5 py-0.5 text-xs font-semibold text-[var(--color-on-secondary-container)]">
                  {pendingJoinRequests.length} pending
                </span>
              </div>

              {currentGroupRequests.length === 0 ? (
                <p className="mt-3 text-xs text-[var(--color-text-muted)]">
                  No join requests yet for this study group.
                </p>
              ) : (
                <div className="mt-4 space-y-2.5">
                  {currentGroupRequests.map((req) => {
                    const isPending = req.status === 'PENDING';
                    const isBusy = respondingRequestId === req.id;

                    return (
                      <div
                        key={req.id}
                        className="rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-[var(--color-text-primary)]">
                              {req.userName || req.memberId || req.userId}
                            </p>
                            {(req.branch || req.semester) && (
                              <p className="text-[11px] text-[var(--color-text-muted)]">
                                {req.branch ?? 'Student'}
                                {req.semester ? ` · Sem ${req.semester}` : ''}
                              </p>
                            )}
                          </div>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              req.status === 'APPROVED'
                                ? 'bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]'
                                : req.status === 'REJECTED'
                                  ? 'bg-[var(--color-error-container)] text-[var(--color-on-error-container)]'
                                  : 'bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]'
                            }`}
                          >
                            {req.status}
                          </span>
                        </div>

                        {req.message && (
                          <p className="text-xs text-[var(--color-text-secondary)]">
                            “{req.message}”
                          </p>
                        )}

                        {isPending && (
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleRespondJoinRequest(req.id, 'APPROVED')
                              }
                              className="inline-flex flex-1 items-center justify-center gap-1 rounded-full bg-[var(--color-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleRespondJoinRequest(req.id, 'REJECTED')
                              }
                              className="inline-flex flex-1 items-center justify-center gap-1 rounded-full border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-error-container)] hover:opacity-90 disabled:opacity-60 cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                              <span>Decline</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[var(--color-info)]" />
                <h2 className="font-display text-lg font-bold tracking-tight text-[var(--color-text-primary)]">
                  Members roster
                </h2>
              </div>
              <span className="font-mono-meta rounded-full bg-[var(--color-surface-container)] px-2.5 py-0.5 text-xs font-semibold text-[var(--color-text-secondary)]">
                {memberRoster.length}
              </span>
            </div>

            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              Click any peer to preview their profile or send a message.
            </p>

            {memberRoster.length === 0 ? (
              <p className="mt-4 text-xs text-[var(--color-text-muted)]">
                Member details are loading or unavailable.
              </p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {memberRoster.map(({ student: member, memberRole }) => {
                  const isSelf = member.id === currentUser.id;
                  const isMemberCreator =
                    memberRole === 'CREATOR' || member.id === group.creatorId;

                  return (
                    <div
                      key={member.id}
                      className="flex items-center justify-between gap-2 rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-2.5 transition-colors duration-[120ms] ease-out hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-low)]"
                    >
                      <button
                        type="button"
                        onClick={() => setPreviewMember(member)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                      >
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-secondary-container)] text-xs font-bold text-[var(--color-on-secondary-container)]">
                          {member.avatarInitials}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-semibold text-[var(--color-text-primary)]">
                              {member.name}
                            </span>
                            {isSelf && (
                              <span className="rounded-full bg-[var(--color-surface-container)] px-2 py-0.5 text-[10px] font-semibold text-[var(--color-text-muted)]">
                                You
                              </span>
                            )}
                            {isMemberCreator && (
                              <span className="rounded-full bg-[var(--color-primary-container)] px-2 py-0.5 text-[10px] font-semibold text-[var(--color-on-primary-container)]">
                                Host
                              </span>
                            )}
                          </div>
                          <p className="truncate text-xs text-[var(--color-text-muted)]">
                            {member.studentId
                              ? `${member.studentId} · `
                              : ''}
                            {member.branch} ·{' '}
                            <span className="font-mono-meta">
                              Sem {member.semester}
                            </span>
                          </p>
                        </div>
                      </button>

                      {!isSelf && (
                        <button
                          type="button"
                          onClick={() => handleMessageMember(member)}
                          title={`Message ${member.name}`}
                          className="rounded-full p-2 text-[var(--color-text-muted)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] hover:text-[var(--color-info)] cursor-pointer"
                        >
                          <MessageSquare className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </aside>
      </div>

      {/* Edit Group Modal */}
      <Modal
        isOpen={isEditOpen}
        onClose={() => {
          if (!isSavingEdit) setIsEditOpen(false);
        }}
        title="Edit study group"
        subtitle="Update schedule, capacity, location, or join policy."
        maxWidth="lg"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={isSavingEdit}
              onClick={() => setIsEditOpen(false)}
              className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-xs font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-low)] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="edit-study-group-form"
              disabled={isSavingEdit}
              className="rounded-full bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
            >
              {isSavingEdit ? 'Saving...' : 'Save changes'}
            </button>
          </div>
        }
      >
        {editForm && (
          <form
            id="edit-study-group-form"
            onSubmit={handleEditSubmit}
            className="space-y-4"
          >
            {editError && (
              <div className="rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]">
                {editError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                  Group name *
                </label>
                <input
                  type="text"
                  required
                  value={editForm.name}
                  onChange={(e) =>
                    setEditForm((prev) =>
                      prev ? { ...prev, name: e.target.value } : prev
                    )
                  }
                  className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                  Subject *
                </label>
                {subjectOptions.length > 0 ? (
                  <select
                    value={editForm.subject}
                    onChange={(e) =>
                      setEditForm((prev) =>
                        prev ? { ...prev, subject: e.target.value } : prev
                      )
                    }
                    className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                  >
                    {subjectOptions.map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    required
                    value={editForm.subject}
                    onChange={(e) =>
                      setEditForm((prev) =>
                        prev ? { ...prev, subject: e.target.value } : prev
                      )
                    }
                    className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                  />
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                  Study mode
                </label>
                <select
                  value={editForm.studyMode}
                  onChange={(e) =>
                    setEditForm((prev) =>
                      prev
                        ? { ...prev, studyMode: e.target.value as StudyMode }
                        : prev
                    )
                  }
                  className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                >
                  {STUDY_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                  Join policy
                </label>
                <select
                  value={editForm.joinPolicy}
                  onChange={(e) =>
                    setEditForm((prev) =>
                      prev
                        ? {
                            ...prev,
                            joinPolicy: e.target.value as GroupJoinPolicy,
                          }
                        : prev
                    )
                  }
                  className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                >
                  <option value="OPEN">OPEN — Instant Join</option>
                  <option value="RESTRICTED">
                    RESTRICTED — Creator/Admin Approval Required
                  </option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                  Description
                </label>
                <textarea
                  rows={3}
                  value={editForm.description}
                  onChange={(e) =>
                    setEditForm((prev) =>
                      prev ? { ...prev, description: e.target.value } : prev
                    )
                  }
                  className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                  Weekly schedule
                </label>
                <input
                  type="text"
                  value={editForm.schedule}
                  onChange={(e) =>
                    setEditForm((prev) =>
                      prev ? { ...prev, schedule: e.target.value } : prev
                    )
                  }
                  className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                  Next session
                </label>
                <input
                  type="text"
                  value={editForm.nextSession}
                  onChange={(e) =>
                    setEditForm((prev) =>
                      prev ? { ...prev, nextSession: e.target.value } : prev
                    )
                  }
                  className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                  Location or meeting link
                </label>
                <input
                  type="text"
                  value={editForm.locationOrLink}
                  onChange={(e) =>
                    setEditForm((prev) =>
                      prev ? { ...prev, locationOrLink: e.target.value } : prev
                    )
                  }
                  className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                  Max members (min {Math.max(2, memberCount)})
                </label>
                <input
                  type="number"
                  min={Math.max(2, memberCount)}
                  max={100}
                  value={editForm.maxMembers}
                  onChange={(e) =>
                    setEditForm((prev) =>
                      prev ? { ...prev, maxMembers: e.target.value } : prev
                    )
                  }
                  className="font-mono-meta w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                  Topic tags (comma-separated)
                </label>
                <input
                  type="text"
                  value={editForm.tags}
                  onChange={(e) =>
                    setEditForm((prev) =>
                      prev ? { ...prev, tags: e.target.value } : prev
                    )
                  }
                  className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                />
              </div>
            </div>
          </form>
        )}
      </Modal>

      {/* Archive ConfirmDialog */}
      <ConfirmDialog
        isOpen={isArchiveConfirmOpen}
        onClose={() => {
          if (!isArchiving) setIsArchiveConfirmOpen(false);
        }}
        onConfirm={() => {
          void handleArchiveConfirm();
        }}
        title="Archive Study Group"
        message={`Archive "${group.name}"? Archived groups remain visible in Created/Joined views as read-only and stop accepting new members.`}
        confirmLabel={isArchiving ? 'Archiving...' : 'Archive Group'}
        variant="primary"
      />

      {/* Delete ConfirmDialog */}
      <ConfirmDialog
        isOpen={isDeleteConfirmOpen}
        onClose={() => {
          if (!isDeleting) setIsDeleteConfirmOpen(false);
        }}
        onConfirm={() => {
          void handleDeleteConfirm();
        }}
        title="Delete Study Group"
        message={`Permanently delete "${group.name}"? All memberships and join requests for this group will be removed.`}
        confirmLabel={isDeleting ? 'Deleting...' : 'Delete Group'}
        variant="danger"
      />

      {/* Delete Attachment ConfirmDialog */}
      <ConfirmDialog
        isOpen={Boolean(deleteAttachmentTarget)}
        onClose={() => {
          if (!isDeletingAttachment) setDeleteAttachmentTarget(null);
        }}
        onConfirm={() => {
          void handleConfirmDeleteAttachment();
        }}
        title="Delete Group Attachment"
        message={
          deleteAttachmentTarget
            ? `Permanently delete "${deleteAttachmentTarget.originalFilename}" from this study group and S3?`
            : ''
        }
        confirmLabel={isDeletingAttachment ? 'Deleting...' : 'Delete Attachment'}
        variant="danger"
      />

      {/* Member Profile Preview Modal */}
      <Modal
        isOpen={Boolean(previewMember)}
        onClose={() => setPreviewMember(null)}
        title={previewMember?.name ?? 'Member profile'}
        subtitle={
          previewMember
            ? `${previewMember.branch} · Semester ${previewMember.semester}`
            : undefined
        }
        maxWidth="md"
        footer={
          previewMember ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPreviewMember(null)}
                className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3.5 py-2 text-sm font-medium text-[var(--color-text-secondary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-low)]"
              >
                Close
              </button>
              {previewMember.id !== currentUser.id && (
                <>
                  <button
                    type="button"
                    disabled={isPreviewConnected}
                    onClick={() => connectWithStudent(previewMember.id)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors duration-[120ms] ease-out ${
                      isPreviewConnected
                        ? 'bg-[var(--color-tertiary-container)] text-[var(--color-on-tertiary-container)]'
                        : 'border border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] hover:bg-[var(--color-surface-low)]'
                    }`}
                  >
                    {isPreviewConnected ? (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        <span>Connected</span>
                      </>
                    ) : (
                      <>
                        <UserPlus className="h-4 w-4" />
                        <span>Connect</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMessageMember(previewMember)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-3.5 py-2 text-sm font-semibold text-[var(--color-on-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] cursor-pointer"
                  >
                    <MessageSquare className="h-4 w-4" />
                    <span>Message</span>
                  </button>
                </>
              )}
            </div>
          ) : undefined
        }
      >
        {previewMember && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-primary)] text-sm font-bold text-[var(--color-on-primary)]">
                {previewMember.avatarInitials}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[var(--color-text-primary)]">
                    {previewMember.name}
                  </span>
                  <StatusBadge status={previewMember.studyMode} />
                </div>
                {previewMember.email && (
                  <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                    {previewMember.email}
                  </p>
                )}
                {previewMember.gpa && (
                  <p className="font-mono-meta mt-0.5 text-xs text-[var(--color-text-muted)]">
                    CGPA {previewMember.gpa}
                  </p>
                )}
              </div>
            </div>

            <p className="text-sm leading-relaxed text-[var(--color-text-secondary)]">
              {previewMember.bio || 'No bio added yet.'}
            </p>

            {(previewMember.subjects ?? []).length > 0 && (
              <div>
                <h4 className="mb-1.5 text-xs font-semibold text-[var(--color-text-muted)]">
                  Subjects
                </h4>
                <div className="flex flex-wrap gap-1.5">
                  {previewMember.subjects.map((subj) => (
                    <SubjectBadge key={subj} label={subj} size="sm" />
                  ))}
                </div>
              </div>
            )}

            <div>
              <h4 className="mb-1.5 text-xs font-semibold text-[var(--color-text-muted)]">
                Availability
              </h4>
              <AvailabilityIndicator
                slots={previewMember.availabilitySlots ?? []}
                maxVisible={(previewMember.availabilitySlots ?? []).length}
              />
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
            ? `${messageTarget.branch} · Semester ${messageTarget.semester}${messageTarget.email ? ` · ${messageTarget.email}` : ''}`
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
              form="group-peer-message-form"
              disabled={!messageDraft.trim()}
              className="rounded-full bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:opacity-50 cursor-pointer"
            >
              Send note
            </button>
          </div>
        }
      >
        <form
          id="group-peer-message-form"
          onSubmit={handleSendPeerMessage}
          className="space-y-3"
        >
          <p className="text-xs text-[var(--color-text-muted)]">
            Send a direct study note or coordinate session prep with this group
            member.
          </p>
          <textarea
            rows={3}
            value={messageDraft}
            onChange={(e) => setMessageDraft(e.target.value)}
            placeholder="Hi! Are you joining Wednesday's study session?"
            className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
          />
        </form>
      </Modal>

      {/* Request to Join Group Modal */}
      <Modal
        isOpen={isRequestModalOpen}
        onClose={() => {
          if (!isSubmittingRequest) setIsRequestModalOpen(false);
        }}
        title={`Request to join ${group.name}`}
        subtitle="Send an optional introduction note to the group host."
        maxWidth="sm"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={isSubmittingRequest}
              onClick={() => setIsRequestModalOpen(false)}
              className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-xs font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-low)] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="group-join-request-form"
              disabled={isSubmittingRequest}
              className="rounded-full bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
            >
              {isSubmittingRequest ? 'Sending...' : 'Submit request'}
            </button>
          </div>
        }
      >
        <form
          id="group-join-request-form"
          onSubmit={handleSubmitJoinRequest}
          className="space-y-3"
        >
          <textarea
            rows={3}
            value={joinRequestMessage}
            onChange={(e) => setJoinRequestMessage(e.target.value)}
            placeholder="Share your study goals, subject background, or availability..."
            className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
          />
        </form>
      </Modal>
    </div>
  );
}

export default StudyGroupDetailPage;
