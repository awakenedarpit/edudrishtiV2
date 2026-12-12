import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { env } from '../config/env';
import { query, withTransaction } from '../db/pool';
import type { AuthenticatedUser } from '../middleware/auth';
import { generateTopicMcqsWithGemini } from './aiProviderService';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  TooManyRequestsError,
  ValidationError,
} from '../utils/errors';

export const TUTOR_SCORE_DISCLAIMER =
  'Subject assessment scores reflect quiz performance on selected topics and do not guarantee teaching ability.';

export type TutoringMode = 'INDIVIDUAL' | 'GROUP' | 'BOTH';
export type TutorApprovalStatus =
  | 'DRAFT'
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'RETAKE_REQUIRED';
export type AssessmentStatus = 'IN_PROGRESS' | 'PASSED' | 'REVIEW_REQUIRED' | 'FAILED';
export type TutorApplicationStatus =
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'RETAKE_REQUIRED';

export interface CuratedMcqItem {
  subjectKeywords: string[];
  topic: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  academicLevels: string[];
  questionText: string;
  options: [string, string, string, string];
  correctOptionIndex: number;
  explanation: string;
}

const CURATED_MCQ_BANK: CuratedMcqItem[] = [
  // DBMS / Databases
  {
    subjectKeywords: ['dbms', 'database', 'sql', 'data management'],
    topic: 'Normalization',
    difficulty: 'Medium',
    academicLevels: ['Undergraduate', 'High School', 'Postgraduate'],
    questionText:
      'Which normal form eliminates transitive dependencies of non-key attributes on the primary key?',
    options: [
      'First Normal Form (1NF)',
      'Second Normal Form (2NF)',
      'Third Normal Form (3NF)',
      'Unnormalized Form (UNF)',
    ],
    correctOptionIndex: 2,
    explanation:
      '3NF requires a relation to be in 2NF and have no transitive functional dependencies between non-prime attributes and candidate keys.',
  },
  {
    subjectKeywords: ['dbms', 'database', 'sql', 'data management'],
    topic: 'Transactions & ACID',
    difficulty: 'Medium',
    academicLevels: ['Undergraduate', 'Postgraduate'],
    questionText:
      'In ACID properties of database transactions, what does Isolation guarantee?',
    options: [
      'Committed changes survive system crashes',
      'Concurrent transactions execute without interfering with each other’s intermediate state',
      'All operations in a transaction either complete or roll back together',
      'Foreign key constraints remain valid after every query',
    ],
    correctOptionIndex: 1,
    explanation:
      'Isolation ensures concurrent transactions produce the same state as if they had executed serially.',
  },
  {
    subjectKeywords: ['dbms', 'database', 'sql', 'data management'],
    topic: 'Indexing & B+ Trees',
    difficulty: 'Medium',
    academicLevels: ['Undergraduate', 'Postgraduate'],
    questionText:
      'Why are B+ Trees preferred over standard B-Trees for relational database disk indexes?',
    options: [
      'B+ Trees store all data pointers in leaf nodes linked sequentially for fast range scans',
      'B+ Trees do not require balancing after deletions',
      'B+ Trees allow duplicate keys only in internal nodes',
      'B+ Trees eliminate the need for a buffer pool',
    ],
    correctOptionIndex: 0,
    explanation:
      'Storing record pointers only in linked leaf nodes maximizes internal node fanout and enables efficient sequential range queries.',
  },
  {
    subjectKeywords: ['dbms', 'database', 'sql', 'data management'],
    topic: 'SQL & Joins',
    difficulty: 'Easy',
    academicLevels: ['High School', 'Undergraduate', 'Postgraduate'],
    questionText:
      'Which SQL join returns all rows from the left table and matching rows from the right table, with NULLs when no match exists?',
    options: ['INNER JOIN', 'LEFT OUTER JOIN', 'CROSS JOIN', 'NATURAL INNER JOIN'],
    correctOptionIndex: 1,
    explanation:
      'LEFT OUTER JOIN preserves every row from the left relation and fills unmatched right-side columns with NULL.',
  },
  {
    subjectKeywords: ['dbms', 'database', 'sql', 'data management'],
    topic: 'Concurrency Control',
    difficulty: 'Hard',
    academicLevels: ['Undergraduate', 'Postgraduate'],
    questionText:
      'Which protocol guarantees conflict serializability by requiring a transaction to acquire all locks before releasing any lock?',
    options: [
      'Strict Timestamp Ordering',
      'Two-Phase Locking (2PL)',
      'Optimistic Concurrency Control without validation',
      'Read Uncommitted Isolation',
    ],
    correctOptionIndex: 1,
    explanation:
      'Two-Phase Locking (growing phase followed by shrinking phase) guarantees conflict serializability.',
  },

  // Data Structures & Algorithms
  {
    subjectKeywords: ['dsa', 'data structures', 'algorithms', 'algorithm'],
    topic: 'Trees & Graphs',
    difficulty: 'Medium',
    academicLevels: ['High School', 'Undergraduate', 'Postgraduate'],
    questionText:
      'What is the worst-case time complexity of searching for a key in a balanced Binary Search Tree (such as an AVL tree) with n nodes?',
    options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
    correctOptionIndex: 1,
    explanation:
      'A height-balanced BST maintains O(log n) height, so search takes O(log n) time in the worst case.',
  },
  {
    subjectKeywords: ['dsa', 'data structures', 'algorithms', 'algorithm'],
    topic: 'Sorting',
    difficulty: 'Medium',
    academicLevels: ['High School', 'Undergraduate', 'Postgraduate'],
    questionText:
      'Which sorting algorithm has O(n log n) worst-case time complexity and is stable by default?',
    options: ['Quick Sort', 'Heap Sort', 'Merge Sort', 'Selection Sort'],
    correctOptionIndex: 2,
    explanation:
      'Merge Sort divides the array recursively and merges sorted halves in linear time, guaranteeing O(n log n) worst-case complexity and stability.',
  },
  {
    subjectKeywords: ['dsa', 'data structures', 'algorithms', 'algorithm'],
    topic: 'Hashing',
    difficulty: 'Easy',
    academicLevels: ['High School', 'Undergraduate', 'Postgraduate'],
    questionText:
      'In a hash table using separate chaining with a good uniform hash function and load factor α = O(1), what is the expected lookup time?',
    options: ['O(1)', 'O(log n)', 'O(n)', 'O(n^2)'],
    correctOptionIndex: 0,
    explanation:
      'With uniform hashing and bounded load factor, each bucket has O(1) expected entries, yielding O(1) expected lookup time.',
  },
  {
    subjectKeywords: ['dsa', 'data structures', 'algorithms', 'algorithm'],
    topic: 'Dynamic Programming',
    difficulty: 'Medium',
    academicLevels: ['Undergraduate', 'Postgraduate'],
    questionText:
      'Which two properties must a problem exhibit to be solved effectively using Dynamic Programming?',
    options: [
      'Greedy choice property and randomized pivots',
      'Optimal substructure and overlapping subproblems',
      'Bipartite graph structure and constant degree',
      'Linear separability and convexity',
    ],
    correctOptionIndex: 1,
    explanation:
      'Dynamic programming relies on optimal substructure (solutions built from optimal sub-solutions) and overlapping subproblems (memoization/tabulation reuse).',
  },
  {
    subjectKeywords: ['dsa', 'data structures', 'algorithms', 'algorithm'],
    topic: 'Graph Traversal',
    difficulty: 'Easy',
    academicLevels: ['High School', 'Undergraduate', 'Postgraduate'],
    questionText:
      'Which data structure is used to implement Breadth-First Search (BFS) on an unweighted graph?',
    options: ['Stack', 'FIFO Queue', 'Priority Queue (Max-Heap)', 'Disjoint Set Union'],
    correctOptionIndex: 1,
    explanation:
      'BFS explores vertices layer by layer in order of discovery using a First-In-First-Out (FIFO) queue.',
  },

  // Operating Systems
  {
    subjectKeywords: ['os', 'operating system', 'operating systems'],
    topic: 'CPU Scheduling',
    difficulty: 'Medium',
    academicLevels: ['Undergraduate', 'Postgraduate'],
    questionText:
      'Which CPU scheduling algorithm minimizes average waiting time for a known set of processes arriving simultaneously?',
    options: [
      'First-Come, First-Served (FCFS)',
      'Shortest Job First (SJF)',
      'Round Robin with quantum = 1ms',
      'Priority Scheduling with aging disabled',
    ],
    correctOptionIndex: 1,
    explanation:
      'Shortest Job First (SJF) is provably optimal for minimizing average waiting time when all burst times are known.',
  },
  {
    subjectKeywords: ['os', 'operating system', 'operating systems'],
    topic: 'Deadlocks',
    difficulty: 'Medium',
    academicLevels: ['Undergraduate', 'Postgraduate'],
    questionText:
      'Which of the following is NOT one of the four Coffman conditions required for a deadlock to occur?',
    options: [
      'Mutual Exclusion',
      'Hold and Wait',
      'Preemptive Resource Allocation',
      'Circular Wait',
    ],
    correctOptionIndex: 2,
    explanation:
      'Deadlock requires Mutual Exclusion, Hold and Wait, No Preemption, and Circular Wait.',
  },
  {
    subjectKeywords: ['os', 'operating system', 'operating systems'],
    topic: 'Virtual Memory',
    difficulty: 'Medium',
    academicLevels: ['Undergraduate', 'Postgraduate'],
    questionText: 'What causes a page fault in a virtual memory system?',
    options: [
      'A process accesses a valid virtual page that is not currently loaded in physical RAM',
      'The CPU cache exceeds its L1 associativity',
      'Two threads acquire the same mutex simultaneously',
      'A disk block is written sequentially',
    ],
    correctOptionIndex: 0,
    explanation:
      'A page fault trap occurs when the MMU finds the page table entry marked invalid/not-present in physical memory.',
  },
  {
    subjectKeywords: ['os', 'operating system', 'operating systems'],
    topic: 'Synchronization',
    difficulty: 'Easy',
    academicLevels: ['Undergraduate', 'Postgraduate'],
    questionText:
      'What is the primary difference between a binary semaphore and a mutex?',
    options: [
      'A mutex has ownership semantics so only the locking thread should unlock it',
      'A binary semaphore can only be used across network sockets',
      'A mutex allows up to N concurrent threads in a critical section',
      'Semaphores cannot be used for signaling between threads',
    ],
    correctOptionIndex: 0,
    explanation:
      'A mutex is owned by the thread that acquired it, whereas a semaphore is a signaling mechanism that can be posted by any thread.',
  },
  {
    subjectKeywords: ['os', 'operating system', 'operating systems'],
    topic: 'Memory Management',
    difficulty: 'Hard',
    academicLevels: ['Undergraduate', 'Postgraduate'],
    questionText:
      'Which page replacement anomaly causes more page faults when the number of allocated physical frames increases under FIFO?',
    options: [
      'Thrashing',
      'Belady’s Anomaly',
      'Internal Fragmentation',
      'TLB Shootdown',
    ],
    correctOptionIndex: 1,
    explanation:
      'Belady’s Anomaly occurs in non-stack replacement algorithms like FIFO where increasing frame count can increase page faults.',
  },

  // Mathematics / Calculus / Linear Algebra
  {
    subjectKeywords: ['math', 'mathematics', 'calculus', 'linear algebra', 'discrete'],
    topic: 'Linear Algebra',
    difficulty: 'Medium',
    academicLevels: ['High School', 'Undergraduate', 'Postgraduate'],
    questionText:
      'An n×n square matrix A is invertible (non-singular) if and only if:',
    options: [
      'Its determinant is zero',
      'Its determinant is non-zero',
      'All of its diagonal entries are positive',
      'It is symmetric',
    ],
    correctOptionIndex: 1,
    explanation:
      'A square matrix has full rank and a unique inverse if and only if det(A) ≠ 0.',
  },
  {
    subjectKeywords: ['math', 'mathematics', 'calculus', 'linear algebra', 'discrete'],
    topic: 'Calculus',
    difficulty: 'Easy',
    academicLevels: ['High School', 'Undergraduate'],
    questionText: 'What is the derivative of f(x) = ln(x) for x > 0?',
    options: ['1 / x', 'x', 'e^x', '1 / x^2'],
    correctOptionIndex: 0,
    explanation: 'The derivative of the natural logarithm ln(x) with respect to x is 1/x.',
  },
  {
    subjectKeywords: ['math', 'mathematics', 'calculus', 'linear algebra', 'discrete'],
    topic: 'Probability',
    difficulty: 'Medium',
    academicLevels: ['High School', 'Undergraduate', 'Postgraduate'],
    questionText:
      'If events A and B are independent with P(A) = 0.4 and P(B) = 0.5, what is P(A ∩ B)?',
    options: ['0.90', '0.20', '0.10', '0.45'],
    correctOptionIndex: 1,
    explanation: 'For independent events, P(A ∩ B) = P(A) × P(B) = 0.4 × 0.5 = 0.20.',
  },

  // Computer Networks
  {
    subjectKeywords: ['network', 'networks', 'cn', 'computer networks'],
    topic: 'TCP/IP & Transport',
    difficulty: 'Medium',
    academicLevels: ['Undergraduate', 'Postgraduate'],
    questionText:
      'Which mechanism does TCP use to establish a reliable connection before data transfer?',
    options: [
      'Two-way ARP broadcast',
      'Three-way handshake (SYN, SYN-ACK, ACK)',
      'ICMP Echo Request',
      'DNS Recursive Lookup',
    ],
    correctOptionIndex: 1,
    explanation:
      'TCP uses a three-way handshake (SYN, SYN-ACK, ACK) to synchronize sequence numbers and establish a connection.',
  },
  {
    subjectKeywords: ['network', 'networks', 'cn', 'computer networks'],
    topic: 'HTTP & DNS',
    difficulty: 'Easy',
    academicLevels: ['High School', 'Undergraduate'],
    questionText: 'What is the primary role of DNS in computer networks?',
    options: [
      'Encrypting TLS payloads',
      'Translating human-readable domain names into IP addresses',
      'Routing packets across autonomous systems via BGP',
      'Assigning MAC addresses to network interfaces',
    ],
    correctOptionIndex: 1,
    explanation:
      'The Domain Name System (DNS) resolves domain names such as example.edu into IP addresses.',
  },
];

function normalizeText(value: string): string {
  return value.trim().toLowerCase();
}

function generateDynamicTopicQuestion(
  subjectName: string,
  topic: string,
  academicLevel: string,
  variantIndex: number
): CuratedMcqItem {
  const cleanSubject = subjectName.trim();
  const cleanTopic = topic.trim();
  const levelLabel = academicLevel.trim() || 'Undergraduate';

  const templates: Array<{
    difficulty: 'Easy' | 'Medium' | 'Hard';
    questionText: string;
    options: [string, string, string, string];
    correctOptionIndex: number;
    explanation: string;
  }> = [
    {
      difficulty: 'Easy',
      questionText: `When teaching "${cleanTopic}" in ${cleanSubject} (${levelLabel}), what is the most effective way to introduce a foundational concept?`,
      options: [
        'Start with intuition and a concrete example before formalizing definitions',
        'Memorize final formulas without explaining underlying assumptions',
        'Skip prerequisite concepts and begin with edge-case proofs only',
        'Avoid checking student comprehension until the end of the course',
      ],
      correctOptionIndex: 0,
      explanation: `Introducing "${cleanTopic}" with intuition and a concrete example builds a mental model before formal abstraction.`,
    },
    {
      difficulty: 'Medium',
      questionText: `In ${cleanSubject}, why is verifying boundary conditions and assumptions critical when solving problems in "${cleanTopic}"?`,
      options: [
        'Boundary checks reveal when a theorem, algorithm, or model no longer holds',
        'Boundary checks replace the need for understanding core definitions',
        'Assumptions only apply to numerical rounding errors',
        'They are optional and never affect solution correctness',
      ],
      correctOptionIndex: 0,
      explanation: `Understanding boundary conditions in "${cleanTopic}" prevents misapplying rules outside their valid domain.`,
    },
    {
      difficulty: 'Medium',
      questionText: `A student studying "${cleanTopic}" in ${cleanSubject} arrives at an unexpected answer. Which diagnostic step best helps them learn?`,
      options: [
        'Trace each intermediate step against the governing principle to isolate the misconception',
        'Provide only the final answer without feedback',
        'Tell the student to restart from a different subject',
        'Ignore the reasoning process and focus solely on speed',
      ],
      correctOptionIndex: 0,
      explanation:
        'Step-by-step tracing pinpoints the exact conceptual gap while reinforcing problem-solving habits.',
    },
    {
      difficulty: 'Hard',
      questionText: `Which practice activity best measures deep mastery of "${cleanTopic}" at the ${levelLabel} level in ${cleanSubject}?`,
      options: [
        'Applying the concept to an unfamiliar problem variant and justifying each step',
        'Repeating a single solved example verbatim',
        'Listing vocabulary terms without context',
        'Guessing multiple-choice options without explanation',
      ],
      correctOptionIndex: 0,
      explanation:
        'Transferring knowledge to unfamiliar variants with justification demonstrates genuine conceptual mastery.',
    },
    {
      difficulty: 'Medium',
      questionText: `When connecting "${cleanTopic}" to broader themes in ${cleanSubject}, what should a tutor emphasize?`,
      options: [
        'How "${cleanTopic}" builds on prerequisites and enables downstream applications',
        'Treating "${cleanTopic}" as completely isolated from the rest of the syllabus',
        'Focusing exclusively on trivia rather than problem structure',
        'Discouraging questions about real-world use cases',
      ],
      correctOptionIndex: 0,
      explanation:
        'Connecting prerequisites and downstream applications helps students retain concepts long-term.',
    },
    {
      difficulty: 'Easy',
      questionText: `During a ${cleanSubject} session on "${cleanTopic}", how should a tutor check whether a student has truly understood a new method?`,
      options: [
        'Ask the student to explain the reasoning in their own words and solve a fresh example',
        'Ask "Did you understand?" and move on immediately upon hearing "yes"',
        'Read the textbook definition aloud twice',
        'Skip practice problems to save time',
      ],
      correctOptionIndex: 0,
      explanation:
        'Having the student articulate reasoning and apply it to a fresh example reveals true comprehension.',
    },
  ];

  const chosen = templates[variantIndex % templates.length];
  return {
    subjectKeywords: [normalizeText(cleanSubject)],
    topic: cleanTopic,
    difficulty: chosen.difficulty,
    academicLevels: [levelLabel],
    questionText: chosen.questionText,
    options: chosen.options,
    correctOptionIndex: chosen.correctOptionIndex,
    explanation: chosen.explanation,
  };
}

export function buildAssessmentQuestions(params: {
  subjectName: string;
  topics: string[];
  academicLevel: string;
  questionCount: number;
}): CuratedMcqItem[] {
  const count = Math.min(10, Math.max(5, params.questionCount));
  const subjectLower = normalizeText(params.subjectName);
  const topicsLower = params.topics.map(normalizeText).filter(Boolean);
  const levelLower = normalizeText(params.academicLevel);

  const scored = CURATED_MCQ_BANK.map((q) => {
    let score = 0;
    const subjectMatch = q.subjectKeywords.some(
      (kw) => subjectLower.includes(kw) || kw.includes(subjectLower)
    );
    if (subjectMatch) score += 10;

    const topicLower = normalizeText(q.topic);
    const topicMatch = topicsLower.some(
      (t) => topicLower.includes(t) || t.includes(topicLower)
    );
    if (topicMatch) score += 20;

    const levelMatch = q.academicLevels.some(
      (lvl) => normalizeText(lvl) === levelLower
    );
    if (levelMatch) score += 2;

    return { q, score, subjectMatch };
  })
    .filter((entry) => entry.subjectMatch)
    .sort((a, b) => b.score - a.score);

  const selected: CuratedMcqItem[] = [];
  const seenQuestions = new Set<string>();

  for (const entry of scored) {
    if (selected.length >= count) break;
    if (!seenQuestions.has(entry.q.questionText)) {
      seenQuestions.add(entry.q.questionText);
      selected.push(entry.q);
    }
  }

  const effectiveTopics =
    params.topics.length > 0 ? params.topics : [params.subjectName];
  let variant = 0;
  while (selected.length < count && variant < 30) {
    const topic = effectiveTopics[variant % effectiveTopics.length];
    const generated = generateDynamicTopicQuestion(
      params.subjectName,
      topic,
      params.academicLevel,
      variant
    );
    if (!seenQuestions.has(generated.questionText)) {
      seenQuestions.add(generated.questionText);
      selected.push(generated);
    }
    variant += 1;
  }

  return selected.slice(0, count);
}

/**
 * Validates generated MCQ items before persisting them into `assessment_questions`.
 * Ensures 5-10 questions, 4 distinct non-empty options, integer correctOptionIndex in 0..3,
 * non-empty questionText & topic, no duplicate questions, and >= 2 difficulty levels when count >= 5.
 */
export function validateGeneratedMcqQuestions(
  questions: CuratedMcqItem[]
): CuratedMcqItem[] {
  if (!Array.isArray(questions) || questions.length < 5 || questions.length > 10) {
    throw new ValidationError(
      'Assessment must contain between 5 and 10 questions.',
      { count: Array.isArray(questions) ? questions.length : 0 }
    );
  }

  const seenQuestions = new Set<string>();
  const difficulties = new Set<string>();

  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i];
    const questionText =
      typeof q?.questionText === 'string' ? q.questionText.trim() : '';
    if (!questionText) {
      throw new ValidationError(`Question ${i + 1} has empty questionText.`, {
        index: i,
      });
    }

    const normalizedQuestion = questionText.toLowerCase();
    if (seenQuestions.has(normalizedQuestion)) {
      throw new ValidationError(
        `Duplicate question detected at position ${i + 1}.`,
        { index: i }
      );
    }
    seenQuestions.add(normalizedQuestion);

    const topic = typeof q?.topic === 'string' ? q.topic.trim() : '';
    if (!topic) {
      throw new ValidationError(`Question ${i + 1} has empty topic.`, {
        index: i,
      });
    }

    if (!Array.isArray(q?.options) || q.options.length !== 4) {
      throw new ValidationError(
        `Question ${i + 1} must have exactly 4 options.`,
        { index: i }
      );
    }

    const cleanedOptions = q.options.map((opt) =>
      typeof opt === 'string' ? opt.trim() : ''
    );
    if (cleanedOptions.some((opt) => !opt)) {
      throw new ValidationError(
        `Question ${i + 1} contains an empty option.`,
        { index: i }
      );
    }

    const distinctOptions = new Set(cleanedOptions.map((opt) => opt.toLowerCase()));
    if (distinctOptions.size !== 4) {
      throw new ValidationError(
        `Question ${i + 1} must have 4 distinct options.`,
        { index: i }
      );
    }

    if (
      typeof q?.correctOptionIndex !== 'number' ||
      !Number.isInteger(q.correctOptionIndex) ||
      q.correctOptionIndex < 0 ||
      q.correctOptionIndex > 3
    ) {
      throw new ValidationError(
        `Question ${i + 1} has an invalid correctOptionIndex (must be integer 0..3).`,
        { index: i }
      );
    }

    const difficulty =
      typeof q?.difficulty === 'string' ? q.difficulty.trim().toLowerCase() : '';
    if (difficulty) {
      difficulties.add(difficulty);
    }
  }

  if (questions.length >= 5 && difficulties.size < 2) {
    throw new ValidationError(
      'Assessment with 5 or more questions must include at least 2 difficulty levels.',
      { difficultyCount: difficulties.size }
    );
  }

  return questions;
}

// =============================================================================
// DB Row Interfaces & Mappers
// =============================================================================

interface TutorProfileRow {
  id: string;
  user_id: string;
  cognito_sub: string | null;
  peer_learning_profile_id: string | null;
  qualification: string;
  experience_summary: string;
  academic_levels: string[];
  preferred_languages: string[];
  tutoring_mode: TutoringMode;
  bio: string;
  approval_status: TutorApprovalStatus;
  is_discoverable: boolean;
  verified_qualification_notes: string | null;
  created_at: string;
  updated_at: string;
}

interface TutorSubjectRow {
  id: string;
  tutor_profile_id: string;
  subject_id: string | null;
  subject_name: string;
  topics: string[];
  academic_level: string;
  is_verified: boolean;
  created_at: string;
  updated_at: string;
}

interface TutorAssessmentRow {
  id: string;
  tutor_profile_id: string;
  user_id: string;
  subject_id: string | null;
  subject_name: string;
  topics: string[];
  academic_level: string;
  question_count: number;
  passing_score_percent: string | number;
  review_score_percent: string | number;
  score_percent: string | number | null;
  correct_count: number | null;
  total_count: number | null;
  topic_summary: TopicSummaryItem[];
  attempt_number: number;
  status: AssessmentStatus;
  started_at: string;
  submitted_at: string | null;
  created_at: string;
}

interface AssessmentQuestionRow {
  id: string;
  assessment_id: string;
  question_order: number;
  topic: string;
  difficulty: string;
  question_text: string;
  options: string[];
  correct_option_index: number;
  explanation: string;
  created_at: string;
}

interface AssessmentResponseRow {
  id: string;
  assessment_id: string;
  question_id: string;
  user_id: string;
  selected_option_index: number;
  is_correct: boolean;
  created_at: string;
}

interface TutorApplicationRow {
  id: string;
  tutor_profile_id: string;
  user_id: string;
  cognito_sub: string | null;
  latest_assessment_id: string | null;
  status: TutorApplicationStatus;
  assessment_summary: Record<string, unknown>;
  qualification_summary: string;
  applicant_notes: string;
  admin_notes: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  submitted_at: string;
  created_at: string;
  updated_at: string;
}

export interface TopicSummaryItem {
  topic: string;
  correct: number;
  total: number;
  scorePercent: number;
}

export interface SanitizedAssessmentQuestionDto {
  id: string;
  assessmentId: string;
  questionOrder: number;
  topic: string;
  difficulty: string;
  questionText: string;
  options: string[];
}

export interface GradedAssessmentQuestionDto extends SanitizedAssessmentQuestionDto {
  correctOptionIndex: number;
  selectedOptionIndex: number | null;
  isCorrect: boolean;
  explanation: string;
}

function mapTutorProfile(row: TutorProfileRow) {
  return {
    id: row.id,
    userId: row.user_id,
    peerLearningProfileId: row.peer_learning_profile_id,
    qualification: row.qualification,
    experienceSummary: row.experience_summary,
    academicLevels: row.academic_levels ?? [],
    preferredLanguages: row.preferred_languages ?? [],
    tutoringMode: row.tutoring_mode,
    bio: row.bio,
    approvalStatus: row.approval_status,
    isDiscoverable: Boolean(row.is_discoverable),
    verifiedQualificationNotes: row.verified_qualification_notes ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapTutorSubject(row: TutorSubjectRow) {
  return {
    id: row.id,
    tutorProfileId: row.tutor_profile_id,
    subjectId: row.subject_id,
    subjectName: row.subject_name,
    topics: row.topics ?? [],
    academicLevel: row.academic_level,
    isVerified: Boolean(row.is_verified),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAssessment(row: TutorAssessmentRow) {
  return {
    id: row.id,
    tutorProfileId: row.tutor_profile_id,
    userId: row.user_id,
    subjectId: row.subject_id,
    subjectName: row.subject_name,
    topics: row.topics ?? [],
    academicLevel: row.academic_level,
    questionCount: Number(row.question_count),
    passingScorePercent: Number(row.passing_score_percent),
    reviewScorePercent: Number(row.review_score_percent),
    scorePercent: row.score_percent !== null ? Number(row.score_percent) : null,
    correctCount: row.correct_count !== null ? Number(row.correct_count) : null,
    totalCount: row.total_count !== null ? Number(row.total_count) : null,
    topicSummary: Array.isArray(row.topic_summary) ? row.topic_summary : [],
    attemptNumber: Number(row.attempt_number),
    status: row.status,
    startedAt: row.started_at,
    submittedAt: row.submitted_at,
    createdAt: row.created_at,
  };
}

function mapSanitizedQuestion(row: AssessmentQuestionRow): SanitizedAssessmentQuestionDto {
  return {
    id: row.id,
    assessmentId: row.assessment_id,
    questionOrder: Number(row.question_order),
    topic: row.topic,
    difficulty: row.difficulty,
    questionText: row.question_text,
    options: Array.isArray(row.options) ? row.options : [],
  };
}

function mapApplication(row: TutorApplicationRow) {
  return {
    id: row.id,
    tutorProfileId: row.tutor_profile_id,
    userId: row.user_id,
    latestAssessmentId: row.latest_assessment_id,
    status: row.status,
    assessmentSummary: row.assessment_summary ?? {},
    qualificationSummary: row.qualification_summary,
    applicantNotes: row.applicant_notes,
    adminNotes: row.admin_notes,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    submittedAt: row.submitted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// =============================================================================
// Student Service Operations
// =============================================================================

export async function getMyTutorOnboardingProfile(user: AuthenticatedUser) {
  const profileResult = await query<TutorProfileRow>(
    `SELECT * FROM tutor_profiles WHERE user_id = $1 LIMIT 1`,
    [user.id]
  );
  const profileRow = profileResult.rows[0] ?? null;

  if (!profileRow) {
    return {
      profile: null,
      subjects: [],
      latestAssessment: null,
      application: null,
    };
  }

  const [subjectsResult, assessmentResult, applicationResult] = await Promise.all([
    query<TutorSubjectRow>(
      `SELECT * FROM tutor_subjects WHERE tutor_profile_id = $1 ORDER BY created_at ASC`,
      [profileRow.id]
    ),
    query<TutorAssessmentRow>(
      `SELECT * FROM tutor_assessments WHERE tutor_profile_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [profileRow.id]
    ),
    query<TutorApplicationRow>(
      `SELECT * FROM tutor_applications WHERE tutor_profile_id = $1 LIMIT 1`,
      [profileRow.id]
    ),
  ]);

  const latestAssessmentRow = assessmentResult.rows[0] ?? null;
  let latestAssessment: Record<string, unknown> | null = null;
  if (latestAssessmentRow) {
    const questionsResult = await query<AssessmentQuestionRow>(
      `SELECT * FROM assessment_questions WHERE assessment_id = $1 ORDER BY question_order ASC`,
      [latestAssessmentRow.id]
    );
    const mapped = mapAssessment(latestAssessmentRow);
    if (latestAssessmentRow.status === 'IN_PROGRESS') {
      latestAssessment = {
        ...mapped,
        questions: questionsResult.rows.map(mapSanitizedQuestion),
      };
    } else {
      latestAssessment = {
        ...mapped,
        questions: questionsResult.rows.map(mapSanitizedQuestion),
      };
    }
  }

  return {
    profile: mapTutorProfile(profileRow),
    subjects: subjectsResult.rows.map(mapTutorSubject),
    latestAssessment,
    application: applicationResult.rows[0]
      ? mapApplication(applicationResult.rows[0])
      : null,
  };
}

export async function upsertTutorPreferences(
  user: AuthenticatedUser,
  input: {
    qualification: string;
    experience?: string;
    experienceSummary?: string;
    academicLevels: string[];
    preferredLanguages: string[];
    tutoringMode: TutoringMode;
    bio: string;
    subjects: Array<{
      subjectId?: string | null;
      subjectName: string;
      topics: string[];
      academicLevel: string;
    }>;
  }
) {
  const experienceSummary = (input.experience ?? input.experienceSummary ?? '').trim();

  return withTransaction(async (client: PoolClient) => {
    const existingResult = await client.query<TutorProfileRow>(
      `SELECT * FROM tutor_profiles WHERE user_id = $1 LIMIT 1`,
      [user.id]
    );

    let profileRow: TutorProfileRow;
    if (existingResult.rows[0]) {
      const updated = await client.query<TutorProfileRow>(
        `UPDATE tutor_profiles
         SET qualification = $1,
             experience_summary = $2,
             academic_levels = $3,
             preferred_languages = $4,
             tutoring_mode = $5,
             bio = $6,
             updated_at = NOW()
         WHERE id = $7
         RETURNING *`,
        [
          input.qualification,
          experienceSummary,
          input.academicLevels,
          input.preferredLanguages,
          input.tutoringMode,
          input.bio,
          existingResult.rows[0].id,
        ]
      );
      profileRow = updated.rows[0];
    } else {
      const profileId = `tp-${randomUUID()}`;
      const inserted = await client.query<TutorProfileRow>(
        `INSERT INTO tutor_profiles (
           id, user_id, cognito_sub, qualification, experience_summary,
           academic_levels, preferred_languages, tutoring_mode, bio,
           approval_status, is_discoverable
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'DRAFT', FALSE)
         RETURNING *`,
        [
          profileId,
          user.id,
          user.cognitoSub ?? null,
          input.qualification,
          experienceSummary,
          input.academicLevels,
          input.preferredLanguages,
          input.tutoringMode,
          input.bio,
        ]
      );
      profileRow = inserted.rows[0];
    }

    await client.query(`DELETE FROM tutor_subjects WHERE tutor_profile_id = $1`, [
      profileRow.id,
    ]);

    const subjectRows: TutorSubjectRow[] = [];
    for (const subject of input.subjects) {
      const subId = `ts-${randomUUID()}`;
      const insertedSubject = await client.query<TutorSubjectRow>(
        `INSERT INTO tutor_subjects (
           id, tutor_profile_id, subject_id, subject_name, topics, academic_level, is_verified
         )
         VALUES ($1, $2, $3, $4, $5, $6, FALSE)
         RETURNING *`,
        [
          subId,
          profileRow.id,
          subject.subjectId ?? null,
          subject.subjectName.trim(),
          subject.topics,
          subject.academicLevel,
        ]
      );
      subjectRows.push(insertedSubject.rows[0]);
    }

    return {
      profile: mapTutorProfile(profileRow),
      subjects: subjectRows.map(mapTutorSubject),
    };
  });
}

export async function generateTutorAssessment(
  user: AuthenticatedUser,
  input: {
    subjectId?: string | null;
    subjectName: string;
    topics: string[];
    academicLevel: string;
    questionCount: number;
  }
) {
  let preGeneratedItems: CuratedMcqItem[] | null = null;
  const geminiRawItems = await generateTopicMcqsWithGemini({
    subjectName: input.subjectName,
    topics: input.topics,
    academicLevel: input.academicLevel,
    questionCount: input.questionCount,
  });
  if (geminiRawItems && geminiRawItems.length > 0) {
    try {
      const normalized: CuratedMcqItem[] = geminiRawItems.map((item) => {
        const diffLower = item.difficulty.trim().toLowerCase();
        const difficulty: 'Easy' | 'Medium' | 'Hard' =
          diffLower === 'easy'
            ? 'Easy'
            : diffLower === 'hard'
              ? 'Hard'
              : 'Medium';
        return {
          subjectKeywords: [normalizeText(input.subjectName)],
          topic: item.topic,
          difficulty,
          academicLevels: [input.academicLevel],
          questionText: item.questionText,
          options: item.options,
          correctOptionIndex: item.correctOptionIndex,
          explanation: item.explanation,
        };
      });
      preGeneratedItems = validateGeneratedMcqQuestions(normalized);
    } catch {
      preGeneratedItems = null;
    }
  }

  return withTransaction(async (client: PoolClient) => {
    const profileResult = await client.query<TutorProfileRow>(
      `SELECT * FROM tutor_profiles WHERE user_id = $1 LIMIT 1`,
      [user.id]
    );
    const profile = profileResult.rows[0];
    if (!profile) {
      throw new BadRequestError(
        'Please save your tutor preferences and subjects before starting an assessment.',
        'TUTOR_PROFILE_REQUIRED'
      );
    }

    const attemptsResult = await client.query<TutorAssessmentRow>(
      `SELECT * FROM tutor_assessments
       WHERE tutor_profile_id = $1 AND LOWER(subject_name) = LOWER($2)
       ORDER BY attempt_number DESC`,
      [profile.id, input.subjectName.trim()]
    );

    const existingAttempts = attemptsResult.rows;
    const maxAttempts = env.TUTOR_MAX_RETAKE_ATTEMPTS;
    if (existingAttempts.length >= maxAttempts) {
      throw new ConflictError(
        `Maximum assessment attempts (${maxAttempts}) reached for ${input.subjectName}.`,
        'MAX_RETAKE_ATTEMPTS_REACHED',
        { maxAttempts, attemptsUsed: existingAttempts.length }
      );
    }

    const cooldownMinutes = env.TUTOR_RETAKE_COOLDOWN_MINUTES;
    if (cooldownMinutes > 0) {
      const latestSubmitted = existingAttempts.find(
        (attempt) => attempt.status !== 'IN_PROGRESS' && Boolean(attempt.submitted_at)
      );
      if (latestSubmitted?.submitted_at) {
        const submittedAtMs = new Date(latestSubmitted.submitted_at).getTime();
        if (Number.isFinite(submittedAtMs)) {
          const nextRetakeAtMs = submittedAtMs + cooldownMinutes * 60 * 1000;
          if (Date.now() < nextRetakeAtMs) {
            const nextRetakeAt = new Date(nextRetakeAtMs).toISOString();
            const remainingMinutes = Math.ceil((nextRetakeAtMs - Date.now()) / 60000);
            throw new TooManyRequestsError(
              `Please wait ${remainingMinutes} minute(s) before retaking the ${input.subjectName.trim()} assessment.`,
              'RETAKE_COOLDOWN_ACTIVE',
              {
                cooldownMinutes,
                nextRetakeAt,
                lastSubmittedAt: latestSubmitted.submitted_at,
              }
            );
          }
        }
      }
    }

    const nextAttemptNumber =
      existingAttempts.length > 0
        ? Number(existingAttempts[0].attempt_number) + 1
        : 1;

    const generatedItems =
      preGeneratedItems ??
      validateGeneratedMcqQuestions(
        buildAssessmentQuestions({
          subjectName: input.subjectName,
          topics: input.topics,
          academicLevel: input.academicLevel,
          questionCount: input.questionCount,
        })
      );

    const assessmentId = `ta-${randomUUID()}`;
    const insertedAssessment = await client.query<TutorAssessmentRow>(
      `INSERT INTO tutor_assessments (
         id, tutor_profile_id, user_id, subject_id, subject_name, topics,
         academic_level, question_count, passing_score_percent, review_score_percent,
         attempt_number, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'IN_PROGRESS')
       RETURNING *`,
      [
        assessmentId,
        profile.id,
        user.id,
        input.subjectId ?? null,
        input.subjectName.trim(),
        input.topics,
        input.academicLevel,
        generatedItems.length,
        env.TUTOR_PASSING_SCORE,
        env.TUTOR_REVIEW_SCORE,
        nextAttemptNumber,
      ]
    );

    const sanitizedQuestions: SanitizedAssessmentQuestionDto[] = [];
    for (let i = 0; i < generatedItems.length; i += 1) {
      const item = generatedItems[i];
      const questionId = `aq-${randomUUID()}`;
      const insertedQ = await client.query<AssessmentQuestionRow>(
        `INSERT INTO assessment_questions (
           id, assessment_id, question_order, topic, difficulty,
           question_text, options, correct_option_index, explanation
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7::JSONB, $8, $9)
         RETURNING *`,
        [
          questionId,
          assessmentId,
          i + 1,
          item.topic,
          item.difficulty,
          item.questionText,
          JSON.stringify(item.options),
          item.correctOptionIndex,
          item.explanation,
        ]
      );
      sanitizedQuestions.push(mapSanitizedQuestion(insertedQ.rows[0]));
    }

    return {
      assessment: mapAssessment(insertedAssessment.rows[0]),
      questions: sanitizedQuestions,
      maxAttempts,
      attemptsRemaining: Math.max(0, maxAttempts - nextAttemptNumber),
    };
  });
}

export async function submitTutorAssessment(
  user: AuthenticatedUser,
  assessmentId: string,
  input: {
    answers: Array<{ questionId: string; selectedOptionIndex: number }>;
    applicantNotes?: string;
  }
) {
  return withTransaction(async (client: PoolClient) => {
    const assessmentResult = await client.query<TutorAssessmentRow>(
      `SELECT * FROM tutor_assessments WHERE id = $1 LIMIT 1`,
      [assessmentId]
    );
    const assessment = assessmentResult.rows[0];
    if (!assessment) {
      throw new NotFoundError('Assessment not found.', 'ASSESSMENT_NOT_FOUND');
    }
    if (assessment.user_id !== user.id) {
      throw new ForbiddenError(
        'You do not have permission to submit this assessment.',
        'ASSESSMENT_FORBIDDEN'
      );
    }
    if (assessment.status !== 'IN_PROGRESS') {
      throw new ConflictError(
        'This assessment has already been submitted.',
        'ASSESSMENT_ALREADY_SUBMITTED'
      );
    }

    const questionsResult = await client.query<AssessmentQuestionRow>(
      `SELECT * FROM assessment_questions WHERE assessment_id = $1 ORDER BY question_order ASC`,
      [assessmentId]
    );
    const questions = questionsResult.rows;
    const questionById = new Map(questions.map((q) => [q.id, q]));

    const answerByQuestionId = new Map<string, number>();
    for (const ans of input.answers) {
      const q = questionById.get(ans.questionId);
      if (!q) {
        throw new BadRequestError(
          `Question ${ans.questionId} does not belong to this assessment.`,
          'INVALID_ASSESSMENT_QUESTION'
        );
      }
      const optionsCount = Array.isArray(q.options) ? q.options.length : 0;
      if (ans.selectedOptionIndex < 0 || ans.selectedOptionIndex >= optionsCount) {
        throw new BadRequestError(
          `Selected option index ${ans.selectedOptionIndex} is out of range for question ${ans.questionId}.`,
          'INVALID_OPTION_INDEX'
        );
      }
      answerByQuestionId.set(ans.questionId, ans.selectedOptionIndex);
    }

    let correctCount = 0;
    const totalCount = questions.length;
    const topicBuckets = new Map<string, { correct: number; total: number }>();
    const gradedQuestions: GradedAssessmentQuestionDto[] = [];

    for (const q of questions) {
      const selected = answerByQuestionId.get(q.id);
      const isCorrect =
        selected !== undefined && selected === Number(q.correct_option_index);

      if (isCorrect) {
        correctCount += 1;
      }

      const bucket = topicBuckets.get(q.topic) ?? { correct: 0, total: 0 };
      bucket.total += 1;
      if (isCorrect) bucket.correct += 1;
      topicBuckets.set(q.topic, bucket);

      if (selected !== undefined) {
        await client.query(
          `INSERT INTO assessment_responses (
             id, assessment_id, question_id, user_id, selected_option_index, is_correct
           )
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [`ar-${randomUUID()}`, assessmentId, q.id, user.id, selected, isCorrect]
        );
      }

      gradedQuestions.push({
        ...mapSanitizedQuestion(q),
        correctOptionIndex: Number(q.correct_option_index),
        selectedOptionIndex: selected ?? null,
        isCorrect,
        explanation: q.explanation,
      });
    }

    const scorePercent =
      totalCount > 0 ? Math.round((correctCount / totalCount) * 10000) / 100 : 0;
    const passingScore = Number(assessment.passing_score_percent);
    const reviewScore = Number(assessment.review_score_percent);

    let nextAssessmentStatus: AssessmentStatus;
    let nextApplicationStatus: TutorApplicationStatus;
    let nextProfileStatus: TutorApprovalStatus;

    if (scorePercent >= passingScore) {
      nextAssessmentStatus = 'PASSED';
      nextApplicationStatus = 'PENDING_REVIEW';
      nextProfileStatus = 'PENDING_REVIEW';
    } else if (scorePercent >= reviewScore) {
      nextAssessmentStatus = 'REVIEW_REQUIRED';
      nextApplicationStatus = 'PENDING_REVIEW';
      nextProfileStatus = 'PENDING_REVIEW';
    } else {
      nextAssessmentStatus = 'FAILED';
      nextApplicationStatus = 'RETAKE_REQUIRED';
      nextProfileStatus = 'RETAKE_REQUIRED';
    }

    const topicSummary: TopicSummaryItem[] = Array.from(topicBuckets.entries()).map(
      ([topic, stats]) => ({
        topic,
        correct: stats.correct,
        total: stats.total,
        scorePercent:
          stats.total > 0
            ? Math.round((stats.correct / stats.total) * 10000) / 100
            : 0,
      })
    );

    const updatedAssessmentResult = await client.query<TutorAssessmentRow>(
      `UPDATE tutor_assessments
       SET score_percent = $1,
           correct_count = $2,
           total_count = $3,
           topic_summary = $4::JSONB,
           status = $5,
           submitted_at = NOW()
       WHERE id = $6
       RETURNING *`,
      [
        scorePercent,
        correctCount,
        totalCount,
        JSON.stringify(topicSummary),
        nextAssessmentStatus,
        assessmentId,
      ]
    );

    const profileResult = await client.query<TutorProfileRow>(
      `UPDATE tutor_profiles
       SET approval_status = $1,
           updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [nextProfileStatus, assessment.tutor_profile_id]
    );
    const profile = profileResult.rows[0];

    const assessmentSummaryPayload = {
      assessmentId,
      subjectName: assessment.subject_name,
      academicLevel: assessment.academic_level,
      attemptNumber: Number(assessment.attempt_number),
      scorePercent,
      correctCount,
      totalCount,
      status: nextAssessmentStatus,
      topicSummary,
      submittedAt: updatedAssessmentResult.rows[0].submitted_at,
    };

    const qualificationSummary = profile
      ? `${profile.qualification} | ${profile.experience_summary}`.slice(0, 500)
      : '';

    const existingAppResult = await client.query<TutorApplicationRow>(
      `SELECT * FROM tutor_applications WHERE tutor_profile_id = $1 LIMIT 1`,
      [assessment.tutor_profile_id]
    );

    let applicationRow: TutorApplicationRow;
    if (existingAppResult.rows[0]) {
      const updatedApp = await client.query<TutorApplicationRow>(
        `UPDATE tutor_applications
         SET latest_assessment_id = $1,
             status = $2,
             assessment_summary = $3::JSONB,
             qualification_summary = $4,
             applicant_notes = $5,
             submitted_at = NOW(),
             updated_at = NOW()
         WHERE id = $6
         RETURNING *`,
        [
          assessmentId,
          nextApplicationStatus,
          JSON.stringify(assessmentSummaryPayload),
          qualificationSummary,
          input.applicantNotes ?? existingAppResult.rows[0].applicant_notes ?? '',
          existingAppResult.rows[0].id,
        ]
      );
      applicationRow = updatedApp.rows[0];
    } else {
      const insertedApp = await client.query<TutorApplicationRow>(
        `INSERT INTO tutor_applications (
           id, tutor_profile_id, user_id, cognito_sub, latest_assessment_id,
           status, assessment_summary, qualification_summary, applicant_notes
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7::JSONB, $8, $9)
         RETURNING *`,
        [
          `tapp-${randomUUID()}`,
          assessment.tutor_profile_id,
          user.id,
          user.cognitoSub ?? null,
          assessmentId,
          nextApplicationStatus,
          JSON.stringify(assessmentSummaryPayload),
          qualificationSummary,
          input.applicantNotes ?? '',
        ]
      );
      applicationRow = insertedApp.rows[0];
    }

    return {
      assessment: mapAssessment(updatedAssessmentResult.rows[0]),
      results: gradedQuestions,
      topicSummary,
      application: mapApplication(applicationRow),
    };
  });
}

export async function getTutorAssessmentById(
  user: AuthenticatedUser,
  assessmentId: string
) {
  const assessmentResult = await query<TutorAssessmentRow>(
    `SELECT * FROM tutor_assessments WHERE id = $1 LIMIT 1`,
    [assessmentId]
  );
  const assessment = assessmentResult.rows[0];
  if (!assessment) {
    throw new NotFoundError('Assessment not found.', 'ASSESSMENT_NOT_FOUND');
  }

  const isAdmin = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
  if (assessment.user_id !== user.id && !isAdmin) {
    throw new ForbiddenError(
      'You do not have permission to view this assessment.',
      'ASSESSMENT_FORBIDDEN'
    );
  }

  const questionsResult = await query<AssessmentQuestionRow>(
    `SELECT * FROM assessment_questions WHERE assessment_id = $1 ORDER BY question_order ASC`,
    [assessmentId]
  );

  if (assessment.status === 'IN_PROGRESS') {
    return {
      assessment: mapAssessment(assessment),
      questions: questionsResult.rows.map(mapSanitizedQuestion),
    };
  }

  const responsesResult = await query<AssessmentResponseRow>(
    `SELECT * FROM assessment_responses WHERE assessment_id = $1`,
    [assessmentId]
  );
  const responseByQuestionId = new Map(
    responsesResult.rows.map((r) => [r.question_id, r])
  );

  const gradedQuestions: GradedAssessmentQuestionDto[] = questionsResult.rows.map((q) => {
    const resp = responseByQuestionId.get(q.id);
    return {
      ...mapSanitizedQuestion(q),
      correctOptionIndex: Number(q.correct_option_index),
      selectedOptionIndex: resp ? Number(resp.selected_option_index) : null,
      isCorrect: resp ? Boolean(resp.is_correct) : false,
      explanation: q.explanation,
    };
  });

  return {
    assessment: mapAssessment(assessment),
    questions: gradedQuestions,
  };
}

export async function getMyTutorApplication(user: AuthenticatedUser) {
  const [profileResult, appResult] = await Promise.all([
    query<TutorProfileRow>(`SELECT * FROM tutor_profiles WHERE user_id = $1 LIMIT 1`, [
      user.id,
    ]),
    query<TutorApplicationRow>(
      `SELECT * FROM tutor_applications WHERE user_id = $1 LIMIT 1`,
      [user.id]
    ),
  ]);

  const profile = profileResult.rows[0] ?? null;
  const subjects = profile
    ? (
        await query<TutorSubjectRow>(
          `SELECT * FROM tutor_subjects WHERE tutor_profile_id = $1 ORDER BY created_at ASC`,
          [profile.id]
        )
      ).rows.map(mapTutorSubject)
    : [];

  return {
    application: appResult.rows[0] ? mapApplication(appResult.rows[0]) : null,
    profile: profile ? mapTutorProfile(profile) : null,
    subjects,
  };
}

export async function listApprovedTutors() {
  const profilesResult = await query<
    TutorProfileRow & {
      user_name: string;
      user_email: string;
      avatar_initials: string;
      branch: string | null;
      semester: number | null;
      assessment_summary: Record<string, unknown> | null;
    }
  >(
    `SELECT tp.*,
            u.name AS user_name,
            u.email AS user_email,
            u.avatar_initials,
            u.branch,
            u.semester,
            ta.assessment_summary
     FROM tutor_profiles tp
     JOIN users u ON u.id = tp.user_id
     LEFT JOIN tutor_applications ta ON ta.tutor_profile_id = tp.id
     WHERE tp.approval_status = 'APPROVED' AND tp.is_discoverable = TRUE
     ORDER BY tp.updated_at DESC`
  );

  const profileIds = profilesResult.rows.map((r) => r.id);
  const userIds = profilesResult.rows.map((r) => r.user_id);
  const subjectsByProfileId = new Map<string, ReturnType<typeof mapTutorSubject>[]>();
  const feedbackByUserId = new Map<
    string,
    Array<{
      id: string;
      rating: number;
      comment: string;
      helpfulnessTags: string[];
      attended: boolean;
      createdAt: string;
    }>
  >();

  if (profileIds.length > 0) {
    const subjectsResult = await query<TutorSubjectRow>(
      `SELECT * FROM tutor_subjects WHERE tutor_profile_id = ANY($1::TEXT[]) ORDER BY created_at ASC`,
      [profileIds]
    );
    for (const row of subjectsResult.rows) {
      const list = subjectsByProfileId.get(row.tutor_profile_id) ?? [];
      list.push(mapTutorSubject(row));
      subjectsByProfileId.set(row.tutor_profile_id, list);
    }
  }

  if (userIds.length > 0) {
    try {
      const feedbackResult = await query<{
        id: string;
        reviewee_id: string;
        rating: number;
        comment: string;
        helpfulness_tags: string[] | null;
        attended: boolean;
        created_at: string;
      }>(
        `SELECT id, reviewee_id, rating, comment, helpfulness_tags, attended, created_at
         FROM peer_collaboration_feedback
         WHERE reviewee_id = ANY($1::TEXT[])
         ORDER BY created_at DESC`,
        [userIds]
      );
      for (const fb of feedbackResult.rows) {
        const list = feedbackByUserId.get(fb.reviewee_id) ?? [];
        list.push({
          id: fb.id,
          rating: Number(fb.rating),
          comment: fb.comment ?? '',
          helpfulnessTags: Array.isArray(fb.helpfulness_tags) ? fb.helpfulness_tags : [],
          attended: Boolean(fb.attended),
          createdAt: fb.created_at,
        });
        feedbackByUserId.set(fb.reviewee_id, list);
      }
    } catch {
      // Safe fallback when peer feedback table is unavailable
    }
  }

  return profilesResult.rows.map((row) => {
    const assessmentSummary = (row.assessment_summary ?? {}) as Record<string, unknown>;
    const verifiedFeedback = feedbackByUserId.get(row.user_id) ?? [];
    const feedbackCount = verifiedFeedback.length;
    const averageRating =
      feedbackCount > 0
        ? Math.round(
            (verifiedFeedback.reduce((sum, item) => sum + item.rating, 0) /
              feedbackCount) *
              100
          ) / 100
        : null;

    return {
      id: row.id,
      userId: row.user_id,
      peerLearningProfileId: row.peer_learning_profile_id,
      name: row.user_name,
      email: row.user_email,
      avatarInitials: row.avatar_initials,
      branch: row.branch,
      semester: row.semester,
      qualification: row.qualification,
      declaredQualification: row.qualification,
      experienceSummary: row.experience_summary,
      academicLevels: row.academic_levels ?? [],
      preferredLanguages: row.preferred_languages ?? [],
      tutoringMode: row.tutoring_mode,
      bio: row.bio,
      approvalStatus: row.approval_status,
      isDiscoverable: Boolean(row.is_discoverable),
      subjects: subjectsByProfileId.get(row.id) ?? [],
      assessmentSummary,
      assessmentScore:
        typeof assessmentSummary.scorePercent === 'number'
          ? assessmentSummary.scorePercent
          : null,
      assessmentDate:
        typeof assessmentSummary.submittedAt === 'string'
          ? assessmentSummary.submittedAt
          : null,
      assessmentStatus:
        typeof assessmentSummary.status === 'string'
          ? assessmentSummary.status
          : null,
      verifiedQualificationNotes: row.verified_qualification_notes ?? null,
      verifiedFeedback,
      averageRating,
      feedbackCount,
      scoreDisclaimer: TUTOR_SCORE_DISCLAIMER,
      updatedAt: row.updated_at,
    };
  });
}

// =============================================================================
// Admin Service Operations
// =============================================================================

export async function listAdminTutorApplications(status?: TutorApplicationStatus) {
  const params: unknown[] = [];
  const whereClause = status ? `WHERE ta.status = $1` : '';
  if (status) {
    params.push(status);
  }

  const result = await query<
    TutorApplicationRow & {
      user_name: string;
      user_email: string;
      member_id: string;
      qualification: string;
      experience_summary: string;
      academic_levels: string[];
      preferred_languages: string[];
      tutoring_mode: TutoringMode;
      bio: string;
      approval_status: TutorApprovalStatus;
      is_discoverable: boolean;
      verified_qualification_notes: string | null;
    }
  >(
    `SELECT ta.*,
            u.name AS user_name,
            u.email AS user_email,
            u.member_id,
            tp.qualification,
            tp.experience_summary,
            tp.academic_levels,
            tp.preferred_languages,
            tp.tutoring_mode,
            tp.bio,
            tp.approval_status,
            tp.is_discoverable,
            tp.verified_qualification_notes
     FROM tutor_applications ta
     JOIN tutor_profiles tp ON tp.id = ta.tutor_profile_id
     JOIN users u ON u.id = ta.user_id
     ${whereClause}
     ORDER BY ta.submitted_at DESC`,
    params
  );

  const profileIds = result.rows.map((r) => r.tutor_profile_id);
  const subjectsByProfileId = new Map<string, ReturnType<typeof mapTutorSubject>[]>();
  if (profileIds.length > 0) {
    const subjectsResult = await query<TutorSubjectRow>(
      `SELECT * FROM tutor_subjects WHERE tutor_profile_id = ANY($1::TEXT[]) ORDER BY created_at ASC`,
      [profileIds]
    );
    for (const s of subjectsResult.rows) {
      const list = subjectsByProfileId.get(s.tutor_profile_id) ?? [];
      list.push(mapTutorSubject(s));
      subjectsByProfileId.set(s.tutor_profile_id, list);
    }
  }

  return result.rows.map((row) => ({
    ...mapApplication(row),
    applicant: {
      id: row.user_id,
      name: row.user_name,
      email: row.user_email,
      memberId: row.member_id,
    },
    profile: {
      id: row.tutor_profile_id,
      qualification: row.qualification,
      experienceSummary: row.experience_summary,
      academicLevels: row.academic_levels ?? [],
      preferredLanguages: row.preferred_languages ?? [],
      tutoringMode: row.tutoring_mode,
      bio: row.bio,
      approvalStatus: row.approval_status,
      isDiscoverable: Boolean(row.is_discoverable),
      verifiedQualificationNotes: row.verified_qualification_notes ?? null,
    },
    subjects: subjectsByProfileId.get(row.tutor_profile_id) ?? [],
  }));
}

export async function reviewTutorApplication(
  admin: AuthenticatedUser,
  applicationId: string,
  input: {
    status: TutorApplicationStatus;
    adminNotes?: string | null;
    verifiedQualificationNotes?: string | null;
  }
) {
  return withTransaction(async (client: PoolClient) => {
    const appResult = await client.query<TutorApplicationRow>(
      `SELECT * FROM tutor_applications WHERE id = $1 LIMIT 1`,
      [applicationId]
    );
    const application = appResult.rows[0];
    if (!application) {
      throw new NotFoundError('Tutor application not found.', 'APPLICATION_NOT_FOUND');
    }

    const updatedAppResult = await client.query<TutorApplicationRow>(
      `UPDATE tutor_applications
       SET status = $1,
           admin_notes = COALESCE($2, admin_notes),
           reviewed_by = $3,
           reviewed_at = NOW(),
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [input.status, input.adminNotes ?? null, admin.id, applicationId]
    );

    const isApproved = input.status === 'APPROVED';

    const updatedProfileResult = await client.query<TutorProfileRow>(
      `UPDATE tutor_profiles
       SET approval_status = $1,
           is_discoverable = $2,
           verified_qualification_notes = COALESCE($3, verified_qualification_notes),
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [
        input.status,
        isApproved,
        input.verifiedQualificationNotes ?? null,
        application.tutor_profile_id,
      ]
    );
    const updatedProfile = updatedProfileResult.rows[0];

    if (isApproved) {
      await client.query(
        `UPDATE tutor_subjects
         SET is_verified = TRUE, updated_at = NOW()
         WHERE tutor_profile_id = $1`,
        [application.tutor_profile_id]
      );

      await client.query(
        `UPDATE users SET is_tutor = TRUE, updated_at = NOW() WHERE id = $1`,
        [application.user_id]
      );

      const subjectsResult = await client.query<TutorSubjectRow>(
        `SELECT * FROM tutor_subjects WHERE tutor_profile_id = $1 ORDER BY created_at ASC`,
        [application.tutor_profile_id]
      );
      const subjectNames = subjectsResult.rows.map((s) => s.subject_name);
      const expertiseTopics = Array.from(
        new Set(subjectsResult.rows.flatMap((s) => s.topics ?? []))
      );

      const peerProfileResult = await client.query<{ id: string }>(
        `INSERT INTO peer_learning_profiles (
           id, user_id, subjects, expertise, availability, hourly_note, is_available
         )
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)
         ON CONFLICT (user_id) DO UPDATE
         SET subjects = EXCLUDED.subjects,
             expertise = EXCLUDED.expertise,
             hourly_note = EXCLUDED.hourly_note,
             is_available = TRUE,
             updated_at = NOW()
         RETURNING id`,
        [
          `plp-${randomUUID()}`,
          application.user_id,
          subjectNames,
          expertiseTopics,
          updatedProfile?.preferred_languages ?? [],
          updatedProfile?.bio ?? '',
        ]
      );

      const peerLearningProfileId = peerProfileResult.rows[0]?.id ?? null;
      if (peerLearningProfileId) {
        await client.query(
          `UPDATE tutor_profiles
           SET peer_learning_profile_id = $1, updated_at = NOW()
           WHERE id = $2`,
          [peerLearningProfileId, application.tutor_profile_id]
        );
        updatedProfile.peer_learning_profile_id = peerLearningProfileId;
      }
    }

    return {
      application: mapApplication(updatedAppResult.rows[0]),
      profile: mapTutorProfile(updatedProfile),
    };
  });
}
