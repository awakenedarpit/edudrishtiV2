import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_CURRENT_USER,
  MOCK_CONVERSATIONS,
  MOCK_MATCH_RECOMMENDATIONS,
  MOCK_NOTIFICATIONS,
  MOCK_RECENT_ACTIVITIES,
  MOCK_STUDENTS,
  MOCK_STUDY_GROUPS,
  MOCK_STUDY_REQUESTS,
  MOCK_TUTORING_REQUESTS,
  MOCK_TUTOR_PROFILES,
  MOCK_UPCOMING_SESSIONS,
} from '../data/mockData';
import type {
  ActivityItem,
  AuthUser,
  Conversation,
  CreateGroupPayload,
  CreateStudyRequestPayload,
  MatchRecommendation,
  NotificationItem,
  RegisterPayload,
  RequestTutoringPayload,
  Student,
  StudyGroup,
  StudyRequest,
  ToastItem,
  ToastType,
  TutorProfile,
  TutoringRequest,
  TutoringRequestStatus,
  UpcomingSession,
} from '../types';

export interface AppContextValue {
  // Auth
  isAuthenticated: boolean;
  currentUser: AuthUser;
  login: (email: string, password: string) => void;
  register: (data: RegisterPayload) => void;
  logout: () => void;
  updateProfile: (updates: Partial<AuthUser>) => void;

  // Directory & Connections & Matches
  students: Student[];
  connectedStudentIds: string[];
  connectWithStudent: (studentId: string) => void;
  matches: MatchRecommendation[];
  acceptMatch: (matchId: string) => void;
  declineMatch: (matchId: string) => void;
  sendMatchRequest: (matchId: string) => void;

  // Study Groups
  groups: StudyGroup[];
  joinedGroupIds: string[];
  joinGroup: (groupId: string) => void;
  leaveGroup: (groupId: string) => void;
  createGroup: (data: CreateGroupPayload) => StudyGroup;

  // Study Requests
  studyRequests: StudyRequest[];
  createStudyRequest: (data: CreateStudyRequestPayload) => StudyRequest;
  updateStudyRequest: (id: string, updates: Partial<StudyRequest>) => void;
  deleteStudyRequest: (id: string) => void;

  // Peer Tutoring
  tutors: TutorProfile[];
  tutoringRequests: TutoringRequest[];
  requestTutoring: (data: RequestTutoringPayload) => TutoringRequest;
  respondTutoringRequest: (id: string, status: Exclude<TutoringRequestStatus, 'Pending'>) => void;
  updateMyTutorProfile: (updates: Partial<TutorProfile>) => void;

  // Messaging & Notifications
  conversations: Conversation[];
  sendMessage: (conversationId: string, text: string) => void;
  startConversationWith: (studentId: string) => string;
  markConversationRead: (conversationId: string) => void;
  notifications: NotificationItem[];
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;

  // Dashboard Feeds
  upcomingSessions: UpcomingSession[];
  recentActivities: ActivityItem[];

  // UI Feedback
  toasts: ToastItem[];
  addToast: (message: string, type?: ToastType) => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ED';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [currentUser, setCurrentUser] = useState<AuthUser>(DEFAULT_CURRENT_USER);
  const [students, setStudents] = useState<Student[]>(MOCK_STUDENTS);

  const [connectedStudentIds, setConnectedStudentIds] = useState<string[]>(() =>
    MOCK_MATCH_RECOMMENDATIONS.filter((m) => m.status === 'Connected').map(
      (m) => m.studentId
    )
  );
  const [matches, setMatches] = useState<MatchRecommendation[]>(
    MOCK_MATCH_RECOMMENDATIONS
  );

  const [groups, setGroups] = useState<StudyGroup[]>(MOCK_STUDY_GROUPS);
  const [joinedGroupIds, setJoinedGroupIds] = useState<string[]>(() =>
    MOCK_STUDY_GROUPS.filter((g) => g.memberIds.includes(DEFAULT_CURRENT_USER.id)).map(
      (g) => g.id
    )
  );

  const [studyRequests, setStudyRequests] =
    useState<StudyRequest[]>(MOCK_STUDY_REQUESTS);

  const [tutors, setTutors] = useState<TutorProfile[]>(() => {
    const base = [...MOCK_TUTOR_PROFILES];
    if (DEFAULT_CURRENT_USER.tutorProfile) {
      return [DEFAULT_CURRENT_USER.tutorProfile, ...base];
    }
    return base;
  });
  const [tutoringRequests, setTutoringRequests] = useState<TutoringRequest[]>(
    MOCK_TUTORING_REQUESTS
  );

  const [conversations, setConversations] =
    useState<Conversation[]>(MOCK_CONVERSATIONS);
  const [notifications, setNotifications] =
    useState<NotificationItem[]>(MOCK_NOTIFICATIONS);

  const [upcomingSessions] = useState<UpcomingSession[]>(MOCK_UPCOMING_SESSIONS);
  const [recentActivities, setRecentActivities] = useState<ActivityItem[]>(
    MOCK_RECENT_ACTIVITIES
  );
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (message: string, type: ToastType = 'info') => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, message, type }]);
      window.setTimeout(() => {
        dismissToast(id);
      }, 4000);
    },
    [dismissToast]
  );

  const pushActivity = useCallback(
    (type: ActivityItem['type'], title: string, detail: string) => {
      const item: ActivityItem = {
        id: `act-${Date.now()}`,
        type,
        title,
        detail,
        timestamp: 'Just now',
      };
      setRecentActivities((prev) => [item, ...prev.slice(0, 9)]);
    },
    []
  );

  // Auth Actions
  const login = useCallback(
    (email: string, password: string) => {
      void password;
      const trimmed = email.trim().toLowerCase();
      const matchedStudent = students.find(
        (s) => s.email.toLowerCase() === trimmed
      );

      if (matchedStudent) {
        setCurrentUser({
          ...matchedStudent,
          role: matchedStudent.isTutor ? 'tutor' : 'student',
          notificationsEnabled: true,
          emailDigestEnabled: true,
        });
      } else if (trimmed) {
        setCurrentUser((prev) => ({
          ...prev,
          email: email.trim(),
        }));
      }

      setIsAuthenticated(true);
      addToast('Signed in to EduDrishti workspace.', 'success');
    },
    [addToast, students]
  );

  const register = useCallback(
    (data: RegisterPayload) => {
      const initials = getInitials(data.name);
      const newUserId = `stu-user-${Date.now()}`;
      const newUser: AuthUser = {
        id: newUserId,
        name: data.name.trim(),
        email: data.email.trim(),
        avatarInitials: initials,
        branch: data.branch,
        semester: data.semester,
        collegeId: data.collegeId || `ED-2026-${data.branch.replace(/\s+/g, '')}-099`,
        gpa: '8.8',
        bio:
          data.bio?.trim() ||
          `Studying ${data.subjects.slice(0, 2).join(' & ')} in ${data.branch} Semester ${data.semester}.`,
        subjects: data.subjects,
        skills: data.skills ?? ['Problem Solving', 'Teamwork'],
        studyPreferences: ['Peer Discussions', 'Goal Tracking'],
        studyMode: data.studyMode ?? 'Hybrid',
        availabilitySlots: data.availabilitySlots ?? ['Mon 6–8 PM', 'Sat 10 AM–12 PM'],
        isTutor: Boolean(data.isTutor),
        role: data.isTutor ? 'tutor' : 'student',
        notificationsEnabled: true,
        emailDigestEnabled: true,
      };

      setCurrentUser(newUser);
      setIsAuthenticated(true);
      addToast(`Welcome to EduDrishti, ${newUser.name}!`, 'success');
    },
    [addToast]
  );

  const logout = useCallback(() => {
    setIsAuthenticated(false);
    addToast('You have been signed out.', 'info');
  }, [addToast]);

  const updateProfile = useCallback(
    (updates: Partial<AuthUser>) => {
      setCurrentUser((prev) => {
        const nextName = updates.name ?? prev.name;
        const next: AuthUser = {
          ...prev,
          ...updates,
          avatarInitials: updates.name ? getInitials(nextName) : prev.avatarInitials,
        };
        setStudents((list) =>
          list.map((s) => (s.id === next.id ? { ...s, ...next } : s))
        );
        return next;
      });
      addToast('Profile changes saved.', 'success');
    },
    [addToast]
  );

  // Connections & Matches
  const connectWithStudent = useCallback(
    (studentId: string) => {
      const target = students.find((s) => s.id === studentId);
      setConnectedStudentIds((prev) =>
        prev.includes(studentId) ? prev : [...prev, studentId]
      );
      setMatches((prev) =>
        prev.map((m) =>
          m.studentId === studentId ? { ...m, status: 'Connected' } : m
        )
      );
      if (target) {
        pushActivity('match', `Connected with ${target.name}`, `${target.branch} · Sem ${target.semester}`);
        addToast(`Connected with ${target.name}.`, 'success');
      }
    },
    [addToast, pushActivity, students]
  );

  const acceptMatch = useCallback(
    (matchId: string) => {
      let targetStudentId: string | null = null;
      setMatches((prev) =>
        prev.map((m) => {
          if (m.id === matchId) {
            targetStudentId = m.studentId;
            return { ...m, status: 'Connected' };
          }
          return m;
        })
      );
      if (targetStudentId) {
        const sid = targetStudentId;
        setConnectedStudentIds((prev) => (prev.includes(sid) ? prev : [...prev, sid]));
        const target = students.find((s) => s.id === sid);
        if (target) {
          pushActivity('match', `Accepted match with ${target.name}`, 'Added to your study connections.');
          addToast(`Matched and connected with ${target.name}!`, 'success');
        }
      }
    },
    [addToast, pushActivity, students]
  );

  const declineMatch = useCallback(
    (matchId: string) => {
      setMatches((prev) =>
        prev.map((m) => (m.id === matchId ? { ...m, status: 'Declined' } : m))
      );
      addToast('Match recommendation dismissed.', 'info');
    },
    [addToast]
  );

  const sendMatchRequest = useCallback(
    (matchId: string) => {
      let targetName = 'peer';
      setMatches((prev) =>
        prev.map((m) => {
          if (m.id === matchId) {
            const stu = students.find((s) => s.id === m.studentId);
            if (stu) targetName = stu.name;
            return { ...m, status: 'Pending' };
          }
          return m;
        })
      );
      pushActivity('match', `Sent study match request to ${targetName}`, 'Awaiting peer confirmation.');
      addToast(`Match request sent to ${targetName}.`, 'success');
    },
    [addToast, pushActivity, students]
  );

  // Study Groups
  const joinGroup = useCallback(
    (groupId: string) => {
      const target = groups.find((g) => g.id === groupId);
      if (!target) return;
      if (target.memberIds.length >= target.maxMembers && !target.memberIds.includes(currentUser.id)) {
        addToast('This study group is already at maximum capacity.', 'warning');
        return;
      }

      setGroups((prev) =>
        prev.map((g) =>
          g.id === groupId && !g.memberIds.includes(currentUser.id)
            ? { ...g, memberIds: [...g.memberIds, currentUser.id] }
            : g
        )
      );
      setJoinedGroupIds((prev) => (prev.includes(groupId) ? prev : [...prev, groupId]));
      pushActivity('group', `Joined ${target.name}`, `${target.subject} · ${target.schedule}`);
      addToast(`Joined "${target.name}".`, 'success');
    },
    [addToast, currentUser.id, groups, pushActivity]
  );

  const leaveGroup = useCallback(
    (groupId: string) => {
      const target = groups.find((g) => g.id === groupId);
      setGroups((prev) =>
        prev.map((g) =>
          g.id === groupId
            ? { ...g, memberIds: g.memberIds.filter((id) => id !== currentUser.id) }
            : g
        )
      );
      setJoinedGroupIds((prev) => prev.filter((id) => id !== groupId));
      if (target) {
        addToast(`Left "${target.name}".`, 'info');
      }
    },
    [addToast, currentUser.id, groups]
  );

  const createGroup = useCallback(
    (data: CreateGroupPayload): StudyGroup => {
      const newGroup: StudyGroup = {
        id: `grp-${Date.now()}`,
        name: data.name.trim(),
        subject: data.subject,
        description: data.description.trim(),
        schedule: data.schedule.trim(),
        studyMode: data.studyMode,
        locationOrLink: data.locationOrLink.trim(),
        maxMembers: data.maxMembers,
        memberIds: [currentUser.id],
        creatorId: currentUser.id,
        tags: data.tags.length > 0 ? data.tags : [data.subject],
        nextSession: data.nextSession.trim() || data.schedule.trim(),
      };
      setGroups((prev) => [newGroup, ...prev]);
      setJoinedGroupIds((prev) => [newGroup.id, ...prev]);
      pushActivity('group', `Created study group "${newGroup.name}"`, newGroup.subject);
      addToast(`Study group "${newGroup.name}" created!`, 'success');
      return newGroup;
    },
    [addToast, currentUser.id, pushActivity]
  );

  // Study Requests
  const createStudyRequest = useCallback(
    (data: CreateStudyRequestPayload): StudyRequest => {
      const newRequest: StudyRequest = {
        id: `req-${Date.now()}`,
        authorId: currentUser.id,
        subject: data.subject,
        topic: data.topic.trim(),
        description: data.description.trim(),
        preferredAvailability: data.preferredAvailability,
        studyMode: data.studyMode,
        preferredGroupSize: data.preferredGroupSize,
        status: 'Active',
        createdAt: 'Just now',
      };
      setStudyRequests((prev) => [newRequest, ...prev]);
      pushActivity('request', `Posted study request: ${newRequest.topic}`, newRequest.subject);
      addToast('Study request published to peers.', 'success');
      return newRequest;
    },
    [addToast, currentUser.id, pushActivity]
  );

  const updateStudyRequest = useCallback(
    (id: string, updates: Partial<StudyRequest>) => {
      setStudyRequests((prev) =>
        prev.map((req) => (req.id === id ? { ...req, ...updates } : req))
      );
      addToast('Study request updated.', 'success');
    },
    [addToast]
  );

  const deleteStudyRequest = useCallback(
    (id: string) => {
      setStudyRequests((prev) => prev.filter((req) => req.id !== id));
      addToast('Study request removed.', 'info');
    },
    [addToast]
  );

  // Peer Tutoring
  const requestTutoring = useCallback(
    (data: RequestTutoringPayload): TutoringRequest => {
      const newReq: TutoringRequest = {
        id: `treq-${Date.now()}`,
        tutorId: data.tutorId,
        studentId: currentUser.id,
        studentName: currentUser.name,
        subject: data.subject,
        topic: data.topic.trim(),
        preferredTime: data.preferredTime,
        status: 'Pending',
        createdAt: 'Just now',
        note: data.note?.trim(),
      };
      setTutoringRequests((prev) => [newReq, ...prev]);
      pushActivity('tutoring', `Requested tutoring for ${newReq.subject}`, newReq.topic);
      addToast('Peer tutoring request sent.', 'success');
      return newReq;
    },
    [addToast, currentUser.id, currentUser.name, pushActivity]
  );

  const respondTutoringRequest = useCallback(
    (id: string, status: Exclude<TutoringRequestStatus, 'Pending'>) => {
      let targetReq: TutoringRequest | undefined;
      setTutoringRequests((prev) =>
        prev.map((req) => {
          if (req.id === id) {
            targetReq = { ...req, status };
            return targetReq;
          }
          return req;
        })
      );
      if (targetReq) {
        pushActivity(
          'tutoring',
          `${status} tutoring request from ${targetReq.studentName}`,
          targetReq.topic
        );
      }
      addToast(
        status === 'Accepted'
          ? 'Tutoring session accepted!'
          : 'Tutoring request declined.',
        status === 'Accepted' ? 'success' : 'info'
      );
    },
    [addToast, pushActivity]
  );

  const updateMyTutorProfile = useCallback(
    (updates: Partial<TutorProfile>) => {
      setCurrentUser((prev) => {
        const existing: TutorProfile = prev.tutorProfile ?? {
          id: `tut-${prev.id}`,
          studentId: prev.id,
          subjects: prev.subjects.slice(0, 2),
          expertise: [],
          availability: prev.availabilitySlots.slice(0, 2),
          rating: 4.8,
          sessionsCompleted: 0,
          hourlyNote: 'Peer support session',
          isAvailable: true,
        };
        const updatedProfile: TutorProfile = {
          ...existing,
          ...updates,
        };

        setTutors((list) => {
          const exists = list.some((t) => t.id === updatedProfile.id);
          if (exists) {
            return list.map((t) =>
              t.id === updatedProfile.id ? updatedProfile : t
            );
          }
          return [updatedProfile, ...list];
        });

        return {
          ...prev,
          isTutor: updatedProfile.isAvailable,
          tutorProfile: updatedProfile,
        };
      });
      addToast('Peer tutor availability updated.', 'success');
    },
    [addToast]
  );

  // Messaging & Notifications
  const markConversationRead = useCallback((conversationId: string) => {
    setConversations((prev) =>
      prev.map((c) => (c.id === conversationId ? { ...c, unreadCount: 0 } : c))
    );
  }, []);

  const sendMessage = useCallback(
    (conversationId: string, text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      const msg = {
        id: `msg-${Date.now()}`,
        senderId: currentUser.id,
        text: trimmed,
        timestamp: 'Just now',
      };

      setConversations((prev) =>
        prev.map((c) =>
          c.id === conversationId
            ? {
                ...c,
                messages: [...c.messages, msg],
                lastUpdated: 'Just now',
                unreadCount: 0,
              }
            : c
        )
      );
    },
    [currentUser.id]
  );

  const startConversationWith = useCallback(
    (studentId: string): string => {
      const existing = conversations.find(
        (c) =>
          c.participantIds.includes(currentUser.id) &&
          c.participantIds.includes(studentId)
      );
      if (existing) {
        markConversationRead(existing.id);
        return existing.id;
      }

      const newConv: Conversation = {
        id: `conv-${Date.now()}`,
        participantIds: [currentUser.id, studentId],
        messages: [],
        lastUpdated: 'Just now',
        unreadCount: 0,
      };
      setConversations((prev) => [newConv, ...prev]);
      return newConv.id;
    },
    [conversations, currentUser.id, markConversationRead]
  );

  const markNotificationRead = useCallback((id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    );
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    addToast('All notifications marked as read.', 'info');
  }, [addToast]);

  const value = useMemo<AppContextValue>(
    () => ({
      isAuthenticated,
      currentUser,
      login,
      register,
      logout,
      updateProfile,
      students,
      connectedStudentIds,
      connectWithStudent,
      matches,
      acceptMatch,
      declineMatch,
      sendMatchRequest,
      groups,
      joinedGroupIds,
      joinGroup,
      leaveGroup,
      createGroup,
      studyRequests,
      createStudyRequest,
      updateStudyRequest,
      deleteStudyRequest,
      tutors,
      tutoringRequests,
      requestTutoring,
      respondTutoringRequest,
      updateMyTutorProfile,
      conversations,
      sendMessage,
      startConversationWith,
      markConversationRead,
      notifications,
      markNotificationRead,
      markAllNotificationsRead,
      upcomingSessions,
      recentActivities,
      toasts,
      addToast,
      dismissToast,
    }),
    [
      isAuthenticated,
      currentUser,
      login,
      register,
      logout,
      updateProfile,
      students,
      connectedStudentIds,
      connectWithStudent,
      matches,
      acceptMatch,
      declineMatch,
      sendMatchRequest,
      groups,
      joinedGroupIds,
      joinGroup,
      leaveGroup,
      createGroup,
      studyRequests,
      createStudyRequest,
      updateStudyRequest,
      deleteStudyRequest,
      tutors,
      tutoringRequests,
      requestTutoring,
      respondTutoringRequest,
      updateMyTutorProfile,
      conversations,
      sendMessage,
      startConversationWith,
      markConversationRead,
      notifications,
      markNotificationRead,
      markAllNotificationsRead,
      upcomingSessions,
      recentActivities,
      toasts,
      addToast,
      dismissToast,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppContext(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useAppContext must be used within an AppProvider');
  }
  return ctx;
}
