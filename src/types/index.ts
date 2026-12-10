export type StudyMode = 'Online' | 'In-Person' | 'Hybrid';

export type AcademicBranch =
  | 'CSE'
  | 'AI & ML'
  | 'ECE'
  | 'IT'
  | 'Data Science'
  | 'Mechanical';

export interface TutorProfile {
  id: string;
  studentId: string;
  subjects: string[];
  expertise: string[];
  availability: string[];
  rating: number;
  sessionsCompleted: number;
  hourlyNote: string;
  isAvailable: boolean;
}

export interface Student {
  id: string;
  name: string;
  email: string;
  avatarInitials: string;
  branch: AcademicBranch | string;
  semester: number;
  bio: string;
  subjects: string[];
  skills: string[];
  studyPreferences: string[];
  studyMode: StudyMode;
  availabilitySlots: string[];
  isTutor: boolean;
  tutorProfile?: TutorProfile;
  gpa?: string;
  collegeId?: string;
}

export interface AuthUser extends Student {
  role?: 'student' | 'tutor';
  notificationsEnabled?: boolean;
  emailDigestEnabled?: boolean;
}

export interface StudyGroup {
  id: string;
  name: string;
  subject: string;
  description: string;
  schedule: string;
  studyMode: StudyMode;
  locationOrLink: string;
  maxMembers: number;
  memberIds: string[];
  creatorId: string;
  tags: string[];
  nextSession: string;
}

export type StudyRequestStatus = 'Active' | 'Matched' | 'Completed';

export interface StudyRequest {
  id: string;
  authorId: string;
  subject: string;
  topic: string;
  description: string;
  preferredAvailability: string;
  studyMode: StudyMode;
  preferredGroupSize: string;
  status: StudyRequestStatus;
  createdAt: string;
}

export type TutoringRequestStatus = 'Pending' | 'Accepted' | 'Declined';

export interface TutoringRequest {
  id: string;
  tutorId: string;
  studentId: string;
  studentName: string;
  subject: string;
  topic: string;
  preferredTime: string;
  status: TutoringRequestStatus;
  createdAt: string;
  note?: string;
}

export type MatchStatus = 'Recommended' | 'Pending' | 'Connected' | 'Declined';

export interface MatchRecommendation {
  id: string;
  studentId: string;
  sampleCompatibilityScore: number;
  subjectOverlapScore: number;
  availabilityOverlapScore: number;
  sharedSubjects: string[];
  matchingAvailability: string[];
  matchReason: string;
  status: MatchStatus;
  isSampleData?: boolean;
}

export interface Message {
  id: string;
  senderId: string;
  text: string;
  timestamp: string;
}

export interface Conversation {
  id: string;
  participantIds: string[];
  messages: Message[];
  lastUpdated: string;
  unreadCount: number;
}

export type NotificationType =
  | 'match'
  | 'group_invite'
  | 'tutoring'
  | 'request_update';

export interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  description: string;
  timestamp: string;
  read: boolean;
  actionPath?: string;
}

export interface ActivityItem {
  id: string;
  type: 'group' | 'match' | 'request' | 'tutoring' | 'message';
  title: string;
  detail: string;
  timestamp: string;
}

export interface UpcomingSession {
  id: string;
  title: string;
  subject: string;
  type: 'Study Group' | 'Peer Tutoring' | 'Study Partner';
  dateLabel: string;
  timeLabel: string;
  mode: StudyMode;
  locationOrLink: string;
  participantCount: number;
}

export type ToastType = 'success' | 'info' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
}

export interface RegisterPayload {
  name: string;
  email: string;
  password?: string;
  branch: string;
  semester: number;
  subjects: string[];
  skills?: string[];
  studyMode?: StudyMode;
  availabilitySlots?: string[];
  bio?: string;
  collegeId?: string;
  isTutor?: boolean;
}

export interface CreateGroupPayload {
  name: string;
  subject: string;
  description: string;
  schedule: string;
  studyMode: StudyMode;
  locationOrLink: string;
  maxMembers: number;
  tags: string[];
  nextSession: string;
}

export interface CreateStudyRequestPayload {
  subject: string;
  topic: string;
  description: string;
  preferredAvailability: string;
  studyMode: StudyMode;
  preferredGroupSize: string;
}

export interface RequestTutoringPayload {
  tutorId: string;
  subject: string;
  topic: string;
  preferredTime: string;
  note?: string;
}
