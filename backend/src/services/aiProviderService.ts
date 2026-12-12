import { env } from '../config/env';
import { resolveGeminiApiKeyFromSecretsManager } from '../db/secrets';
import {
  AppError,
  ServiceUnavailableError,
  TooManyRequestsError,
} from '../utils/errors';
import { logger } from '../utils/logger';

export interface ChatHistoryMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface AiStudyContext {
  subjectContext?: string | null;
  learningLevel?: string | null;
  studentSubjects?: string[];
  studentBranch?: string;
  studentSemester?: number;
}

export interface AiCompletionRequest {
  userMessage: string;
  history: ChatHistoryMessage[];
  context?: AiStudyContext;
}

export interface AiCompletionResult {
  content: string;
  provider: string;
  model: string;
  isFallback: boolean;
}

export type AiProviderTestHook = (
  request: AiCompletionRequest
) => Promise<AiCompletionResult | string> | AiCompletionResult | string;

let testHook: AiProviderTestHook | null = null;
let injectedFetch: typeof fetch | null = null;

/**
 * Allows automated tests to inject a deterministic AI completion handler
 * without making external network calls.
 */
export function setAiProviderHookForTests(hook: AiProviderTestHook | null): void {
  testHook = hook;
}

/**
 * Allows automated tests to inject a mock fetch implementation for Gemini/OpenAI calls.
 */
export function setAiFetchForTests(fetchFn: typeof fetch | null): void {
  injectedFetch = fetchFn;
}

function getAiFetch(): typeof fetch {
  return injectedFetch ?? fetch;
}

async function resolveGeminiApiKey(): Promise<string> {
  const directKey = env.GEMINI_API_KEY.trim();
  if (directKey) {
    return directKey;
  }
  if (env.GEMINI_SECRET_ARN.trim()) {
    return resolveGeminiApiKeyFromSecretsManager();
  }
  throw new ServiceUnavailableError(
    'Gemini API key is not configured.',
    'GEMINI_NOT_CONFIGURED'
  );
}

function buildSystemInstruction(context?: AiStudyContext): string {
  const parts: string[] = [
    'You are EduDrishti Study Assistant, an encouraging and accurate academic tutor.',
    'Explain concepts clearly step-by-step, give concrete examples, and encourage active understanding.',
  ];
  if (context?.subjectContext) {
    parts.push(`Current subject focus: ${context.subjectContext}.`);
  }
  if (context?.learningLevel) {
    parts.push(`Target academic level: ${context.learningLevel}.`);
  }
  if (context?.studentSubjects && context.studentSubjects.length > 0) {
    parts.push(`Student enrolled/interested subjects: ${context.studentSubjects.join(', ')}.`);
  }
  if (context?.studentBranch) {
    parts.push(`Student branch: ${context.studentBranch}.`);
  }
  if (context?.studentSemester) {
    parts.push(`Student semester: ${context.studentSemester}.`);
  }
  return parts.join(' ');
}

function generateDeterministicMockReply(request: AiCompletionRequest): AiCompletionResult {
  const subject = request.context?.subjectContext?.trim() || 'your studies';
  const level = request.context?.learningLevel?.trim() || 'your current level';
  const enrolled =
    request.context?.studentSubjects && request.context.studentSubjects.length > 0
      ? ` (building on your background in ${request.context.studentSubjects.slice(0, 3).join(', ')})`
      : '';
  const trimmedPrompt = request.userMessage.trim();
  const lower = trimmedPrompt.toLowerCase();

  let guidance: string;
  if (lower.includes('example') || lower.includes('code') || lower.includes('solve')) {
    guidance =
      `1. **Break down the problem**: Identify the core rule or formula in ${subject}.\n` +
      `2. **Worked approach**: Apply the definition step-by-step and verify edge cases.\n` +
      `3. **Self-check**: Try changing one input or constraint to confirm you understand why each step works.`;
  } else if (lower.includes('summary') || lower.includes('revise') || lower.includes('notes')) {
    guidance =
      `1. **Key Definition**: Start with the foundational concept for ${subject}.\n` +
      `2. **Core Principles**: Connect how the main components interact.\n` +
      `3. **Quick Recall Prompt**: Summarize the idea in two sentences without looking at notes.`;
  } else {
    guidance =
      `1. **Core Concept**: Focus on the fundamental principle behind "${trimmedPrompt.slice(0, 120)}" in ${subject}.\n` +
      `2. **Why It Matters**: Understanding the underlying mechanism helps you solve unseen exam or practice problems at ${level}.\n` +
      `3. **Next Step**: Ask me for a worked example, a practice question, or a step-by-step derivation anytime.`;
  }

  const content =
    `Here is a structured study guide for **${subject}** tailored to **${level}**${enrolled}:\n\n` +
    `${guidance}`;

  return {
    content,
    provider: 'mock',
    model: 'mock-academic-tutor-v1',
    isFallback: true,
  };
}

export async function callGemini(request: AiCompletionRequest): Promise<AiCompletionResult> {
  const apiKey = await resolveGeminiApiKey();
  const model = env.GEMINI_MODEL;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const contents = [
    ...request.history
      .filter((msg) => msg.role === 'user' || msg.role === 'assistant')
      .slice(-16)
      .map((msg) => ({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content }],
      })),
    {
      role: 'user',
      parts: [{ text: request.userMessage }],
    },
  ];

  const timeoutMs = env.GEMINI_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await getAiFetch()(url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: buildSystemInstruction(request.context) }],
        },
        contents,
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 1024,
        },
      }),
    });
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ServiceUnavailableError(
        `Gemini API request timed out after ${timeoutMs}ms.`,
        'GEMINI_TIMEOUT'
      );
    }
    throw new ServiceUnavailableError(
      'Failed to reach Gemini API.',
      'GEMINI_UNAVAILABLE'
    );
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 429) {
    throw new TooManyRequestsError(
      'Gemini API rate limit exceeded. Please try again shortly.',
      'GEMINI_RATE_LIMITED'
    );
  }

  if (!response.ok) {
    throw new ServiceUnavailableError(
      `Gemini API responded with status ${response.status}.`,
      'GEMINI_UPSTREAM_ERROR'
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ServiceUnavailableError(
      'Gemini API returned malformed JSON.',
      'GEMINI_MALFORMED_RESPONSE'
    );
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new ServiceUnavailableError(
      'Gemini API returned an invalid response payload.',
      'GEMINI_MALFORMED_RESPONSE'
    );
  }

  const candidates = (payload as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) {
    throw new ServiceUnavailableError(
      'Gemini API returned an empty candidate list.',
      'GEMINI_EMPTY_RESPONSE'
    );
  }

  const firstCandidate = candidates[0] as {
    content?: { parts?: Array<{ text?: unknown }> };
  };
  const parts = firstCandidate?.content?.parts;
  const text = Array.isArray(parts)
    ? parts
        .map((part) => (part && typeof part.text === 'string' ? part.text : ''))
        .join('')
        .trim()
    : '';

  if (!text) {
    throw new ServiceUnavailableError(
      'Gemini API returned an empty response.',
      'GEMINI_EMPTY_RESPONSE'
    );
  }

  return {
    content: text,
    provider: 'gemini',
    model,
    isFallback: false,
  };
}

async function callOpenAi(request: AiCompletionRequest): Promise<AiCompletionResult> {
  const model = env.OPENAI_MODEL;
  const url = 'https://api.openai.com/v1/chat/completions';

  const messages = [
    { role: 'system', content: buildSystemInstruction(request.context) },
    ...request.history
      .filter((msg) => msg.role === 'user' || msg.role === 'assistant')
      .slice(-16)
      .map((msg) => ({ role: msg.role, content: msg.content })),
    { role: 'user', content: request.userMessage },
  ];

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.4,
      max_tokens: 1024,
    }),
  });

  if (!response.ok) {
    throw new Error(`OpenAI API responded with status ${response.status}`);
  }

  const payload = (await response.json()) as {
    choices?: Array<{
      message?: {
        content?: string;
      };
    }>;
  };

  const text = payload.choices?.[0]?.message?.content?.trim() || '';
  if (!text) {
    throw new Error('OpenAI API returned an empty response');
  }

  return {
    content: text,
    provider: 'openai',
    model,
    isFallback: false,
  };
}

/**
 * Generates an AI tutor reply using the configured provider (`gemini` or `openai`),
 * falling back deterministically to the local academic tutor when no API key is configured
 * or when `AI_PROVIDER=mock`.
 */
export async function generateStudyTutorReply(
  request: AiCompletionRequest
): Promise<AiCompletionResult> {
  if (testHook) {
    const hookResult = await testHook(request);
    if (typeof hookResult === 'string') {
      return {
        content: hookResult,
        provider: 'mock-test-hook',
        model: 'test-hook',
        isFallback: false,
      };
    }
    return hookResult;
  }

  if (env.AI_PROVIDER === 'gemini' && (env.GEMINI_API_KEY || env.GEMINI_SECRET_ARN)) {
    try {
      return await callGemini(request);
    } catch (err) {
      logger.warn('AI_PROVIDER_FALLBACK', 'Gemini request failed; using academic fallback', {
        meta: {
          provider: 'gemini',
          reason: err instanceof Error ? err.message : 'unknown_error',
        },
      });
      return generateDeterministicMockReply(request);
    }
  }

  if (env.AI_PROVIDER === 'openai' && env.OPENAI_API_KEY) {
    try {
      return await callOpenAi(request);
    } catch (err) {
      logger.warn('AI_PROVIDER_FALLBACK', 'OpenAI request failed; using academic fallback', {
        meta: {
          provider: 'openai',
          reason: err instanceof Error ? err.message : 'unknown_error',
        },
      });
      return generateDeterministicMockReply(request);
    }
  }

  return generateDeterministicMockReply(request);
}

export interface GeneratedTopicMcq {
  topic: string;
  difficulty: string;
  questionText: string;
  options: [string, string, string, string];
  correctOptionIndex: number;
  explanation: string;
}

/**
 * Generates topic-specific subject-knowledge MCQs via Gemini when configured.
 * Returns null if Gemini is disabled/unconfigured or if generation fails so callers
 * can fall back to the curated/dynamic question bank safely.
 */
export async function generateTopicMcqsWithGemini(params: {
  subjectName: string;
  topics: string[];
  academicLevel: string;
  questionCount: number;
}): Promise<GeneratedTopicMcq[] | null> {
  if (env.AI_PROVIDER !== 'gemini' || (!env.GEMINI_API_KEY && !env.GEMINI_SECRET_ARN)) {
    return null;
  }

  let apiKey: string;
  try {
    apiKey = await resolveGeminiApiKey();
  } catch {
    return null;
  }

  const count = Math.min(10, Math.max(5, params.questionCount));
  const topicsList = params.topics.length > 0 ? params.topics : [params.subjectName];
  const candidateModels = Array.from(
    new Set([env.GEMINI_MODEL, 'gemini-flash-latest'])
  );

  const prompt = [
    `Generate exactly ${count} multiple-choice academic coursework and theory questions for a university/college quiz.`,
    `Subject: ${params.subjectName}`,
    `Selected Topics (distribute questions across these exact topics): ${topicsList.join(', ')}`,
    `Target Academic Level: ${params.academicLevel}`,
    `Requirements:`,
    `1. Every question MUST test core coursework theory, definitions, laws, formulas, mechanisms, or problem-solving on the selected topics.`,
    `2. Do NOT ask teaching-methodology or tutoring-pedagogy questions.`,
    `3. Each question must have exactly 4 distinct options, 1 objectively correct answer (correctOptionIndex 0..3), and a concise theoretical explanation.`,
    `4. Vary difficulty across "Easy", "Medium", and "Hard" (at least 2 difficulty levels).`,
    `5. Set each item's "topic" to one of the selected topics: ${topicsList.join(', ')}.`,
    `6. Return ONLY a JSON array of objects with keys: topic, difficulty, questionText, options (array of 4 strings), correctOptionIndex (integer 0-3), explanation.`,
  ].join('\n');

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const model = candidateModels[Math.min(attempt, candidateModels.length - 1)];
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), env.GEMINI_TIMEOUT_MS);

    try {
      const response = await getAiFetch()(url, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens: 4096,
            responseMimeType: 'application/json',
          },
        }),
      });

      if (!response.ok) {
        logger.warn('GEMINI_QUIZ_GEN_FAILED', 'Gemini quiz generation returned non-OK status', {
          meta: { status: response.status, model, attempt: attempt + 1 },
        });
        if (response.status >= 500 || response.status === 429 || response.status === 404) {
          await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
          continue;
        }
        return null;
      }

      const payload = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = payload.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? '')
        .join('')
        .trim();
      if (!rawText) continue;

      const cleanedJson = rawText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```$/i, '')
        .trim();
      const parsed = JSON.parse(cleanedJson) as unknown;
      const items = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { questions?: unknown[] }).questions)
          ? (parsed as { questions: unknown[] }).questions
          : null;
      if (!items) continue;

      return items
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          topic: String(item.topic ?? topicsList[0] ?? params.subjectName).trim(),
          difficulty: String(item.difficulty ?? 'Medium').trim(),
          questionText: String(item.questionText ?? '').trim(),
          options: (Array.isArray(item.options) ? item.options.slice(0, 4).map(String) : []) as [
            string,
            string,
            string,
            string,
          ],
          correctOptionIndex: Number(item.correctOptionIndex),
          explanation: String(item.explanation ?? '').trim(),
        }));
    } catch (err) {
      logger.warn('GEMINI_QUIZ_GEN_FALLBACK', 'Gemini quiz generation attempt failed', {
        meta: {
          model,
          attempt: attempt + 1,
          reason: err instanceof Error ? err.message : 'unknown_error',
        },
      });
      await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
    }
  }

  return null;
}
