import { randomUUID } from 'node:crypto';
import { query } from '../db/pool';
import type { AuthenticatedUser } from '../middleware/auth';
import { ForbiddenError, NotFoundError } from '../utils/errors';
import { generateStudyTutorReply } from './aiProviderService';

export interface ChatSessionRow {
  id: string;
  user_id: string;
  cognito_sub: string | null;
  title: string;
  subject_context: string | null;
  learning_level: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChatMessageRow {
  id: string;
  session_id: string;
  user_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  context_metadata: Record<string, unknown>;
  model_provider: string | null;
  created_at: string;
}

export interface ChatSessionDto {
  id: string;
  userId: string;
  title: string;
  subjectContext: string | null;
  learningLevel: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessageDto {
  id: string;
  sessionId: string;
  userId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  contextMetadata: Record<string, unknown>;
  modelProvider: string | null;
  createdAt: string;
}

function mapSession(row: ChatSessionRow): ChatSessionDto {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    subjectContext: row.subject_context,
    learningLevel: row.learning_level,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMessage(row: ChatMessageRow): ChatMessageDto {
  return {
    id: row.id,
    sessionId: row.session_id,
    userId: row.user_id,
    role: row.role,
    content: row.content,
    contextMetadata: row.context_metadata ?? {},
    modelProvider: row.model_provider,
    createdAt: row.created_at,
  };
}

async function getOwnedSessionOrThrow(
  user: AuthenticatedUser,
  sessionId: string
): Promise<ChatSessionRow> {
  const result = await query<ChatSessionRow>(
    `SELECT id, user_id, cognito_sub, title, subject_context, learning_level, created_at, updated_at
     FROM chat_sessions
     WHERE id = $1
     LIMIT 1`,
    [sessionId]
  );

  const session = result.rows[0];
  if (!session) {
    throw new NotFoundError('Chat session not found.', 'CHAT_SESSION_NOT_FOUND');
  }

  if (session.user_id !== user.id) {
    throw new ForbiddenError(
      'You do not have permission to access this chat session.',
      'CHAT_SESSION_FORBIDDEN'
    );
  }

  return session;
}

export async function listChatSessions(user: AuthenticatedUser): Promise<ChatSessionDto[]> {
  const result = await query<ChatSessionRow>(
    `SELECT id, user_id, cognito_sub, title, subject_context, learning_level, created_at, updated_at
     FROM chat_sessions
     WHERE user_id = $1
     ORDER BY updated_at DESC, created_at DESC`,
    [user.id]
  );

  return result.rows.map(mapSession);
}

export async function createChatSession(
  user: AuthenticatedUser,
  input: {
    title: string;
    subjectContext?: string | null;
    learningLevel?: string | null;
  }
): Promise<ChatSessionDto> {
  const id = `cs-${randomUUID()}`;
  const result = await query<ChatSessionRow>(
    `INSERT INTO chat_sessions (id, user_id, cognito_sub, title, subject_context, learning_level)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, user_id, cognito_sub, title, subject_context, learning_level, created_at, updated_at`,
    [
      id,
      user.id,
      user.cognitoSub ?? null,
      input.title,
      input.subjectContext ?? null,
      input.learningLevel ?? null,
    ]
  );

  return mapSession(result.rows[0]);
}

export async function updateChatSession(
  user: AuthenticatedUser,
  sessionId: string,
  input: {
    title?: string;
    subjectContext?: string | null;
    learningLevel?: string | null;
  }
): Promise<ChatSessionDto> {
  const existing = await getOwnedSessionOrThrow(user, sessionId);

  const nextTitle = input.title !== undefined ? input.title : existing.title;
  const nextSubjectContext =
    input.subjectContext !== undefined ? input.subjectContext : existing.subject_context;
  const resolvedLearningLevel =
    input.learningLevel !== undefined ? input.learningLevel : existing.learning_level;

  const result = await query<ChatSessionRow>(
    `UPDATE chat_sessions
     SET title = $1,
         subject_context = $2,
         learning_level = $3,
         updated_at = NOW()
     WHERE id = $4 AND user_id = $5
     RETURNING id, user_id, cognito_sub, title, subject_context, learning_level, created_at, updated_at`,
    [nextTitle, nextSubjectContext, resolvedLearningLevel, sessionId, user.id]
  );

  return mapSession(result.rows[0]);
}

export async function deleteChatSession(
  user: AuthenticatedUser,
  sessionId: string
): Promise<{ deleted: true; sessionId: string }> {
  await getOwnedSessionOrThrow(user, sessionId);

  await query(`DELETE FROM chat_sessions WHERE id = $1 AND user_id = $2`, [
    sessionId,
    user.id,
  ]);

  return { deleted: true, sessionId };
}

export async function listChatMessages(
  user: AuthenticatedUser,
  sessionId: string
): Promise<{ session: ChatSessionDto; messages: ChatMessageDto[] }> {
  const session = await getOwnedSessionOrThrow(user, sessionId);

  const result = await query<ChatMessageRow>(
    `SELECT id, session_id, user_id, role, content, context_metadata, model_provider, created_at
     FROM chat_messages
     WHERE session_id = $1
     ORDER BY created_at ASC`,
    [sessionId]
  );

  return {
    session: mapSession(session),
    messages: result.rows.map(mapMessage),
  };
}

export async function sendChatMessage(
  user: AuthenticatedUser,
  sessionId: string,
  content: string
): Promise<{
  session: ChatSessionDto;
  userMessage: ChatMessageDto;
  assistantMessage: ChatMessageDto;
}> {
  const session = await getOwnedSessionOrThrow(user, sessionId);

  const historyResult = await query<ChatMessageRow>(
    `SELECT id, session_id, user_id, role, content, context_metadata, model_provider, created_at
     FROM chat_messages
     WHERE session_id = $1
     ORDER BY created_at ASC`,
    [sessionId]
  );

  const userMsgId = `cm-${randomUUID()}`;
  const userContextMetadata = {
    subjectContext: session.subject_context,
    learningLevel: session.learning_level,
  };

  const userInsert = await query<ChatMessageRow>(
    `INSERT INTO chat_messages (id, session_id, user_id, role, content, context_metadata, model_provider)
     VALUES ($1, $2, $3, 'user', $4, $5::JSONB, NULL)
     RETURNING id, session_id, user_id, role, content, context_metadata, model_provider, created_at`,
    [userMsgId, sessionId, user.id, content, JSON.stringify(userContextMetadata)]
  );

  const aiReply = await generateStudyTutorReply({
    userMessage: content,
    history: historyResult.rows.map((msg) => ({
      role: msg.role,
      content: msg.content,
    })),
    context: {
      subjectContext: session.subject_context,
      learningLevel: session.learning_level,
      studentSubjects: user.subjects,
      studentBranch: user.branch,
      studentSemester: user.semester,
    },
  });

  const assistantMsgId = `cm-${randomUUID()}`;
  const assistantMetadata = {
    model: aiReply.model,
    isFallback: aiReply.isFallback,
    subjectContext: session.subject_context,
    learningLevel: session.learning_level,
  };

  const assistantInsert = await query<ChatMessageRow>(
    `INSERT INTO chat_messages (id, session_id, user_id, role, content, context_metadata, model_provider)
     VALUES ($1, $2, $3, 'assistant', $4, $5::JSONB, $6)
     RETURNING id, session_id, user_id, role, content, context_metadata, model_provider, created_at`,
    [
      assistantMsgId,
      sessionId,
      user.id,
      aiReply.content,
      JSON.stringify(assistantMetadata),
      aiReply.provider,
    ]
  );

  const updatedSessionResult = await query<ChatSessionRow>(
    `UPDATE chat_sessions
     SET updated_at = NOW()
     WHERE id = $1 AND user_id = $2
     RETURNING id, user_id, cognito_sub, title, subject_context, learning_level, created_at, updated_at`,
    [sessionId, user.id]
  );

  return {
    session: mapSession(updatedSessionResult.rows[0] ?? session),
    userMessage: mapMessage(userInsert.rows[0]),
    assistantMessage: mapMessage(assistantInsert.rows[0]),
  };
}
