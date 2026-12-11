-- =============================================================================
-- EduDrishti Phase 6 Migration: Unified Learning Opportunities & Structured Topics
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Structured subject topics linked to existing subjects
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS subject_topics (
  id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  cluster_key TEXT,
  aliases TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (subject_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_subject_topics_subject
  ON subject_topics (subject_id, name);

-- Idempotent seed of common structured topics matched safely against existing subjects
WITH seed_topics (subject_id, subject_code, slug, name, cluster_key, aliases) AS (
  VALUES
    -- CS301: Data Structures & Algorithms
    ('sub-cs301', 'CS301', 'trees-graphs', 'Trees & Graphs', 'dsa-trees-graphs', ARRAY['Trees', 'Graphs', 'Binary Trees', 'BST', 'BFS', 'DFS', 'Shortest Path', 'Dijkstra']::TEXT[]),
    ('sub-cs301', 'CS301', 'graph-theory', 'Graph Theory', 'dsa-trees-graphs', ARRAY['Graphs', 'Graph Traversal', 'BFS', 'DFS', 'MST', 'Topological Sort']::TEXT[]),
    ('sub-cs301', 'CS301', 'dynamic-programming', 'Dynamic Programming', 'dsa-algorithms', ARRAY['DP', 'Memoization', 'Tabulation', 'Knapsack']::TEXT[]),
    ('sub-cs301', 'CS301', 'arrays-hashing', 'Arrays & Hashing', 'dsa-linear-hashing', ARRAY['Arrays', 'Linked Lists', 'Hash Table', 'Hash Map', 'Sliding Window', 'Two Pointers']::TEXT[]),
    ('sub-cs301', 'CS301', 'sorting-searching', 'Sorting & Searching', 'dsa-algorithms', ARRAY['Binary Search', 'Merge Sort', 'Quicksort', 'Asymptotic Analysis']::TEXT[]),

    -- CS401: Operating Systems
    ('sub-cs401', 'CS401', 'process-scheduling', 'Process Scheduling', 'os-processes', ARRAY['CPU Scheduling', 'Processes', 'Threads', 'FCFS', 'SJF', 'Round Robin']::TEXT[]),
    ('sub-cs401', 'CS401', 'synchronization-deadlocks', 'Synchronization & Deadlocks', 'os-processes', ARRAY['Mutex', 'Semaphore', 'Deadlock', 'Critical Section', 'Banker Algorithm']::TEXT[]),
    ('sub-cs401', 'CS401', 'memory-management', 'Memory Management & Paging', 'os-memory', ARRAY['Paging', 'Segmentation', 'Virtual Memory', 'Page Replacement', 'LRU']::TEXT[]),

    -- CS402: DBMS
    ('sub-cs402', 'CS402', 'sql-normalization', 'SQL & Normalization', 'dbms-relational', ARRAY['SQL', 'Joins', 'Normalization', '3NF', 'BCNF', 'ER Diagram']::TEXT[]),
    ('sub-cs402', 'CS402', 'transactions-concurrency', 'Transactions & Concurrency Control', 'dbms-transactions', ARRAY['Transactions', 'ACID', 'Locking', 'Two Phase Locking', 'Serializability']::TEXT[]),
    ('sub-cs402', 'CS402', 'indexing-query-optimization', 'Indexing & Query Optimization', 'dbms-relational', ARRAY['Indexing', 'B+ Tree', 'Query Optimization']::TEXT[]),

    -- CS502: Computer Networks
    ('sub-cs502', 'CS502', 'tcp-ip', 'TCP/IP & Transport Layer', 'cn-networking', ARRAY['TCP', 'UDP', 'OSI Model', 'Congestion Control', 'Flow Control', 'Sockets']::TEXT[]),
    ('sub-cs502', 'CS502', 'ip-subnetting-routing', 'IP Addressing, Subnetting & Routing', 'cn-networking', ARRAY['IP Addressing', 'Subnetting', 'CIDR', 'Routing', 'OSPF', 'BGP']::TEXT[]),
    ('sub-cs502', 'CS502', 'application-layer-protocols', 'DNS, HTTP & Application Protocols', 'cn-networking', ARRAY['HTTP', 'HTTPS', 'DNS', 'DHCP', 'NAT']::TEXT[]),

    -- CS601: Cloud Computing
    ('sub-cs601', 'CS601', 'virtualization-containers', 'Virtualization & Containers', 'cloud-infra', ARRAY['Docker', 'Kubernetes', 'Virtual Machines', 'Containers']::TEXT[]),
    ('sub-cs601', 'CS601', 'distributed-cloud-services', 'Distributed Cloud Architecture', 'cloud-infra', ARRAY['Serverless', 'Load Balancing', 'AWS', 'Cloud Storage']::TEXT[]),

    -- CS602: System Design
    ('sub-cs602', 'CS602', 'scalability-caching', 'Scalability, Load Balancing & Caching', 'system-design', ARRAY['Load Balancing', 'Caching', 'CDN', 'Microservices']::TEXT[]),
    ('sub-cs602', 'CS602', 'database-sharding-replication', 'Sharding, Replication & Messaging', 'system-design', ARRAY['Sharding', 'Replication', 'Consistent Hashing', 'Message Queues']::TEXT[]),

    -- AI301: Linear Algebra
    ('sub-ai301', 'AI301', 'linear-algebra', 'Linear Algebra Fundamentals', 'math-linear-algebra', ARRAY['Matrices', 'Vector Spaces', 'Linear Transformations', 'Gaussian Elimination']::TEXT[]),
    ('sub-ai301', 'AI301', 'eigenvalues-eigenvectors', 'Eigenvalues, Eigenvectors & Matrix Rank', 'math-linear-algebra', ARRAY['Eigenvalue', 'Eigenvector', 'Determinant', 'Matrix Rank', 'SVD']::TEXT[]),

    -- AI501: Deep Learning & Neural Nets
    ('sub-ai501', 'AI501', 'neural-networks-backprop', 'Neural Networks & Backpropagation', 'dl-neural-nets', ARRAY['Neural Network', 'Backpropagation', 'PyTorch', 'TensorFlow']::TEXT[]),
    ('sub-ai501', 'AI501', 'cnn-transformers', 'CNNs, RNNs & Transformers', 'dl-neural-nets', ARRAY['CNN', 'RNN', 'LSTM', 'Transformer', 'Attention Mechanism']::TEXT[]),

    -- AI601: Machine Learning
    ('sub-ai601', 'AI601', 'machine-learning', 'Supervised Machine Learning', 'ml-core', ARRAY['Machine Learning', 'Linear Regression', 'Logistic Regression', 'Decision Trees', 'Random Forest', 'SVM']::TEXT[]),
    ('sub-ai601', 'AI601', 'unsupervised-evaluation', 'Clustering, Dimensionality & Model Evaluation', 'ml-core', ARRAY['Clustering', 'K-Means', 'PCA', 'Cross Validation', 'Overfitting', 'Regularization']::TEXT[]),

    -- DS401: Statistical Inference
    ('sub-ds401', 'DS401', 'probability', 'Probability & Random Variables', 'stats-probability', ARRAY['Probability', 'Bayes Theorem', 'Distributions', 'Expected Value']::TEXT[]),
    ('sub-ds401', 'DS401', 'hypothesis-testing', 'Estimation & Hypothesis Testing', 'stats-probability', ARRAY['Statistical Inference', 'Confidence Intervals', 'Hypothesis Testing', 'p-value']::TEXT[]),

    -- DS501: Big Data Analytics
    ('sub-ds501', 'DS501', 'distributed-data-processing', 'MapReduce, Spark & Stream Processing', 'big-data', ARRAY['Hadoop', 'Spark', 'MapReduce', 'Data Pipelines']::TEXT[]),

    -- IT401: Web Engineering
    ('sub-it401', 'IT401', 'frontend-react', 'Modern Frontend & React', 'web-eng', ARRAY['React', 'TypeScript', 'JavaScript', 'State Management', 'Hooks']::TEXT[]),
    ('sub-it401', 'IT401', 'rest-apis-auth', 'REST APIs, Node.js & Auth', 'web-eng', ARRAY['REST API', 'Express', 'Node.js', 'Authentication', 'JWT', 'OAuth']::TEXT[]),

    -- IT501: Information Security
    ('sub-it501', 'IT501', 'cryptography-network-security', 'Cryptography & Network Security', 'infosec', ARRAY['Encryption', 'RSA', 'Hashing', 'TLS', 'Authentication']::TEXT[]),

    -- EC401: Digital Electronics
    ('sub-ec401', 'EC401', 'boolean-logic-gates', 'Boolean Algebra, K-Maps & Sequential Circuits', 'digital-electronics', ARRAY['Logic Gates', 'K-Map', 'Flip Flops', 'Counters']::TEXT[]),

    -- EC501: Signals & Systems
    ('sub-ec501', 'EC501', 'fourier-laplace-transforms', 'Fourier, Laplace & Z-Transforms', 'signals-systems', ARRAY['Fourier Transform', 'Laplace Transform', 'Convolution', 'LTI Systems']::TEXT[]),

    -- BT102: Mathematics-I
    ('sub-bt102-06f953', 'BT102', 'calculus-differential-equations', 'Calculus & Differential Equations', 'math-calculus', ARRAY['Limits', 'Derivatives', 'Integration', 'Differential Equations', 'Partial Derivatives']::TEXT[]),

    -- BT201: Engineering Physics
    ('sub-bt201-a772e4', 'BT201', 'quantum-mechanics', 'Quantum Mechanics & Schrodinger Equation', 'physics-quantum', ARRAY['Quantum Mechanics', 'Schrodinger Wave Equation', 'Particle in a 3D Box', 'Particle in a 1D Box']::TEXT[]),
    ('sub-bt201-a772e4', 'BT201', 'optics-lasers', 'Wave Optics, Interference & Lasers', 'physics-optics', ARRAY['Interference', 'Diffraction', 'Lasers', 'Fiber Optics']::TEXT[]),

    -- BT205: Basic Computer Engineering
    ('sub-bt205-59e61d', 'BT205', 'oop-programming-basics', 'Programming & OOP Fundamentals', 'oop-design', ARRAY['OOP', 'Object Oriented Programming', 'Inheritance', 'Polymorphism', 'C++']::TEXT[])
)
INSERT INTO subject_topics (id, subject_id, slug, name, cluster_key, aliases)
SELECT
  'topic-' || s.id || '-' || st.slug,
  s.id,
  st.slug,
  st.name,
  st.cluster_key,
  st.aliases
FROM seed_topics st
JOIN subjects s
  ON s.id = st.subject_id
  OR (
    NOT EXISTS (SELECT 1 FROM subjects s_exact WHERE s_exact.id = st.subject_id)
    AND UPPER(s.code) = UPPER(st.subject_code)
  )
WHERE EXISTS (SELECT 1 FROM subjects s_chk WHERE s_chk.id = s.id)
ON CONFLICT (subject_id, slug) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. Extend peer_learning_profiles with explicit capacity & structured learn topics
-- -----------------------------------------------------------------------------
ALTER TABLE peer_learning_profiles
  ADD COLUMN IF NOT EXISTS max_active_collaborations INTEGER
  CHECK (max_active_collaborations IS NULL OR (max_active_collaborations BETWEEN 1 AND 50));

ALTER TABLE peer_learning_profiles
  ADD COLUMN IF NOT EXISTS learn_topics_structured JSONB NOT NULL DEFAULT '[]'::JSONB;

-- -----------------------------------------------------------------------------
-- 3. Unified learning_opportunities table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS learning_opportunities (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  opportunity_type TEXT NOT NULL CHECK (opportunity_type IN ('LOOKING_TO_LEARN', 'AVAILABLE_TO_TEACH', 'MUTUAL_LEARNING')),
  subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  subject_name TEXT NOT NULL,
  subject_code TEXT,
  topic_ids TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  selected_topics TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  reverse_subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  reverse_subject_name TEXT,
  reverse_subject_code TEXT,
  reverse_topic_ids TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  reverse_topics TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  learning_goal TEXT NOT NULL DEFAULT 'Conceptual understanding',
  current_knowledge_level TEXT NOT NULL DEFAULT 'Intermediate' CHECK (current_knowledge_level IN ('Beginner', 'Intermediate', 'Advanced')),
  expertise_level TEXT CHECK (expertise_level IS NULL OR expertise_level IN ('Beginner', 'Intermediate', 'Advanced')),
  teaching_capabilities TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  preferred_learning_methods TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  languages TEXT[] NOT NULL DEFAULT ARRAY['English']::TEXT[],
  learning_format TEXT NOT NULL DEFAULT 'Online',
  mandatory_format BOOLEAN NOT NULL DEFAULT TRUE,
  availability_slots JSONB NOT NULL DEFAULT '[]'::JSONB,
  session_duration_minutes INTEGER NOT NULL DEFAULT 60 CHECK (session_duration_minutes BETWEEN 15 AND 240),
  description TEXT NOT NULL DEFAULT '',
  discoverable BOOLEAN NOT NULL DEFAULT TRUE,
  max_collaborations INTEGER CHECK (max_collaborations IS NULL OR (max_collaborations BETWEEN 1 AND 50)),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ACTIVE', 'PAUSED', 'FULFILLED', 'EXPIRED', 'CANCELLED')),
  expires_at TIMESTAMPTZ,
  legacy_learning_request_id TEXT UNIQUE REFERENCES peer_learning_requests(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_learning_opps_student_type_status
  ON learning_opportunities (student_id, opportunity_type, status);

CREATE INDEX IF NOT EXISTS idx_learning_opps_discovery
  ON learning_opportunities (opportunity_type, status, discoverable, expires_at);

CREATE INDEX IF NOT EXISTS idx_learning_opps_subject_status
  ON learning_opportunities (subject_id, status);

DROP TRIGGER IF EXISTS trg_learning_opportunities_updated_at ON learning_opportunities;
CREATE TRIGGER trg_learning_opportunities_updated_at
  BEFORE UPDATE ON learning_opportunities
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- Idempotent backfill of existing peer_learning_requests into learning_opportunities
INSERT INTO learning_opportunities (
  id,
  student_id,
  opportunity_type,
  subject_id,
  subject_name,
  subject_code,
  selected_topics,
  learning_goal,
  current_knowledge_level,
  preferred_learning_methods,
  languages,
  learning_format,
  mandatory_format,
  availability_slots,
  session_duration_minutes,
  description,
  discoverable,
  status,
  legacy_learning_request_id,
  created_at,
  updated_at
)
SELECT
  'opp-' || plr.id,
  plr.requester_id,
  'LOOKING_TO_LEARN',
  plr.subject_id,
  plr.subject_name,
  plr.subject_code,
  COALESCE(plr.selected_topics, '{}'::TEXT[]),
  COALESCE(NULLIF(plr.learning_goal, ''), 'Conceptual understanding'),
  plr.knowledge_level,
  COALESCE(plr.preferred_methods, '{}'::TEXT[]),
  CASE
    WHEN COALESCE(NULLIF(BTRIM(plr.preferred_language), ''), '') <> ''
      THEN ARRAY[BTRIM(plr.preferred_language)]::TEXT[]
    ELSE ARRAY['English']::TEXT[]
  END,
  COALESCE(NULLIF(plr.learning_format, ''), 'Online'),
  plr.mandatory_format,
  COALESCE(plr.availability_preferences, '[]'::JSONB),
  plr.session_duration_minutes,
  COALESCE(plr.description, ''),
  TRUE,
  CASE plr.status
    WHEN 'OPEN' THEN 'ACTIVE'
    WHEN 'MATCHED' THEN 'FULFILLED'
    WHEN 'CLOSED' THEN 'CANCELLED'
    WHEN 'CANCELLED' THEN 'CANCELLED'
    ELSE 'CANCELLED'
  END,
  plr.id,
  plr.created_at,
  plr.updated_at
FROM peer_learning_requests plr
ON CONFLICT (legacy_learning_request_id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 4. Extend matching_results, peer_match_requests, peer_collaborations
-- -----------------------------------------------------------------------------

-- 4a. matching_results
ALTER TABLE matching_results
  ADD COLUMN IF NOT EXISTS opportunity_id TEXT REFERENCES learning_opportunities(id) ON DELETE CASCADE;

ALTER TABLE matching_results
  ADD COLUMN IF NOT EXISTS target_opportunity_id TEXT REFERENCES learning_opportunities(id) ON DELETE SET NULL;

ALTER TABLE matching_results
  ADD COLUMN IF NOT EXISTS recommendation_type TEXT NOT NULL DEFAULT 'DIRECT'
  CHECK (recommendation_type IN ('DIRECT', 'RECIPROCAL'));

ALTER TABLE matching_results
  ADD COLUMN IF NOT EXISTS reciprocal_score INTEGER;

CREATE UNIQUE INDEX IF NOT EXISTS idx_matching_results_opp_candidate
  ON matching_results (opportunity_id, matched_student_id, COALESCE(target_opportunity_id, ''))
  WHERE opportunity_id IS NOT NULL;

UPDATE matching_results mr
SET opportunity_id = lo.id
FROM learning_opportunities lo
WHERE mr.learning_request_id = lo.legacy_learning_request_id
  AND mr.opportunity_id IS NULL;

-- 4b. peer_match_requests
ALTER TABLE peer_match_requests
  ADD COLUMN IF NOT EXISTS opportunity_id TEXT REFERENCES learning_opportunities(id) ON DELETE CASCADE;

ALTER TABLE peer_match_requests
  ADD COLUMN IF NOT EXISTS target_opportunity_id TEXT REFERENCES learning_opportunities(id) ON DELETE SET NULL;

ALTER TABLE peer_match_requests
  ALTER COLUMN learning_request_id DROP NOT NULL;

DO $$
BEGIN
  ALTER TABLE peer_match_requests
    ADD CONSTRAINT chk_peer_match_requests_source_ref
    CHECK (learning_request_id IS NOT NULL OR opportunity_id IS NOT NULL);
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_peer_match_unique_pending_opp
  ON peer_match_requests (requester_id, candidate_id, opportunity_id, COALESCE(target_opportunity_id, ''))
  WHERE status = 'Pending' AND opportunity_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_peer_match_requests_opportunity_status
  ON peer_match_requests (opportunity_id, status);

UPDATE peer_match_requests pmr
SET opportunity_id = lo.id
FROM learning_opportunities lo
WHERE pmr.learning_request_id = lo.legacy_learning_request_id
  AND pmr.opportunity_id IS NULL;

-- 4c. peer_collaborations
ALTER TABLE peer_collaborations
  ADD COLUMN IF NOT EXISTS opportunity_id TEXT REFERENCES learning_opportunities(id) ON DELETE SET NULL;

ALTER TABLE peer_collaborations
  ADD COLUMN IF NOT EXISTS target_opportunity_id TEXT REFERENCES learning_opportunities(id) ON DELETE SET NULL;

ALTER TABLE peer_collaborations
  ADD COLUMN IF NOT EXISTS collaboration_mode TEXT NOT NULL DEFAULT 'DIRECT'
  CHECK (collaboration_mode IN ('DIRECT', 'RECIPROCAL'));

ALTER TABLE peer_collaborations
  ALTER COLUMN learning_request_id DROP NOT NULL;

DO $$
BEGIN
  ALTER TABLE peer_collaborations
    ADD CONSTRAINT chk_peer_collaborations_source_ref
    CHECK (learning_request_id IS NOT NULL OR opportunity_id IS NOT NULL);
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_peer_collaborations_opportunity
  ON peer_collaborations (opportunity_id, status);

UPDATE peer_collaborations pc
SET opportunity_id = lo.id
FROM learning_opportunities lo
WHERE pc.learning_request_id = lo.legacy_learning_request_id
  AND pc.opportunity_id IS NULL;
