import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  AlertCircle,
  BookOpen,
  Bot,
  Check,
  Edit3,
  GraduationCap,
  Lightbulb,
  Loader2,
  Menu,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { ConfirmDialog, EmptyState, Modal } from '../../components/ui';
import { awsEnvConfig } from '../../config/awsConfig';
import { useAppContext } from '../../context/AppContext';
import { apiClient } from '../../services/apiClient';
import type { ChatMessage, ChatSession } from '../../types';

const LEARNING_LEVELS = [
  'Beginner',
  'Intermediate',
  'Advanced',
  'Exam Revision',
  'Undergraduate',
  'Postgraduate',
] as const;

interface PromptStarter {
  category: string;
  title: string;
  prompt: string;
  icon: typeof Lightbulb;
}

const PROMPT_STARTERS: PromptStarter[] = [
  {
    category: 'Concept Explanation',
    title: 'Break down a core concept',
    prompt:
      'Explain the intuition, formal definition, and a real-world example of Dijkstra’s shortest path algorithm.',
    icon: Lightbulb,
  },
  {
    category: 'Problem-Solving Guidance',
    title: 'Walk through a problem step by step',
    prompt:
      'Guide me step-by-step on how to analyze time and space complexity for recursive divide-and-conquer algorithms.',
    icon: BookOpen,
  },
  {
    category: 'Revision Assistance',
    title: 'Create a quick exam revision sheet',
    prompt:
      'Summarize the key differences between ACID and BASE properties in databases with 3 likely exam questions.',
    icon: GraduationCap,
  },
];

function formatMessageTime(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatSessionDate(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function buildSandboxReply(
  prompt: string,
  subjectContext?: string,
  learningLevel?: string
): string {
  const ctxParts = [
    subjectContext ? `Subject: ${subjectContext}` : null,
    learningLevel ? `Level: ${learningLevel}` : null,
  ].filter(Boolean);
  const header = ctxParts.length > 0 ? `[${ctxParts.join(' · ')}]\n\n` : '';

  return `${header}Here is a structured study breakdown for your question: "${prompt.trim()}"\n\n1. Core Idea: Start by identifying the fundamental principle and constraints involved.\n2. Step-by-Step Approach: Break the problem into smaller sub-parts, verify edge cases, and trace an example by hand.\n3. Exam Tip: Practice writing a concise 3-line summary and a worked example so you can recall it quickly under exam conditions.\n\nWould you like me to quiz you with a quick practice question on this topic?`;
}

export function StudentChatbotPage() {
  const { currentUser, subjects, addToast } = useAppContext();
  const isSandbox = !awsEnvConfig.apiBaseUrl;

  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messagesBySession, setMessagesBySession] = useState<
    Record<string, ChatMessage[]>
  >({});

  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);

  const [composerText, setComposerText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<{
    message: string;
    failedPrompt: string;
  } | null>(null);

  // Mobile sidebar drawer state
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Create session modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSubject, setNewSubject] = useState('');
  const [newLevel, setNewLevel] = useState('');
  const [creatingSession, setCreatingSession] = useState(false);

  // Rename inline state
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [savingRename, setSavingRename] = useState(false);

  // Delete confirmation state
  const [deletingSession, setDeletingSession] = useState<ChatSession | null>(
    null
  );
  const [deletingBusy, setDeletingBusy] = useState(false);

  const threadEndRef = useRef<HTMLDivElement | null>(null);

  const subjectOptions = useMemo(() => {
    const names = Array.from(
      new Set(subjects.map((s) => s.name.trim()).filter(Boolean))
    );
    return names.sort((a, b) => a.localeCompare(b));
  }, [subjects]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [activeSessionId, sessions]
  );

  const activeMessages = useMemo(
    () => (activeSessionId ? messagesBySession[activeSessionId] ?? [] : []),
    [activeSessionId, messagesBySession]
  );

  const scrollToBottom = useCallback(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [activeMessages.length, sending, scrollToBottom]);

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    setSessionsError(null);
    if (isSandbox) {
      const now = new Date().toISOString();
      const seedSession: ChatSession = {
        id: 'sandbox-chat-1',
        userId: currentUser.id,
        title: 'Algorithms & Complexity Prep',
        subjectContext: subjectOptions[0] || 'Data Structures & Algorithms',
        learningLevel: 'Undergraduate',
        lastMessagePreview:
          'Ask me for concept explanations, problem-solving steps, or revision notes.',
        messageCount: 1,
        lastMessageAt: now,
        createdAt: now,
      };
      setSessions((prev) => (prev.length > 0 ? prev : [seedSession]));
      setMessagesBySession((prev) =>
        prev['sandbox-chat-1']
          ? prev
          : {
              ...prev,
              'sandbox-chat-1': [
                {
                  id: 'sandbox-msg-welcome',
                  sessionId: 'sandbox-chat-1',
                  role: 'assistant',
                  content:
                    'Welcome to your EduDrishti AI Study Assistant (Sandbox Mode). Pick a prompt starter below or ask any academic question to get started.',
                  createdAt: now,
                },
              ],
            }
      );
      setActiveSessionId((prev) => prev ?? 'sandbox-chat-1');
      setSessionsLoading(false);
      return;
    }

    try {
      const list = await apiClient.listChatSessions();
      setSessions(list);
      setActiveSessionId((prev) => {
        if (prev && list.some((s) => s.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      setSessionsError(
        err instanceof Error
          ? err.message
          : 'Unable to load your study chat sessions.'
      );
    } finally {
      setSessionsLoading(false);
    }
  }, [currentUser.id, isSandbox, subjectOptions]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const loadMessages = useCallback(
    async (sessionId: string) => {
      if (isSandbox) return;
      setMessagesLoading(true);
      setMessagesError(null);
      try {
        const msgs = await apiClient.listChatMessages(sessionId);
        setMessagesBySession((prev) => ({ ...prev, [sessionId]: msgs }));
      } catch (err) {
        setMessagesError(
          err instanceof Error
            ? err.message
            : 'Unable to load messages for this conversation.'
        );
      } finally {
        setMessagesLoading(false);
      }
    },
    [isSandbox]
  );

  useEffect(() => {
    if (!activeSessionId || isSandbox) return;
    if (messagesBySession[activeSessionId] !== undefined) return;
    void loadMessages(activeSessionId);
  }, [activeSessionId, isSandbox, loadMessages, messagesBySession]);

  const handleSelectSession = (sessionId: string) => {
    setActiveSessionId(sessionId);
    setSendError(null);
    setMessagesError(null);
    setMobileSidebarOpen(false);
  };

  const handleCreateSession = async (e?: FormEvent) => {
    e?.preventDefault();
    setCreatingSession(true);
    const title =
      newTitle.trim() ||
      (newSubject ? `${newSubject} Study Chat` : 'New Study Chat');

    if (isSandbox) {
      const id = `sandbox-chat-${Date.now()}`;
      const now = new Date().toISOString();
      const created: ChatSession = {
        id,
        userId: currentUser.id,
        title,
        subjectContext: newSubject || undefined,
        learningLevel: newLevel || undefined,
        messageCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      setSessions((prev) => [created, ...prev]);
      setMessagesBySession((prev) => ({ ...prev, [id]: [] }));
      setActiveSessionId(id);
      setIsCreateOpen(false);
      setNewTitle('');
      setNewSubject('');
      setNewLevel('');
      setCreatingSession(false);
      setMobileSidebarOpen(false);
      return;
    }

    try {
      const created = await apiClient.createChatSession({
        title,
        subjectContext: newSubject || undefined,
        learningLevel: newLevel || undefined,
      });
      setSessions((prev) => [created, ...prev]);
      setMessagesBySession((prev) => ({ ...prev, [created.id]: [] }));
      setActiveSessionId(created.id);
      setIsCreateOpen(false);
      setNewTitle('');
      setNewSubject('');
      setNewLevel('');
      setMobileSidebarOpen(false);
      addToast('New study chat created.', 'success');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to create chat session.',
        'error'
      );
    } finally {
      setCreatingSession(false);
    }
  };

  const startRename = (session: ChatSession) => {
    setEditingSessionId(session.id);
    setEditingTitle(session.title);
  };

  const handleSaveRename = async (sessionId: string) => {
    const trimmed = editingTitle.trim();
    if (!trimmed) {
      setEditingSessionId(null);
      return;
    }
    setSavingRename(true);
    if (isSandbox) {
      setSessions((prev) =>
        prev.map((s) => (s.id === sessionId ? { ...s, title: trimmed } : s))
      );
      setEditingSessionId(null);
      setSavingRename(false);
      return;
    }
    try {
      const updated = await apiClient.updateChatSession(sessionId, {
        title: trimmed,
      });
      setSessions((prev) =>
        prev.map((s) => (s.id === sessionId ? updated : s))
      );
      setEditingSessionId(null);
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to rename conversation.',
        'error'
      );
    } finally {
      setSavingRename(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingSession) return;
    const targetId = deletingSession.id;
    setDeletingBusy(true);
    if (isSandbox) {
      setSessions((prev) => {
        const remaining = prev.filter((s) => s.id !== targetId);
        if (activeSessionId === targetId) {
          setActiveSessionId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
      setDeletingSession(null);
      setDeletingBusy(false);
      return;
    }

    try {
      await apiClient.deleteChatSession(targetId);
      setSessions((prev) => {
        const remaining = prev.filter((s) => s.id !== targetId);
        if (activeSessionId === targetId) {
          setActiveSessionId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
      setMessagesBySession((prev) => {
        const copy = { ...prev };
        delete copy[targetId];
        return copy;
      });
      setDeletingSession(null);
      addToast('Conversation deleted.', 'info');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to delete conversation.',
        'error'
      );
    } finally {
      setDeletingBusy(false);
    }
  };

  const handleSendMessage = async (overridePrompt?: string) => {
    const text = (overridePrompt ?? composerText).trim();
    if (!text || sending) return;

    setSendError(null);
    if (!overridePrompt) {
      setComposerText('');
    }

    let targetSessionId = activeSessionId;
    let targetSession = activeSession;

    // Auto-create a session if none is selected
    if (!targetSessionId) {
      if (isSandbox) {
        const id = `sandbox-chat-${Date.now()}`;
        const now = new Date().toISOString();
        const created: ChatSession = {
          id,
          userId: currentUser.id,
          title: text.slice(0, 42),
          createdAt: now,
          updatedAt: now,
        };
        setSessions((prev) => [created, ...prev]);
        setMessagesBySession((prev) => ({ ...prev, [id]: [] }));
        setActiveSessionId(id);
        targetSessionId = id;
        targetSession = created;
      } else {
        try {
          const created = await apiClient.createChatSession({
            title: text.slice(0, 48),
          });
          setSessions((prev) => [created, ...prev]);
          setMessagesBySession((prev) => ({ ...prev, [created.id]: [] }));
          setActiveSessionId(created.id);
          targetSessionId = created.id;
          targetSession = created;
        } catch (err) {
          setSendError({
            message:
              err instanceof Error
                ? err.message
                : 'Unable to start a new chat session.',
            failedPrompt: text,
          });
          return;
        }
      }
    }

    setSending(true);
    const optimisticId = `temp-user-${Date.now()}`;
    const now = new Date().toISOString();
    const optimisticUserMsg: ChatMessage = {
      id: optimisticId,
      sessionId: targetSessionId,
      role: 'user',
      content: text,
      createdAt: now,
    };

    setMessagesBySession((prev) => ({
      ...prev,
      [targetSessionId!]: [...(prev[targetSessionId!] ?? []), optimisticUserMsg],
    }));

    if (isSandbox) {
      await new Promise((r) => setTimeout(r, 450));
      const assistantMsg: ChatMessage = {
        id: `sandbox-assistant-${Date.now()}`,
        sessionId: targetSessionId,
        role: 'assistant',
        content: buildSandboxReply(
          text,
          targetSession?.subjectContext,
          targetSession?.learningLevel
        ),
        createdAt: new Date().toISOString(),
      };
      setMessagesBySession((prev) => ({
        ...prev,
        [targetSessionId!]: [...(prev[targetSessionId!] ?? []), assistantMsg],
      }));
      setSessions((prev) =>
        prev.map((s) =>
          s.id === targetSessionId
            ? {
                ...s,
                lastMessagePreview: assistantMsg.content.slice(0, 90),
                lastMessageAt: assistantMsg.createdAt,
                messageCount: (s.messageCount ?? 0) + 2,
              }
            : s
        )
      );
      setSending(false);
      return;
    }

    try {
      const response = await apiClient.sendChatMessage(targetSessionId, {
        content: text,
      });
      setMessagesBySession((prev) => {
        const withoutOptimistic = (prev[targetSessionId!] ?? []).filter(
          (m) => m.id !== optimisticId
        );
        return {
          ...prev,
          [targetSessionId!]: [
            ...withoutOptimistic,
            response.userMessage,
            response.assistantMessage,
          ],
        };
      });
      if (response.session) {
        setSessions((prev) =>
          prev.map((s) => (s.id === targetSessionId ? response.session! : s))
        );
      } else {
        setSessions((prev) =>
          prev.map((s) =>
            s.id === targetSessionId
              ? {
                  ...s,
                  lastMessagePreview: response.assistantMessage.content.slice(
                    0,
                    90
                  ),
                  lastMessageAt: response.assistantMessage.createdAt,
                }
              : s
          )
        );
      }
    } catch (err) {
      setMessagesBySession((prev) => ({
        ...prev,
        [targetSessionId!]: (prev[targetSessionId!] ?? []).filter(
          (m) => m.id !== optimisticId
        ),
      }));
      setSendError({
        message:
          err instanceof Error
            ? err.message
            : 'The AI assistant could not respond right now.',
        failedPrompt: text,
      });
    } finally {
      setSending(false);
    }
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSendMessage();
    }
  };

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--color-border)] px-4 py-3.5">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-input)] bg-[#1B263B] text-[#F4F1DE]">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[var(--color-text-primary)]">
              Study Chats
            </h2>
            <p className="text-[11px] text-[var(--color-text-muted)]">
              {sessions.length} conversation{sessions.length === 1 ? '' : 's'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setIsCreateOpen(true)}
          className="inline-flex items-center gap-1 rounded-full bg-[var(--color-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-primary)] transition-colors hover:bg-[var(--color-primary-hover)] cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          New
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
        {sessionsLoading ? (
          <div className="flex items-center justify-center py-10 text-xs text-[var(--color-text-muted)]">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Loading chats...
          </div>
        ) : sessionsError ? (
          <div className="rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] p-3 text-xs text-[var(--color-on-error-container)] space-y-2">
            <p>{sessionsError}</p>
            <button
              type="button"
              onClick={() => void loadSessions()}
              className="inline-flex items-center gap-1 font-semibold underline cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              Retry
            </button>
          </div>
        ) : sessions.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-[var(--color-text-muted)]">
            No conversations yet. Start a new study chat to ask questions.
          </div>
        ) : (
          sessions.map((session) => {
            const isActive = session.id === activeSessionId;
            const isEditing = editingSessionId === session.id;
            return (
              <div
                key={session.id}
                className={`group rounded-[var(--radius-input)] border transition-colors ${
                  isActive
                    ? 'border-[var(--color-primary)] bg-[var(--color-primary-soft)]'
                    : 'border-transparent hover:border-[var(--color-border)] hover:bg-[var(--color-surface-low)]'
                }`}
              >
                {isEditing ? (
                  <div className="flex items-center gap-1.5 p-2">
                    <input
                      type="text"
                      value={editingTitle}
                      onChange={(e) => setEditingTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          void handleSaveRename(session.id);
                        } else if (e.key === 'Escape') {
                          setEditingSessionId(null);
                        }
                      }}
                      autoFocus
                      className="min-w-0 flex-1 rounded-[8px] border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] px-2 py-1 text-xs text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                    />
                    <button
                      type="button"
                      disabled={savingRename}
                      onClick={() => void handleSaveRename(session.id)}
                      className="rounded-md p-1 text-[var(--color-success)] hover:bg-[var(--color-success-soft)] cursor-pointer"
                      aria-label="Save title"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingSessionId(null)}
                      className="rounded-md p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-container)] cursor-pointer"
                      aria-label="Cancel rename"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-2 p-2.5">
                    <button
                      type="button"
                      onClick={() => handleSelectSession(session.id)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs font-semibold text-[var(--color-text-primary)]">
                          {session.title}
                        </p>
                        <span className="shrink-0 text-[10px] text-[var(--color-text-muted)]">
                          {formatSessionDate(
                            session.lastMessageAt || session.createdAt
                          )}
                        </span>
                      </div>
                      {(session.subjectContext || session.learningLevel) && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {session.subjectContext && (
                            <span className="inline-block max-w-[140px] truncate rounded-full bg-[#415A77]/15 px-2 py-0.5 text-[10px] font-medium text-[var(--color-text-secondary)]">
                              {session.subjectContext}
                            </span>
                          )}
                          {session.learningLevel && (
                            <span className="inline-block rounded-full bg-[#D4C4A8]/30 px-2 py-0.5 text-[10px] font-medium text-[var(--color-text-secondary)]">
                              {session.learningLevel}
                            </span>
                          )}
                        </div>
                      )}
                      {session.lastMessagePreview && (
                        <p className="mt-1 truncate text-[11px] text-[var(--color-text-muted)]">
                          {session.lastMessagePreview}
                        </p>
                      )}
                    </button>

                    <div className="flex shrink-0 items-center gap-0.5 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={() => startRename(session)}
                        className="rounded-md p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-surface)] hover:text-[var(--color-text-primary)] cursor-pointer"
                        title="Rename conversation"
                        aria-label="Rename conversation"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingSession(session)}
                        className="rounded-md p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-error-container)] hover:text-[var(--color-error)] cursor-pointer"
                        title="Delete conversation"
                        aria-label="Delete conversation"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <section className="rounded-[var(--radius-card-lg)] border border-[var(--color-border)] bg-gradient-hero px-5 py-4 shadow-[var(--shadow-card)]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)]/90 px-3 py-0.5 text-[11px] font-semibold text-[var(--color-text-secondary)]">
              <Bot className="h-3.5 w-3.5 text-[#415A77]" aria-hidden="true" />
              <span>AI Study Assistant</span>
              {isSandbox && (
                <span className="rounded-full bg-[#D4C4A8]/40 px-2 py-0.5 text-[10px] font-semibold text-[var(--color-text-primary)]">
                  Sandbox
                </span>
              )}
            </div>
            <h1 className="mt-1.5 font-display text-xl font-bold tracking-tight text-[var(--color-text-primary)] sm:text-2xl">
              Personal Academic Tutor &amp; Study Companion
            </h1>
            <p className="text-xs text-[var(--color-text-secondary)]">
              Ask for concept breakdowns, step-by-step problem solving, or
              focused exam revision tailored to your subjects.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--color-text-primary)] lg:hidden cursor-pointer"
            >
              <Menu className="h-4 w-4" />
              Chats ({sessions.length})
            </button>
            <button
              type="button"
              onClick={() => setIsCreateOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-xs)] transition-colors hover:bg-[var(--color-primary-hover)] cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              New Study Chat
            </button>
          </div>
        </div>
      </section>

      {/* Main Split Chat Workspace */}
      <div className="grid grid-cols-1 overflow-hidden rounded-[var(--radius-card-lg)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)] lg:grid-cols-[300px_1fr] min-h-[580px] lg:h-[calc(100vh-260px)]">
        {/* Desktop Sidebar */}
        <aside className="hidden border-r border-[var(--color-border)] bg-[var(--color-surface-low)] lg:block overflow-hidden">
          {sidebarContent}
        </aside>

        {/* Mobile Drawer Sidebar */}
        {mobileSidebarOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div
              className="fixed inset-0 bg-[#0D1B2A]/60 backdrop-blur-xs"
              onClick={() => setMobileSidebarOpen(false)}
            />
            <div className="relative z-10 flex h-full w-80 max-w-[85vw] flex-col bg-[var(--color-bg-surface)] shadow-xl">
              <div className="flex items-center justify-end border-b border-[var(--color-border)] p-2">
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(false)}
                  className="rounded-lg p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-low)] cursor-pointer"
                  aria-label="Close chat list"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex-1 overflow-hidden">{sidebarContent}</div>
            </div>
          </div>
        )}

        {/* Active Chat Thread */}
        <section className="flex min-h-[520px] flex-col overflow-hidden">
          {/* Active Thread Top Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] bg-[var(--color-bg-surface)] px-5 py-3">
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-sm font-bold text-[var(--color-text-primary)]">
                {activeSession?.title ?? 'Start a Study Conversation'}
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                {activeSession?.subjectContext ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#1B263B] px-2.5 py-0.5 text-[11px] font-medium text-[#F4F1DE]">
                    <BookOpen className="h-3 w-3" />
                    {activeSession.subjectContext}
                  </span>
                ) : (
                  <span className="text-[11px] text-[var(--color-text-muted)]">
                    General academic assistance
                  </span>
                )}
                {activeSession?.learningLevel && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#D4C4A8]/35 px-2.5 py-0.5 text-[11px] font-medium text-[var(--color-text-primary)]">
                    {activeSession.learningLevel}
                  </span>
                )}
              </div>
            </div>

            {activeSession && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => startRename(activeSession)}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] px-3 py-1 text-xs font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-low)] cursor-pointer"
                >
                  <Edit3 className="h-3 w-3" />
                  Rename
                </button>
                <button
                  type="button"
                  onClick={() => setDeletingSession(activeSession)}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] px-3 py-1 text-xs font-medium text-[var(--color-error)] hover:bg-[var(--color-error-container)] cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  Delete
                </button>
              </div>
            )}
          </div>

          {/* Messages Scroll Area */}
          <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 space-y-4 bg-[var(--color-bg-canvas)]/50">
            {messagesError && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-4 py-3 text-xs text-[var(--color-on-error-container)]">
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{messagesError}</span>
                </div>
                {activeSessionId && (
                  <button
                    type="button"
                    onClick={() => void loadMessages(activeSessionId)}
                    className="inline-flex items-center gap-1 rounded-full bg-[var(--color-bg-surface)] px-3 py-1 font-semibold text-[var(--color-text-primary)] shadow-xs cursor-pointer"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Retry
                  </button>
                )}
              </div>
            )}

            {messagesLoading ? (
              <div className="flex h-full min-h-[260px] items-center justify-center text-sm text-[var(--color-text-muted)]">
                <Loader2 className="mr-2 h-5 w-5 animate-spin text-[var(--color-info)]" />
                Loading conversation...
              </div>
            ) : activeMessages.length === 0 ? (
              <div className="mx-auto flex max-w-2xl flex-col items-center justify-center py-8 text-center">
                <EmptyState
                  icon={<MessageSquare className="h-8 w-8" />}
                  title="Ready when you are"
                  description="Choose a study prompt below or ask any question about your coursework, derivations, coding problems, or exam prep."
                />
                <div className="mt-5 grid w-full grid-cols-1 gap-3 sm:grid-cols-3 text-left">
                  {PROMPT_STARTERS.map((starter) => {
                    const Icon = starter.icon;
                    return (
                      <button
                        key={starter.category}
                        type="button"
                        onClick={() => void handleSendMessage(starter.prompt)}
                        className="group flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-3.5 transition-all hover:border-[var(--color-primary)] hover:shadow-[var(--shadow-card)] cursor-pointer"
                      >
                        <div>
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--color-info)]">
                            <Icon className="h-3.5 w-3.5" />
                            {starter.category}
                          </span>
                          <p className="mt-1.5 text-xs font-bold text-[var(--color-text-primary)]">
                            {starter.title}
                          </p>
                          <p className="mt-1 line-clamp-3 text-[11px] text-[var(--color-text-muted)]">
                            {starter.prompt}
                          </p>
                        </div>
                        <span className="mt-2.5 text-[11px] font-semibold text-[var(--color-info)] group-hover:underline">
                          Try prompt →
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              activeMessages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex items-start gap-3 ${
                      isUser ? 'flex-row-reverse' : 'flex-row'
                    }`}
                  >
                    <div
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                        isUser
                          ? 'bg-[#0D1B2A] text-[#F4F1DE]'
                          : 'bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]'
                      }`}
                    >
                      {isUser ? (
                        <User className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Bot className="h-4 w-4" aria-hidden="true" />
                      )}
                    </div>

                    <div
                      className={`max-w-[82%] rounded-[var(--radius-card)] px-4 py-3 text-sm leading-relaxed shadow-[var(--shadow-xs)] ${
                        isUser
                          ? 'bg-[#1B263B] text-[#F4F1DE]'
                          : 'border border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)]'
                      }`}
                    >
                      <p className="whitespace-pre-wrap break-words">
                        {msg.content}
                      </p>
                      <div
                        className={`mt-1.5 flex items-center gap-2 text-[10px] ${
                          isUser
                            ? 'justify-end text-[#D4C4A8]'
                            : 'text-[var(--color-text-muted)]'
                        }`}
                      >
                        <span>{isUser ? 'You' : 'AI Study Assistant'}</span>
                        {msg.createdAt && (
                          <span>· {formatMessageTime(msg.createdAt)}</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}

            {sending && (
              <div className="flex items-start gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]">
                  <Bot className="h-4 w-4" />
                </div>
                <div className="inline-flex items-center gap-2 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-3 text-xs text-[var(--color-text-muted)] shadow-[var(--shadow-xs)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--color-info)]" />
                  Thinking through your question...
                </div>
              </div>
            )}

            {sendError && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-4 py-3 text-xs text-[var(--color-on-error-container)]">
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{sendError.message}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSendMessage(sendError.failedPrompt)}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--color-bg-surface)] px-3 py-1 font-semibold text-[var(--color-text-primary)] shadow-xs cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  Retry
                </button>
              </div>
            )}

            <div ref={threadEndRef} />
          </div>

          {/* Message Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendMessage();
            }}
            className="border-t border-[var(--color-border)] bg-[var(--color-bg-surface)] p-3 sm:p-4"
          >
            <div className="flex items-end gap-2.5">
              <textarea
                rows={2}
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                onKeyDown={handleComposerKeyDown}
                placeholder="Ask a question, paste a problem statement, or request revision notes... (Enter to send, Shift+Enter for new line)"
                className="min-h-[48px] max-h-36 flex-1 resize-y rounded-[var(--radius-input)] border border-[var(--color-border-strong)] bg-[var(--color-surface-low)] px-3.5 py-2.5 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
              <button
                type="submit"
                disabled={sending || !composerText.trim()}
                className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--color-primary)] px-5 text-sm font-semibold text-[var(--color-on-primary)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                {sending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                <span className="hidden sm:inline">Send</span>
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* Create Session Modal */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="New AI Study Chat"
      >
        <form onSubmit={handleCreateSession} className="space-y-4">
          <div>
            <label
              htmlFor="chat-title"
              className="block text-xs font-semibold text-[var(--color-text-primary)]"
            >
              Conversation Title (optional)
            </label>
            <input
              id="chat-title"
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g., Operating Systems Deadlocks Revision"
              className="mt-1.5 w-full rounded-[var(--radius-input)] border border-[var(--color-border-strong)] bg-[var(--color-surface-low)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            />
          </div>

          <div>
            <label
              htmlFor="chat-subject"
              className="block text-xs font-semibold text-[var(--color-text-primary)]"
            >
              Subject Context (optional)
            </label>
            <select
              id="chat-subject"
              value={newSubject}
              onChange={(e) => setNewSubject(e.target.value)}
              className="mt-1.5 w-full rounded-[var(--radius-input)] border border-[var(--color-border-strong)] bg-[var(--color-surface-low)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              <option value="">General Academic Help</option>
              {subjectOptions.map((subj) => (
                <option key={subj} value={subj}>
                  {subj}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="chat-level"
              className="block text-xs font-semibold text-[var(--color-text-primary)]"
            >
              Learning Level (optional)
            </label>
            <select
              id="chat-level"
              value={newLevel}
              onChange={(e) => setNewLevel(e.target.value)}
              className="mt-1.5 w-full rounded-[var(--radius-input)] border border-[var(--color-border-strong)] bg-[var(--color-surface-low)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              <option value="">Default (Auto)</option>
              {LEARNING_LEVELS.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {lvl}
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsCreateOpen(false)}
              className="rounded-full border border-[var(--color-border)] px-4 py-2 text-xs font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-low)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creatingSession}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-5 py-2 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
            >
              {creatingSession && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Create Chat
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation */}
      <ConfirmDialog
        isOpen={Boolean(deletingSession)}
        onClose={() => setDeletingSession(null)}
        onConfirm={() => void handleConfirmDelete()}
        title="Delete this conversation?"
        message={
          deletingSession
            ? `"${deletingSession.title}" and its message history will be permanently removed.`
            : ''
        }
        confirmLabel={deletingBusy ? 'Deleting...' : 'Delete'}
        cancelLabel="Cancel"
        variant="danger"
      />
    </div>
  );
}

export default StudentChatbotPage;
