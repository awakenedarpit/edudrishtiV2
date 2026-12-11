/**
 * Pure, deterministic, explainable weighted matching engine for Smart Peer Connect.
 * Zero external AI calls, zero database imports, zero side effects.
 */

export type KnowledgeLevel = 'Beginner' | 'Intermediate' | 'Advanced';

export type LearningGoal =
  | 'Conceptual understanding'
  | 'Exam preparation'
  | 'Practice'
  | 'Project assistance'
  | 'Revision'
  | 'Interview preparation';

export type LearningFormat =
  | 'Online'
  | 'In-Person'
  | 'Group'
  | 'One-to-one'
  | 'Hybrid';

export interface AvailabilitySlotInput {
  dayOfWeek: number; // 0 = Sun .. 6 = Sat
  startMinute: number; // 0 .. 1439
  endMinute: number; // 1 .. 1440
  timezone: string; // IANA timezone (e.g. 'Asia/Kolkata')
}

export interface TeachTopicEntry {
  subjectId?: string;
  subjectCode?: string;
  subjectName: string;
  topics: string[];
  relatedTopics?: string[];
  maxTeachLevel?: KnowledgeLevel;
  goals?: string[];
}

export interface CandidateEligibilityProfile {
  userId: string;
  displayName: string;
  memberId: string;
  branch?: string | null;
  semester?: number | null;
  role: string;
  status: string;
  discoverable: boolean;
  learningIntro: string;
  teachTopics: TeachTopicEntry[];
  subjects: string[];
  skills: string[];
  currentKnowledgeLevel: KnowledgeLevel;
  preferredLearningMethods: string[];
  languages: string[];
  preferredFormats: string[];
  reliabilityScore: number | null;
  completedCollaborations: number;
  availabilitySlots: AvailabilitySlotInput[];
  hasConflictingActiveMatch?: boolean;
}

export interface MatchingRequestInput {
  id: string;
  requesterId: string;
  subjectId?: string | null;
  subjectName: string;
  subjectCode?: string | null;
  selectedTopics: string[];
  learningGoal: string;
  knowledgeLevel: KnowledgeLevel;
  preferredMethods: string[];
  preferredLanguage: string;
  learningFormat: string;
  mandatoryFormat: boolean;
  sessionDurationMinutes: number;
  requesterAvailability: AvailabilitySlotInput[];
}

export interface CriterionBreakdown {
  subjectTopic: number | null;
  availability: number | null;
  learningGoal: number | null;
  knowledgeLevel: number | null;
  preferences: number | null;
  language: number | null;
  format: number | null;
  reliability: number | null;
}

export type CompatibilityBand =
  | 'Excellent Match'
  | 'Strong Match'
  | 'Potential Match'
  | 'Low Compatibility';

export interface MatchRecommendationOutput {
  candidateId: string;
  displayName: string;
  branch?: string;
  semester?: number;
  score: number;
  band: CompatibilityBand;
  criterionScores: CriterionBreakdown;
  reasons: string[];
  limitations: string[];
  matchedTopics: string[];
  relatedTopicsMatched: string[];
  overlappingMinutes: number;
  overlapSummary: string;
  algorithmVersion: 'smart-peer-connect-v1';
}

export type EligibilityResult =
  | { eligible: true }
  | { eligible: false; reason: string };

export const ALGORITHM_VERSION = 'smart-peer-connect-v1' as const;

export const MATCHING_WEIGHTS: Readonly<Record<keyof CriterionBreakdown, number>> = {
  subjectTopic: 25,
  availability: 20,
  learningGoal: 15,
  knowledgeLevel: 15,
  preferences: 10,
  language: 5,
  format: 5,
  reliability: 5,
};

const MINUTES_PER_DAY = 1440;
const MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY;
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

// Fixed representative Sun..Sat reference week (2025-01-05 .. 2025-01-11) for deterministic Intl resolution.
const REFERENCE_WEEK_START_UTC = Date.UTC(2025, 0, 5, 0, 0, 0);

const KNOWLEDGE_RANK: Record<KnowledgeLevel, number> = {
  Beginner: 1,
  Intermediate: 2,
  Advanced: 3,
};

const STOPWORDS = new Set([
  'and',
  'or',
  'of',
  'the',
  'in',
  'for',
  'to',
  'with',
  'on',
  'a',
  'an',
  'basics',
  'basic',
  'introduction',
  'intro',
  'fundamentals',
  'fundamental',
  'concepts',
]);

const SUBJECT_ALIASES: Record<string, string> = {
  dsa: 'data structures and algorithms',
  ds: 'data structures',
  dbms: 'database management systems',
  os: 'operating systems',
  cn: 'computer networks',
  oop: 'object oriented programming',
  oops: 'object oriented programming',
  ml: 'machine learning',
  ai: 'artificial intelligence',
  dl: 'deep learning',
  se: 'software engineering',
  coa: 'computer organization and architecture',
  toc: 'theory of computation',
  dm: 'discrete mathematics',
  la: 'linear algebra',
  calc: 'calculus',
  prob: 'probability and statistics',
};

const TOPIC_ALIASES: Record<string, string> = {
  dp: 'dynamic programming',
  bst: 'binary search tree',
  bfs: 'breadth first search',
  dfs: 'depth first search',
  mst: 'minimum spanning tree',
  oop: 'object oriented programming',
  sql: 'structured query language',
  er: 'entity relationship',
  acid: 'acid properties',
  mvcc: 'multiversion concurrency control',
  ipc: 'inter process communication',
  lru: 'least recently used',
  tcp: 'transmission control protocol',
  udp: 'user datagram protocol',
  http: 'hypertext transfer protocol',
  dns: 'domain name system',
  svm: 'support vector machine',
  pca: 'principal component analysis',
  cnn: 'convolutional neural network',
  rnn: 'recurrent neural network',
  nlp: 'natural language processing',
  kmap: 'karnaugh map',
};

/**
 * Curated deterministic clusters of academically related topics.
 * Two topics sharing a cluster are recognized as related even when exact wording differs.
 */
const RELATED_TOPIC_CLUSTERS: readonly (readonly string[])[] = [
  // DSA: Trees & Graphs
  [
    'tree',
    'trees',
    'binary tree',
    'binary search tree',
    'bst',
    'avl tree',
    'red black tree',
    'heap',
    'priority queue',
    'trie',
    'segment tree',
    'graph',
    'graphs',
    'graph traversal',
    'bfs',
    'dfs',
    'breadth first search',
    'depth first search',
    'shortest path',
    'dijkstra',
    'bellman ford',
    'minimum spanning tree',
    'mst',
    'topological sort',
  ],
  // DSA: Linear structures & Hashing
  [
    'array',
    'arrays',
    'linked list',
    'doubly linked list',
    'stack',
    'queue',
    'circular queue',
    'deque',
    'hashing',
    'hash table',
    'hash map',
    'sliding window',
    'two pointers',
  ],
  // DSA: Algorithms & Complexity
  [
    'sorting',
    'searching',
    'binary search',
    'merge sort',
    'quicksort',
    'recursion',
    'backtracking',
    'divide and conquer',
    'greedy',
    'greedy algorithm',
    'dynamic programming',
    'dp',
    'memoization',
    'tabulation',
    'knapsack',
    'time complexity',
    'space complexity',
    'big o',
    'asymptotic analysis',
  ],
  // DBMS: Relational & Schema
  [
    'sql',
    'structured query language',
    'joins',
    'subqueries',
    'normalization',
    '1nf',
    '2nf',
    '3nf',
    'bcnf',
    'functional dependency',
    'er diagram',
    'entity relationship',
    'relational algebra',
    'relational model',
    'indexing',
    'b tree',
    'b+ tree',
    'query optimization',
  ],
  // DBMS: Transactions & NoSQL
  [
    'transaction',
    'transactions',
    'acid',
    'acid properties',
    'concurrency control',
    'locking',
    'two phase locking',
    'serializability',
    'deadlock',
    'mvcc',
    'crash recovery',
    'nosql',
    'mongodb',
    'sharding',
    'replication',
  ],
  // Operating Systems: Processes & Synchronization
  [
    'process',
    'processes',
    'thread',
    'threads',
    'multithreading',
    'cpu scheduling',
    'fcfs',
    'sjf',
    'round robin',
    'synchronization',
    'mutex',
    'semaphore',
    'critical section',
    'deadlock',
    'banker algorithm',
    'inter process communication',
    'ipc',
  ],
  // Operating Systems: Memory & Filesystems
  [
    'memory management',
    'paging',
    'segmentation',
    'virtual memory',
    'page replacement',
    'lru',
    'thrashing',
    'file system',
    'disk scheduling',
  ],
  // Computer Networks
  [
    'osi model',
    'tcp ip',
    'tcp',
    'udp',
    'http',
    'https',
    'dns',
    'dhcp',
    'ip addressing',
    'subnetting',
    'cidr',
    'routing',
    'rip',
    'ospf',
    'bgp',
    'congestion control',
    'flow control',
    'sliding window',
    'arp',
    'nat',
    'sockets',
  ],
  // OOP & Software Design
  [
    'oop',
    'object oriented programming',
    'class',
    'object',
    'inheritance',
    'polymorphism',
    'encapsulation',
    'abstraction',
    'interface',
    'design patterns',
    'solid principles',
    'uml',
  ],
  // Web & Backend Engineering
  [
    'rest api',
    'http',
    'express',
    'node js',
    'react',
    'state management',
    'hooks',
    'typescript',
    'javascript',
    'authentication',
    'jwt',
    'oauth',
    'microservices',
  ],
  // Machine Learning & AI
  [
    'linear regression',
    'logistic regression',
    'gradient descent',
    'decision tree',
    'random forest',
    'svm',
    'support vector machine',
    'clustering',
    'k means',
    'pca',
    'cross validation',
    'overfitting',
    'regularization',
    'bias variance',
  ],
  // Deep Learning
  [
    'neural network',
    'backpropagation',
    'cnn',
    'rnn',
    'lstm',
    'transformer',
    'attention mechanism',
    'nlp',
    'natural language processing',
    'pytorch',
    'tensorflow',
  ],
  // Linear Algebra
  [
    'matrix',
    'matrices',
    'determinant',
    'eigenvalue',
    'eigenvector',
    'vector space',
    'linear transformation',
    'system of linear equations',
    'matrix rank',
    'gaussian elimination',
  ],
  // Calculus
  [
    'limit',
    'limits',
    'derivative',
    'differentiation',
    'integration',
    'integral',
    'differential equation',
    'partial derivative',
    'multivariable calculus',
    'taylor series',
  ],
  // Probability & Statistics
  [
    'probability',
    'bayes theorem',
    'random variable',
    'probability distribution',
    'normal distribution',
    'binomial distribution',
    'hypothesis testing',
    'expectation',
    'variance',
    'standard deviation',
  ],
  // Discrete Math
  [
    'set theory',
    'relations',
    'functions',
    'propositional logic',
    'predicate logic',
    'mathematical induction',
    'combinatorics',
    'permutation',
    'combination',
    'graph theory',
    'recurrence relation',
  ],
  // Digital Logic & Architecture
  [
    'boolean algebra',
    'logic gates',
    'karnaugh map',
    'kmap',
    'combinational circuit',
    'sequential circuit',
    'flip flop',
    'register',
    'counter',
    'pipelining',
    'cache memory',
    'instruction set',
  ],
  // Physics & Electronics
  [
    'kinematics',
    'mechanics',
    'thermodynamics',
    'electromagnetism',
    'optics',
    'quantum mechanics',
    'circuit analysis',
    'ohm law',
    'kirchhoff law',
    'op amp',
    'semiconductor',
    'diode',
    'transistor',
  ],
];

const LEARNING_GOAL_SYNONYMS: Record<string, readonly string[]> = {
  'conceptual understanding': [
    'conceptual understanding',
    'conceptual',
    'concepts',
    'fundamentals',
    'theory',
    'intuition',
    'basics',
    'foundational',
  ],
  'exam preparation': [
    'exam preparation',
    'exam prep',
    'exam',
    'exams',
    'midterm',
    'finals',
    'pyq',
    'pyqs',
    'past papers',
    'test prep',
  ],
  practice: [
    'practice',
    'problem solving',
    'exercises',
    'drills',
    'coding practice',
    'practice problems',
    'worksheets',
  ],
  'project assistance': [
    'project assistance',
    'project help',
    'project',
    'projects',
    'debugging',
    'implementation',
    'capstone',
    'code review',
    'building',
  ],
  revision: [
    'revision',
    'review',
    'recap',
    'quick revision',
    'summary',
    'crash course',
    'refresher',
  ],
  'interview preparation': [
    'interview preparation',
    'interview prep',
    'interviews',
    'mock interview',
    'mock interviews',
    'coding interview',
    'placement prep',
    'system design',
  ],
};

const RELATED_GOAL_PAIRS: ReadonlySet<string> = new Set([
  'exam preparation|revision',
  'revision|exam preparation',
  'practice|interview preparation',
  'interview preparation|practice',
  'conceptual understanding|revision',
  'revision|conceptual understanding',
  'practice|exam preparation',
  'exam preparation|practice',
]);

const METHOD_SYNONYMS: Record<string, string> = {
  'visual learning': 'visual learning',
  visual: 'visual learning',
  diagrams: 'visual learning',
  'practical learning': 'practical learning',
  practical: 'practical learning',
  'hands-on': 'practical learning',
  'hands on': 'practical learning',
  coding: 'practical learning',
  discussion: 'discussion',
  discussions: 'discussion',
  'group discussion': 'discussion',
  'interactive discussion': 'discussion',
  'step-by-step explanations': 'step-by-step explanations',
  'step by step explanations': 'step-by-step explanations',
  'step-by-step': 'step-by-step explanations',
  'step by step': 'step-by-step explanations',
  'practice questions': 'practice questions',
  'practice problems': 'practice questions',
  quizzes: 'practice questions',
  'problem solving': 'practice questions',
};

const LANGUAGE_ALIASES: Record<string, string> = {
  en: 'english',
  eng: 'english',
  english: 'english',
  hi: 'hindi',
  hin: 'hindi',
  hindi: 'hindi',
  es: 'spanish',
  spanish: 'spanish',
  fr: 'french',
  french: 'french',
  de: 'german',
  german: 'german',
  ta: 'tamil',
  tamil: 'tamil',
  te: 'telugu',
  telugu: 'telugu',
  kn: 'kannada',
  kannada: 'kannada',
  mr: 'marathi',
  marathi: 'marathi',
  bn: 'bengali',
  bengali: 'bengali',
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9+]+/g, ' ')
    .trim();
}

function normalizeCode(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '').trim();
}

function stemWord(word: string): string {
  let w = word.toLowerCase();
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) return `${w.slice(0, -3)}y`;
  if (w.endsWith('ches') || w.endsWith('shes') || w.endsWith('xes') || w.endsWith('sses')) {
    return w.slice(0, -2);
  }
  if (w.endsWith('ing') && w.length > 5) {
    w = w.slice(0, -3);
    if (w.length > 3 && w[w.length - 1] === w[w.length - 2]) {
      w = w.slice(0, -1);
    }
    return w;
  }
  if (w.endsWith('tion') && w.length > 6) return w.slice(0, -4);
  if (w.endsWith('ations') && w.length > 7) return w.slice(0, -6);
  if (w.endsWith('ments') && w.length > 6) return w.slice(0, -5);
  if (w.endsWith('ment') && w.length > 5) return w.slice(0, -4);
  if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) {
    return w.slice(0, -1);
  }
  return w;
}

function tokenizeAndStem(text: string): string[] {
  const norm = normalizeText(text);
  if (!norm) return [];
  return norm
    .split(/\s+/)
    .filter((token) => token.length > 0 && !STOPWORDS.has(token))
    .map(stemWord);
}

function canonicalSubjectName(name: string): string {
  const norm = normalizeText(name);
  return SUBJECT_ALIASES[norm] ?? norm;
}

function canonicalTopic(topic: string): string {
  const norm = normalizeText(topic);
  return TOPIC_ALIASES[norm] ?? norm;
}

function canonicalMethod(method: string): string {
  const norm = normalizeText(method);
  if (METHOD_SYNONYMS[norm]) return METHOD_SYNONYMS[norm];
  const rawLower = method.trim().toLowerCase();
  return METHOD_SYNONYMS[rawLower] ?? norm;
}

function canonicalLanguage(lang: string): string {
  const norm = normalizeText(lang);
  return LANGUAGE_ALIASES[norm] ?? norm;
}

function canonicalFormat(format: string): string {
  const norm = normalizeText(format);
  if (norm === 'online' || norm === 'virtual' || norm === 'remote') return 'online';
  if (norm === 'in person' || norm === 'offline' || norm === 'face to face') return 'in-person';
  if (norm === 'one to one' || norm === '1 on 1' || norm === '1 1' || norm === '1 1 mentoring') {
    return 'one-to-one';
  }
  if (norm === 'group' || norm === 'group study') return 'group';
  if (norm === 'hybrid' || norm === 'flexible') return 'hybrid';
  return norm;
}

function uniqueStrings(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items) {
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

// Pre-index topic clusters for fast deterministic lookup
const CLUSTER_INDEX: Map<string, Set<number>> = (() => {
  const map = new Map<string, Set<number>>();
  RELATED_TOPIC_CLUSTERS.forEach((cluster, idx) => {
    for (const rawTerm of cluster) {
      const keys = [normalizeText(rawTerm), tokenizeAndStem(rawTerm).join(' ')];
      for (const key of keys) {
        if (!key) continue;
        let set = map.get(key);
        if (!set) {
          set = new Set<number>();
          map.set(key, set);
        }
        set.add(idx);
      }
    }
  });
  return map;
})();

function getClusterIds(topic: string): Set<number> {
  const ids = new Set<number>();
  const canon = canonicalTopic(topic);
  const stemmed = tokenizeAndStem(canon).join(' ');
  for (const key of [canon, stemmed]) {
    const found = CLUSTER_INDEX.get(key);
    if (found) {
      for (const id of found) ids.add(id);
    }
  }
  return ids;
}

function areTopicsExactMatch(a: string, b: string): boolean {
  const ca = canonicalTopic(a);
  const cb = canonicalTopic(b);
  if (!ca || !cb) return false;
  if (ca === cb) return true;
  const sa = tokenizeAndStem(ca).join(' ');
  const sb = tokenizeAndStem(cb).join(' ');
  return Boolean(sa && sb && sa === sb);
}

function areTopicsRelated(a: string, b: string): boolean {
  if (areTopicsExactMatch(a, b)) return false;

  const clustersA = getClusterIds(a);
  const clustersB = getClusterIds(b);
  for (const id of clustersA) {
    if (clustersB.has(id)) return true;
  }

  const tokensA = new Set(tokenizeAndStem(canonicalTopic(a)));
  const tokensB = new Set(tokenizeAndStem(canonicalTopic(b)));
  if (tokensA.size === 0 || tokensB.size === 0) return false;

  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection += 1;
  }
  if (intersection === 0) return false;

  const minSize = Math.min(tokensA.size, tokensB.size);
  const jaccard = intersection / (tokensA.size + tokensB.size - intersection);
  return jaccard >= 0.45 || (minSize === 1 && intersection === 1 && tokensA.size + tokensB.size <= 4);
}

function doesSubjectEntryMatch(
  request: MatchingRequestInput,
  entry: Pick<TeachTopicEntry, 'subjectId' | 'subjectCode' | 'subjectName'>,
): boolean {
  if (request.subjectId && entry.subjectId && request.subjectId === entry.subjectId) {
    return true;
  }
  if (request.subjectCode && entry.subjectCode) {
    const rc = normalizeCode(request.subjectCode);
    const ec = normalizeCode(entry.subjectCode);
    if (rc && ec && rc === ec) return true;
  }
  const reqSub = canonicalSubjectName(request.subjectName);
  const entrySub = canonicalSubjectName(entry.subjectName);
  if (reqSub && entrySub) {
    if (reqSub === entrySub) return true;
    // Also check if request.subjectCode matches entry.subjectName or vice versa
    if (request.subjectCode && normalizeCode(request.subjectCode) === normalizeCode(entry.subjectName)) {
      return true;
    }
    if (entry.subjectCode && normalizeCode(entry.subjectCode) === normalizeCode(request.subjectName)) {
      return true;
    }
    // Check stem equality on subject names (e.g. "Database Management System" vs "Database Management Systems")
    const reqStem = tokenizeAndStem(reqSub).join(' ');
    const entStem = tokenizeAndStem(entrySub).join(' ');
    if (reqStem && entStem && reqStem === entStem) return true;
  }
  return false;
}

function doesStringMatchRequestSubject(request: MatchingRequestInput, candidateSubject: string): boolean {
  const reqSub = canonicalSubjectName(request.subjectName);
  const candSub = canonicalSubjectName(candidateSubject);
  if (!candSub) return false;
  if (reqSub && candSub === reqSub) return true;
  if (request.subjectCode && normalizeCode(request.subjectCode) === normalizeCode(candidateSubject)) {
    return true;
  }
  if (request.subjectId && candidateSubject.trim() === request.subjectId) return true;
  const reqStem = tokenizeAndStem(reqSub).join(' ');
  const candStem = tokenizeAndStem(candSub).join(' ');
  return Boolean(reqStem && candStem && reqStem === candStem);
}

export interface SubjectTopicEvaluation {
  score: number;
  matchedTopics: string[];
  relatedTopicsMatched: string[];
  matchingTeachEntries: TeachTopicEntry[];
  hasDeclaredExpertise: boolean;
  hasGeneralSubjectMatch: boolean;
  reasons: string[];
  limitations: string[];
}

export function scoreSubjectAndTopic(
  request: MatchingRequestInput,
  candidate: CandidateEligibilityProfile,
): SubjectTopicEvaluation {
  const reasons: string[] = [];
  const limitations: string[] = [];

  const matchingTeachEntries = candidate.teachTopics.filter((entry) =>
    doesSubjectEntryMatch(request, entry),
  );
  const hasTeachSubjectMatch = matchingTeachEntries.length > 0;
  const declaredExpertiseEntries = matchingTeachEntries.filter((e) => e.topics.length > 0);
  const hasDeclaredExpertise = declaredExpertiseEntries.length > 0;

  const hasGeneralSubjectMatch = candidate.subjects.some((subj) =>
    doesStringMatchRequestSubject(request, subj),
  );

  // Gather candidate topic pools
  const primaryDeclaredTopics: string[] = [];
  const primaryRelatedTopics: string[] = [];
  for (const entry of matchingTeachEntries) {
    primaryDeclaredTopics.push(...entry.topics);
    if (entry.relatedTopics) primaryRelatedTopics.push(...entry.relatedTopics);
  }

  const secondaryTopics: string[] = [];
  for (const entry of candidate.teachTopics) {
    if (!matchingTeachEntries.includes(entry)) {
      secondaryTopics.push(...entry.topics);
      if (entry.relatedTopics) secondaryTopics.push(...entry.relatedTopics);
    }
  }
  secondaryTopics.push(...candidate.skills);

  const requestedTopics = uniqueStrings(request.selectedTopics);
  const matchedTopics: string[] = [];
  const relatedTopicsMatched: string[] = [];

  if (requestedTopics.length === 0) {
    if (hasDeclaredExpertise) {
      reasons.push(`Declared expertise in ${matchingTeachEntries[0].subjectName}`);
      return {
        score: 90,
        matchedTopics,
        relatedTopicsMatched,
        matchingTeachEntries,
        hasDeclaredExpertise,
        hasGeneralSubjectMatch,
        reasons,
        limitations,
      };
    }
    if (hasTeachSubjectMatch) {
      reasons.push(`Lists ${matchingTeachEntries[0].subjectName} in teaching subjects`);
      limitations.push('No specific topic expertise declared');
      return {
        score: 65,
        matchedTopics,
        relatedTopicsMatched,
        matchingTeachEntries,
        hasDeclaredExpertise,
        hasGeneralSubjectMatch,
        reasons,
        limitations,
      };
    }
    if (hasGeneralSubjectMatch) {
      reasons.push(`Lists ${request.subjectName} in subjects`);
      limitations.push('No declared teaching topics for requested subject');
      return {
        score: 55,
        matchedTopics,
        relatedTopicsMatched,
        matchingTeachEntries,
        hasDeclaredExpertise,
        hasGeneralSubjectMatch,
        reasons,
        limitations,
      };
    }
    return {
      score: 0,
      matchedTopics,
      relatedTopicsMatched,
      matchingTeachEntries,
      hasDeclaredExpertise,
      hasGeneralSubjectMatch,
      reasons,
      limitations,
    };
  }

  // Evaluate each requested topic against candidate pools
  let creditSum = 0;
  for (const reqTopic of requestedTopics) {
    // 1. Exact match in matching teachTopics.topics
    if (primaryDeclaredTopics.some((t) => areTopicsExactMatch(reqTopic, t))) {
      matchedTopics.push(reqTopic);
      creditSum += 1.0;
      continue;
    }

    // 2. Exact match in matching teachTopics.relatedTopics or secondary pools
    const exactInSecondary =
      primaryRelatedTopics.find((t) => areTopicsExactMatch(reqTopic, t)) ??
      secondaryTopics.find((t) => areTopicsExactMatch(reqTopic, t));
    if (exactInSecondary) {
      if (primaryRelatedTopics.some((t) => areTopicsExactMatch(reqTopic, t))) {
        relatedTopicsMatched.push(reqTopic);
        creditSum += 0.75;
      } else {
        matchedTopics.push(reqTopic);
        creditSum += 0.75;
      }
      continue;
    }

    // 3. Related match in matching teachTopics (explicit relatedTopics or cluster/stem)
    const relatedInPrimary =
      primaryDeclaredTopics.find((t) => areTopicsRelated(reqTopic, t)) ??
      primaryRelatedTopics.find((t) => areTopicsRelated(reqTopic, t));
    if (relatedInPrimary) {
      relatedTopicsMatched.push(`${relatedInPrimary} (related to ${reqTopic})`);
      creditSum += 0.6;
      continue;
    }

    // 4. Related match in secondary pools
    const relatedInSecondary = secondaryTopics.find((t) => areTopicsRelated(reqTopic, t));
    if (relatedInSecondary) {
      relatedTopicsMatched.push(`${relatedInSecondary} (related to ${reqTopic})`);
      creditSum += 0.45;
    }
  }

  const coverageRatio = creditSum / requestedTopics.length;
  const anyTopicSignal = matchedTopics.length > 0 || relatedTopicsMatched.length > 0;
  const anySubjectSignal = hasTeachSubjectMatch || hasGeneralSubjectMatch;

  if (!anyTopicSignal && !anySubjectSignal) {
    return {
      score: 0,
      matchedTopics,
      relatedTopicsMatched,
      matchingTeachEntries,
      hasDeclaredExpertise,
      hasGeneralSubjectMatch,
      reasons,
      limitations,
    };
  }

  let score = 0;
  if (hasDeclaredExpertise) {
    // 40 base for declared subject expertise + up to 60 for topic coverage
    score = Math.round(40 + coverageRatio * 60);
    reasons.push(`Declared expertise in ${declaredExpertiseEntries[0].subjectName}`);
  } else if (hasTeachSubjectMatch) {
    score = Math.round(32 + coverageRatio * 58);
    reasons.push(`Lists ${matchingTeachEntries[0].subjectName} in teaching profile`);
  } else if (hasGeneralSubjectMatch) {
    score = Math.round(28 + coverageRatio * 57);
    reasons.push(`Lists ${request.subjectName} in subjects`);
  } else {
    // Matched via topics/skills without matching subject name
    score = Math.round(coverageRatio * 75);
    if (score > 0) {
      limitations.push(`Subject ${request.subjectName} not explicitly listed in teaching profile`);
    }
  }

  if (matchedTopics.length > 0) {
    reasons.push(
      matchedTopics.length === 1
        ? `Shares requested topic (${matchedTopics[0]})`
        : `Shares ${matchedTopics.length} requested topics`,
    );
  }
  if (relatedTopicsMatched.length > 0) {
    reasons.push(`Covers ${relatedTopicsMatched.length} related topic(s)`);
  }
  if (matchedTopics.length < requestedTopics.length) {
    limitations.push('Partial topic coverage');
  }

  return {
    score: clamp(score, 0, 100),
    matchedTopics,
    relatedTopicsMatched,
    matchingTeachEntries,
    hasDeclaredExpertise,
    hasGeneralSubjectMatch,
    reasons,
    limitations,
  };
}

// ---------- Format & Eligibility ----------

function getFormatCompatibility(
  reqFormatRaw: string,
  candFormatRaw: string,
): 'exact' | 'hybrid' | 'none' {
  const req = canonicalFormat(reqFormatRaw);
  const cand = canonicalFormat(candFormatRaw);
  if (!req || !cand) return 'none';
  if (req === cand) return 'exact';
  if (req === 'hybrid' && (cand === 'online' || cand === 'in-person')) return 'hybrid';
  if (cand === 'hybrid' && (req === 'online' || req === 'in-person')) return 'hybrid';
  return 'none';
}

export function hasMutuallyAcceptableFormat(
  requestedFormat: string,
  candidateFormats: readonly string[],
): boolean {
  if (!requestedFormat.trim()) return true;
  if (candidateFormats.length === 0) return false;
  return candidateFormats.some(
    (fmt) => getFormatCompatibility(requestedFormat, fmt) !== 'none',
  );
}

export function checkCandidateEligibility(
  request: MatchingRequestInput,
  candidate: CandidateEligibilityProfile,
  blockedIds: ReadonlySet<string> | readonly string[] = new Set<string>(),
): EligibilityResult {
  if (candidate.userId === request.requesterId) {
    return { eligible: false, reason: 'Cannot match requester with themselves' };
  }
  if (candidate.status.toUpperCase() !== 'ACTIVE') {
    return { eligible: false, reason: 'Candidate account is not active' };
  }
  if (candidate.role.toUpperCase() !== 'STUDENT') {
    return { eligible: false, reason: 'Candidate is not a student' };
  }
  if (!candidate.discoverable) {
    return { eligible: false, reason: 'Candidate has opted out of peer discovery' };
  }

  const isBlocked = Array.isArray(blockedIds)
    ? blockedIds.includes(candidate.userId)
    : (blockedIds as ReadonlySet<string>).has(candidate.userId);
  if (isBlocked) {
    return { eligible: false, reason: 'Candidate is blocked' };
  }

  if (candidate.hasConflictingActiveMatch === true) {
    return { eligible: false, reason: 'Candidate has a conflicting active match' };
  }

  if (
    request.mandatoryFormat &&
    request.learningFormat.trim() &&
    !hasMutuallyAcceptableFormat(request.learningFormat, candidate.preferredFormats)
  ) {
    return { eligible: false, reason: 'Mandatory learning format mismatch' };
  }

  const subjectEval = scoreSubjectAndTopic(request, candidate);
  if (subjectEval.score === 0) {
    return { eligible: false, reason: 'No relevant subject or topic compatibility' };
  }

  return { eligible: true };
}

// ---------- Availability (Timezone-Aware UTC Week Intervals) ----------

interface MinuteInterval {
  start: number; // inclusive, [0, 10080)
  end: number; // exclusive, (0, 10080]
}

const dtfCache = new Map<string, Intl.DateTimeFormat>();

function getDateTimeFormatter(timezone: string): Intl.DateTimeFormat | null {
  const cached = dtfCache.get(timezone);
  if (cached) return cached;
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    dtfCache.set(timezone, fmt);
    return fmt;
  } catch {
    return null;
  }
}

/**
 * Returns the UTC offset in minutes (e.g. Asia/Kolkata => +330, America/New_York => -300)
 * for a given IANA timezone at the representative local week minute.
 */
function getTimezoneOffsetMinutes(timezone: string, localWeekMinute: number): number {
  const fmt = getDateTimeFormatter(timezone);
  if (!fmt) return 0;

  const guessMs = REFERENCE_WEEK_START_UTC + localWeekMinute * 60_000;
  const parts = fmt.formatToParts(new Date(guessMs));

  let year = 2025;
  let month = 1;
  let day = 5;
  let hour = 0;
  let minute = 0;
  let second = 0;

  for (const part of parts) {
    const val = Number(part.value);
    if (part.type === 'year') year = val;
    else if (part.type === 'month') month = val;
    else if (part.type === 'day') day = val;
    else if (part.type === 'hour') hour = val === 24 ? 0 : val;
    else if (part.type === 'minute') minute = val;
    else if (part.type === 'second') second = val;
  }

  const tzAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  return Math.round((tzAsUtcMs - guessMs) / 60_000);
}

function slotToUtcWeekIntervals(slot: AvailabilitySlotInput): MinuteInterval[] {
  if (
    !Number.isInteger(slot.dayOfWeek) ||
    slot.dayOfWeek < 0 ||
    slot.dayOfWeek > 6 ||
    !Number.isFinite(slot.startMinute) ||
    !Number.isFinite(slot.endMinute)
  ) {
    return [];
  }

  const startMin = Math.max(0, Math.floor(slot.startMinute));
  const endMin = Math.min(MINUTES_PER_DAY, Math.floor(slot.endMinute));
  const duration = endMin - startMin;
  if (duration <= 0) return [];

  const localStart = slot.dayOfWeek * MINUTES_PER_DAY + startMin;
  const localMid = localStart + Math.floor(duration / 2);
  const offsetMinutes = getTimezoneOffsetMinutes(slot.timezone || 'UTC', localMid);

  const utcRawStart = localStart - offsetMinutes;
  const modStart = ((utcRawStart % MINUTES_PER_WEEK) + MINUTES_PER_WEEK) % MINUTES_PER_WEEK;
  const modEnd = modStart + duration;

  if (modEnd <= MINUTES_PER_WEEK) {
    return [{ start: modStart, end: modEnd }];
  }
  return [
    { start: modStart, end: MINUTES_PER_WEEK },
    { start: 0, end: modEnd - MINUTES_PER_WEEK },
  ];
}

function mergeIntervals(intervals: readonly MinuteInterval[]): MinuteInterval[] {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: MinuteInterval[] = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i += 1) {
    const curr = sorted[i];
    const last = merged[merged.length - 1];
    if (curr.start <= last.end) {
      last.end = Math.max(last.end, curr.end);
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

function intersectIntervals(
  a: readonly MinuteInterval[],
  b: readonly MinuteInterval[],
): MinuteInterval[] {
  const result: MinuteInterval[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const start = Math.max(a[i].start, b[j].start);
    const end = Math.min(a[i].end, b[j].end);
    if (start < end) {
      result.push({ start, end });
    }
    if (a[i].end < b[j].end) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return mergeIntervals(result);
}

function computeLongestContinuousOverlap(intervals: readonly MinuteInterval[]): number {
  if (intervals.length === 0) return 0;
  let longest = 0;
  for (const iv of intervals) {
    longest = Math.max(longest, iv.end - iv.start);
  }
  // Account for wrap-around continuity across Saturday 24:00 UTC -> Sunday 00:00 UTC
  if (
    intervals.length > 1 &&
    intervals[0].start === 0 &&
    intervals[intervals.length - 1].end === MINUTES_PER_WEEK
  ) {
    const wrappedDuration =
      intervals[0].end + (MINUTES_PER_WEEK - intervals[intervals.length - 1].start);
    longest = Math.max(longest, wrappedDuration);
  }
  return longest;
}

function collectOverlapWeekdays(
  overlaps: readonly MinuteInterval[],
  referenceTimezone: string,
): string[] {
  const dayIndices = new Set<number>();
  for (const iv of overlaps) {
    const midUtc = Math.floor((iv.start + iv.end) / 2);
    const offset = getTimezoneOffsetMinutes(referenceTimezone, midUtc);
    const localStart =
      (((iv.start + offset) % MINUTES_PER_WEEK) + MINUTES_PER_WEEK) % MINUTES_PER_WEEK;
    const dayIdx = Math.floor(localStart / MINUTES_PER_DAY) % 7;
    dayIndices.add(dayIdx);
  }
  return Array.from(dayIndices)
    .sort((a, b) => a - b)
    .map((idx) => DAY_NAMES[idx]);
}

export interface AvailabilityEvaluation {
  score: number | null;
  overlappingMinutes: number;
  longestContinuousMinutes: number;
  overlapSummary: string;
  reasons: string[];
  limitations: string[];
}

export function scoreAvailabilityOverlap(
  request: MatchingRequestInput,
  candidate: CandidateEligibilityProfile,
): AvailabilityEvaluation {
  const reasons: string[] = [];
  const limitations: string[] = [];

  if (candidate.availabilitySlots.length === 0) {
    limitations.push('Incomplete peer profile (missing availability slots)');
  }

  if (request.requesterAvailability.length === 0) {
    return {
      score: null,
      overlappingMinutes: 0,
      longestContinuousMinutes: 0,
      overlapSummary: 'Requester availability not specified',
      reasons,
      limitations,
    };
  }

  if (candidate.availabilitySlots.length === 0) {
    limitations.push('No overlapping availability windows');
    return {
      score: 0,
      overlappingMinutes: 0,
      longestContinuousMinutes: 0,
      overlapSummary: 'No overlapping time windows',
      reasons,
      limitations,
    };
  }

  const reqIntervals = mergeIntervals(
    request.requesterAvailability.flatMap(slotToUtcWeekIntervals),
  );
  const candIntervals = mergeIntervals(
    candidate.availabilitySlots.flatMap(slotToUtcWeekIntervals),
  );

  if (reqIntervals.length === 0) {
    return {
      score: null,
      overlappingMinutes: 0,
      longestContinuousMinutes: 0,
      overlapSummary: 'Requester availability not specified',
      reasons,
      limitations,
    };
  }

  const overlaps = intersectIntervals(reqIntervals, candIntervals);
  const overlappingMinutes = overlaps.reduce((sum, iv) => sum + (iv.end - iv.start), 0);

  if (overlappingMinutes === 0) {
    limitations.push('No overlapping availability windows');
    return {
      score: 0,
      overlappingMinutes: 0,
      longestContinuousMinutes: 0,
      overlapSummary: 'No overlapping time windows',
      reasons,
      limitations,
    };
  }

  const longestContinuousMinutes = computeLongestContinuousOverlap(overlaps);
  const requiredMinutes = Math.max(15, request.sessionDurationMinutes || 60);
  const requesterTz = request.requesterAvailability[0]?.timezone || 'UTC';
  const overlapDays = collectOverlapWeekdays(overlaps, requesterTz);
  const overlapSummary = `${overlappingMinutes} mins overlap (${overlapDays.join(', ')})`;

  let score: number;
  if (longestContinuousMinutes >= requiredMinutes) {
    // Meets full continuous session duration; reward extra buffer up to 2x duration
    const extraRatio = clamp(
      (overlappingMinutes - requiredMinutes) / requiredMinutes,
      0,
      1,
    );
    score = Math.round(88 + extraRatio * 12);
    reasons.push(`${overlappingMinutes} minutes of overlapping availability`);
  } else {
    // Only fragmented or shorter-than-requested windows
    const continuousRatio = clamp(longestContinuousMinutes / requiredMinutes, 0, 1);
    const totalRatio = clamp(overlappingMinutes / requiredMinutes, 0, 1);
    score = clamp(Math.round(continuousRatio * 60 + totalRatio * 15), 10, 79);
    limitations.push('Limited availability overlap');
  }

  return {
    score,
    overlappingMinutes,
    longestContinuousMinutes,
    overlapSummary,
    reasons,
    limitations,
  };
}

// ---------- Learning Goal ----------

function goalMatchesText(goalKey: string, candidateText: string): boolean {
  const norm = normalizeText(candidateText);
  if (!norm) return false;
  const synonyms = LEARNING_GOAL_SYNONYMS[goalKey] ?? [goalKey];
  return synonyms.some((syn) => {
    const s = normalizeText(syn);
    return norm === s || norm.includes(s);
  });
}

function findMatchingGoalKey(rawGoal: string): string {
  const norm = normalizeText(rawGoal);
  for (const [key, synonyms] of Object.entries(LEARNING_GOAL_SYNONYMS)) {
    if (norm === key || synonyms.some((s) => normalizeText(s) === norm)) {
      return key;
    }
  }
  return norm;
}

export function scoreLearningGoal(
  request: MatchingRequestInput,
  candidate: CandidateEligibilityProfile,
  matchingTeachEntries: readonly TeachTopicEntry[],
): { score: number | null; reasons: string[]; limitations: string[] } {
  const reasons: string[] = [];
  const limitations: string[] = [];

  if (!request.learningGoal.trim()) {
    return { score: null, reasons, limitations };
  }

  const reqGoalKey = findMatchingGoalKey(request.learningGoal);
  const primaryGoals = matchingTeachEntries.flatMap((e) => e.goals ?? []);
  const allTeachGoals = candidate.teachTopics.flatMap((e) => e.goals ?? []);
  const skillAndIntroPool = [...candidate.skills, candidate.learningIntro].filter((s) =>
    s.trim(),
  );

  // Check matching teachTopics goals first
  if (primaryGoals.some((g) => goalMatchesText(reqGoalKey, g))) {
    reasons.push(`Supports ${request.learningGoal}`);
    return { score: 100, reasons, limitations };
  }

  // Check other teachTopics goals or skills/intro
  if (
    allTeachGoals.some((g) => goalMatchesText(reqGoalKey, g)) ||
    skillAndIntroPool.some((s) => goalMatchesText(reqGoalKey, s))
  ) {
    reasons.push(`Supports ${request.learningGoal}`);
    return { score: 85, reasons, limitations };
  }

  // Check related goal alignment (e.g. Exam preparation <-> Revision)
  const declaredGoals = primaryGoals.length > 0 ? primaryGoals : allTeachGoals;
  const hasRelatedGoal = declaredGoals.some((g) => {
    const candKey = findMatchingGoalKey(g);
    return RELATED_GOAL_PAIRS.has(`${reqGoalKey}|${candKey}`);
  });
  if (hasRelatedGoal) {
    reasons.push(`Aligned with related goal (${declaredGoals[0]})`);
    return { score: 65, reasons, limitations };
  }

  // If candidate omitted explicit teaching goals and has no goal cues, treat criterion as missing
  if (allTeachGoals.length === 0) {
    limitations.push('Incomplete peer profile (missing supported learning goals)');
    return { score: null, reasons, limitations };
  }

  limitations.push(`Primary teaching goals differ from ${request.learningGoal}`);
  return { score: 25, reasons, limitations };
}

// ---------- Knowledge-Level Suitability ----------

function hasBeginnerTeachingAlignment(
  candidate: CandidateEligibilityProfile,
  matchingTeachEntries: readonly TeachTopicEntry[],
): boolean {
  const methodsMatch = candidate.preferredLearningMethods.some((m) => {
    const canon = canonicalMethod(m);
    return canon === 'step-by-step explanations' || canon === 'visual learning';
  });
  if (methodsMatch) return true;

  if (matchingTeachEntries.some((e) => e.maxTeachLevel === 'Beginner')) {
    return true;
  }

  const foundationalGoal = matchingTeachEntries
    .flatMap((e) => e.goals ?? [])
    .some((g) => goalMatchesText('conceptual understanding', g));
  if (foundationalGoal) return true;

  const text = normalizeText(`${candidate.learningIntro} ${candidate.skills.join(' ')}`);
  return [
    'beginner',
    'foundational',
    'fundamentals',
    'step by step',
    'from scratch',
    'basics',
  ].some((cue) => text.includes(cue));
}

export function scoreKnowledgeLevel(
  request: MatchingRequestInput,
  candidate: CandidateEligibilityProfile,
  matchingTeachEntries: readonly TeachTopicEntry[],
): { score: number; reasons: string[]; limitations: string[] } {
  const reasons: string[] = [];
  const limitations: string[] = [];

  const reqRank = KNOWLEDGE_RANK[request.knowledgeLevel];
  const declaredTeachRanks = matchingTeachEntries
    .map((e) => e.maxTeachLevel)
    .filter((lvl): lvl is KnowledgeLevel => Boolean(lvl))
    .map((lvl) => KNOWLEDGE_RANK[lvl]);

  const candRank =
    declaredTeachRanks.length > 0
      ? Math.max(...declaredTeachRanks)
      : KNOWLEDGE_RANK[candidate.currentKnowledgeLevel];

  if (candRank < reqRank) {
    const gap = reqRank - candRank;
    if (gap >= 2) {
      limitations.push(
        `Knowledge-level mismatch (${candidate.currentKnowledgeLevel} peer for ${request.knowledgeLevel} request)`,
      );
      return { score: 10, reasons, limitations };
    }
    limitations.push(`Candidate teaching level is below ${request.knowledgeLevel}`);
    return { score: 30, reasons, limitations };
  }

  if (candRank === reqRank) {
    if (request.knowledgeLevel === 'Beginner') {
      const beginnerAligned = hasBeginnerTeachingAlignment(candidate, matchingTeachEntries);
      reasons.push('Matched knowledge level (Beginner)');
      return { score: beginnerAligned ? 95 : 85, reasons, limitations };
    }
    reasons.push(`Matched knowledge level (${request.knowledgeLevel})`);
    return { score: request.knowledgeLevel === 'Advanced' ? 100 : 95, reasons, limitations };
  }

  // Candidate level is strictly higher than requester level
  if (request.knowledgeLevel === 'Beginner') {
    const beginnerAligned = hasBeginnerTeachingAlignment(candidate, matchingTeachEntries);
    if (beginnerAligned) {
      reasons.push('Beginner-friendly support with step-by-step/foundational guidance');
      return { score: candRank === 2 ? 95 : 90, reasons, limitations };
    }
    limitations.push(
      'Higher-level peer without explicit beginner or step-by-step teaching alignment',
    );
    return { score: candRank === 3 ? 70 : 75, reasons, limitations };
  }

  // Intermediate requester with Advanced peer
  const hasStepByStep = hasBeginnerTeachingAlignment(candidate, matchingTeachEntries);
  reasons.push('Strong subject mastery above requested Intermediate level');
  return { score: hasStepByStep ? 92 : 85, reasons, limitations };
}

// ---------- Preferences, Language, Format, Reliability ----------

export function scoreLearningPreferences(
  request: MatchingRequestInput,
  candidate: CandidateEligibilityProfile,
): { score: number | null; reasons: string[]; limitations: string[] } {
  const reasons: string[] = [];
  const limitations: string[] = [];

  if (candidate.preferredLearningMethods.length === 0) {
    limitations.push('Incomplete peer profile (missing preferred learning methods)');
    return { score: null, reasons, limitations };
  }
  if (request.preferredMethods.length === 0) {
    return { score: null, reasons, limitations };
  }

  const reqCanon = uniqueStrings(request.preferredMethods.map(canonicalMethod));
  const candSet = new Set(candidate.preferredLearningMethods.map(canonicalMethod));

  const matched = reqCanon.filter((m) => candSet.has(m));
  if (matched.length === 0) {
    limitations.push('Different preferred learning methods');
    return { score: 20, reasons, limitations };
  }

  const reqRatio = matched.length / reqCanon.length;
  const candRatio = matched.length / candSet.size;
  const score =
    matched.length === reqCanon.length
      ? 100
      : clamp(Math.round(reqRatio * 85 + candRatio * 15), 25, 95);

  reasons.push(
    matched.length === 1
      ? `Compatible learning method (${matched[0]})`
      : `Compatible learning methods (${matched.length} shared)`,
  );
  return { score, reasons, limitations };
}

export function scoreLanguage(
  request: MatchingRequestInput,
  candidate: CandidateEligibilityProfile,
): { score: number | null; reasons: string[]; limitations: string[] } {
  const reasons: string[] = [];
  const limitations: string[] = [];

  if (candidate.languages.length === 0) {
    limitations.push('Incomplete peer profile (missing languages)');
    return { score: null, reasons, limitations };
  }
  if (!request.preferredLanguage.trim()) {
    return { score: null, reasons, limitations };
  }

  const reqLang = canonicalLanguage(request.preferredLanguage);
  const candLangs = new Set(candidate.languages.map(canonicalLanguage));

  if (candLangs.has(reqLang)) {
    reasons.push(`Shares preferred language (${request.preferredLanguage})`);
    return { score: 100, reasons, limitations };
  }

  limitations.push(`Preferred language (${request.preferredLanguage}) not listed`);
  return { score: 0, reasons, limitations };
}

export function scoreFormat(
  request: MatchingRequestInput,
  candidate: CandidateEligibilityProfile,
): { score: number | null; reasons: string[]; limitations: string[] } {
  const reasons: string[] = [];
  const limitations: string[] = [];

  if (candidate.preferredFormats.length === 0) {
    limitations.push('Incomplete peer profile (missing preferred formats)');
    return { score: null, reasons, limitations };
  }
  if (!request.learningFormat.trim()) {
    return { score: null, reasons, limitations };
  }

  let best: 'exact' | 'hybrid' | 'none' = 'none';
  for (const fmt of candidate.preferredFormats) {
    const compat = getFormatCompatibility(request.learningFormat, fmt);
    if (compat === 'exact') {
      best = 'exact';
      break;
    }
    if (compat === 'hybrid') {
      best = 'hybrid';
    }
  }

  if (best === 'exact') {
    reasons.push(`Supports ${request.learningFormat} format`);
    return { score: 100, reasons, limitations };
  }
  if (best === 'hybrid') {
    reasons.push(`Compatible Hybrid/${request.learningFormat} format`);
    return { score: 85, reasons, limitations };
  }

  limitations.push(`Format differs from ${request.learningFormat}`);
  return { score: 0, reasons, limitations };
}

export function scoreReliability(
  candidate: CandidateEligibilityProfile,
): { score: number; reasons: string[]; limitations: string[] } {
  const reasons: string[] = [];
  const limitations: string[] = [];

  // Null-history safety: new peers without recorded scores receive neutral 75, never 0.
  if (candidate.reliabilityScore == null) {
    return { score: 75, reasons, limitations };
  }

  const score = Math.round(clamp(candidate.reliabilityScore, 0, 100));
  if (candidate.completedCollaborations >= 3 && score >= 85) {
    reasons.push(`Consistent collaboration reliability (${score}%)`);
  } else if (candidate.completedCollaborations >= 2 && score < 50) {
    limitations.push('Low past collaboration reliability');
  }

  return { score, reasons, limitations };
}

// ---------- Aggregation & Ranking ----------

export function computeNormalizedScore(criterionScores: CriterionBreakdown): number {
  let weightedSum = 0;
  let activeWeight = 0;

  (Object.keys(MATCHING_WEIGHTS) as Array<keyof CriterionBreakdown>).forEach((key) => {
    const score = criterionScores[key];
    if (score !== null && Number.isFinite(score)) {
      const weight = MATCHING_WEIGHTS[key];
      weightedSum += clamp(score, 0, 100) * weight;
      activeWeight += weight;
    }
  });

  if (activeWeight <= 0) return 0;
  return clamp(Math.round(weightedSum / activeWeight), 0, 100);
}

export function getCompatibilityBand(score: number): CompatibilityBand {
  if (score >= 85) return 'Excellent Match';
  if (score >= 70) return 'Strong Match';
  if (score >= 50) return 'Potential Match';
  return 'Low Compatibility';
}

export function scoreCandidateMatch(
  request: MatchingRequestInput,
  candidate: CandidateEligibilityProfile,
): MatchRecommendationOutput {
  const subjectEval = scoreSubjectAndTopic(request, candidate);
  const availabilityEval = scoreAvailabilityOverlap(request, candidate);
  const goalEval = scoreLearningGoal(request, candidate, subjectEval.matchingTeachEntries);
  const levelEval = scoreKnowledgeLevel(request, candidate, subjectEval.matchingTeachEntries);
  const prefsEval = scoreLearningPreferences(request, candidate);
  const langEval = scoreLanguage(request, candidate);
  const formatEval = scoreFormat(request, candidate);
  const reliabilityEval = scoreReliability(candidate);

  const criterionScores: CriterionBreakdown = {
    subjectTopic: subjectEval.score,
    availability: availabilityEval.score,
    learningGoal: goalEval.score,
    knowledgeLevel: levelEval.score,
    preferences: prefsEval.score,
    language: langEval.score,
    format: formatEval.score,
    reliability: reliabilityEval.score,
  };

  const score = computeNormalizedScore(criterionScores);
  const band = getCompatibilityBand(score);

  const reasons = uniqueStrings([
    ...subjectEval.reasons,
    ...availabilityEval.reasons,
    ...goalEval.reasons,
    ...levelEval.reasons,
    ...prefsEval.reasons,
    ...langEval.reasons,
    ...formatEval.reasons,
    ...reliabilityEval.reasons,
  ]);

  const limitations = uniqueStrings([
    ...subjectEval.limitations,
    ...availabilityEval.limitations,
    ...goalEval.limitations,
    ...levelEval.limitations,
    ...prefsEval.limitations,
    ...langEval.limitations,
    ...formatEval.limitations,
    ...reliabilityEval.limitations,
  ]);

  return {
    candidateId: candidate.userId,
    displayName: candidate.displayName,
    ...(candidate.branch ? { branch: candidate.branch } : {}),
    ...(candidate.semester != null ? { semester: candidate.semester } : {}),
    score,
    band,
    criterionScores,
    reasons,
    limitations,
    matchedTopics: subjectEval.matchedTopics,
    relatedTopicsMatched: subjectEval.relatedTopicsMatched,
    overlappingMinutes: availabilityEval.overlappingMinutes,
    overlapSummary: availabilityEval.overlapSummary,
    algorithmVersion: ALGORITHM_VERSION,
  };
}

export function rankPeerCandidates(
  request: MatchingRequestInput,
  candidates: readonly CandidateEligibilityProfile[],
  blockedIds: ReadonlySet<string> | readonly string[] = new Set<string>(),
): {
  recommendations: MatchRecommendationOutput[];
  excluded: Array<{ candidateId: string; reason: string }>;
} {
  const recommendations: MatchRecommendationOutput[] = [];
  const excluded: Array<{ candidateId: string; reason: string }> = [];
  const completedByUserId = new Map<string, number>();

  for (const candidate of candidates) {
    completedByUserId.set(candidate.userId, candidate.completedCollaborations);
    const eligibility = checkCandidateEligibility(request, candidate, blockedIds);
    if (!eligibility.eligible) {
      excluded.push({ candidateId: candidate.userId, reason: eligibility.reason });
      continue;
    }
    recommendations.push(scoreCandidateMatch(request, candidate));
  }

  recommendations.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const subjA = a.criterionScores.subjectTopic ?? 0;
    const subjB = b.criterionScores.subjectTopic ?? 0;
    if (subjB !== subjA) return subjB - subjA;
    if (b.overlappingMinutes !== a.overlappingMinutes) {
      return b.overlappingMinutes - a.overlappingMinutes;
    }
    const compA = completedByUserId.get(a.candidateId) ?? 0;
    const compB = completedByUserId.get(b.candidateId) ?? 0;
    if (compB !== compA) return compB - compA;
    return a.candidateId.localeCompare(b.candidateId);
  });

  return { recommendations, excluded };
}
