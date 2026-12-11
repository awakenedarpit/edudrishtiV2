import { env } from '../config/env';
import { logger } from '../utils/logger';
import { closePool, withTransaction } from './pool';

export interface SeedResult {
  inserted: Record<string, number>;
  totals: Record<string, number>;
}

const ACADEMIC_YEARS = [
  { id: 'ay-2024-25', label: '2024-25', isCurrent: false, isActive: true },
  { id: 'ay-2025-26', label: '2025-26', isCurrent: true, isActive: true },
  { id: 'ay-2026-27', label: '2026-27', isCurrent: false, isActive: true },
];

const BRANCHES = [
  {
    id: 'br-cse',
    code: 'CSE',
    name: 'Computer Science & Engineering',
    departmentHead: 'Dr. Kavita Deshpande',
  },
  {
    id: 'br-aiml',
    code: 'AI & ML',
    name: 'Artificial Intelligence & Machine Learning',
    departmentHead: 'Dr. Vivek Krishnan',
  },
  {
    id: 'br-ece',
    code: 'ECE',
    name: 'Electronics & Communication Engineering',
    departmentHead: 'Prof. Arvind Subramanian',
  },
  {
    id: 'br-it',
    code: 'IT',
    name: 'Information Technology',
    departmentHead: 'Prof. Rajeshwar Nair',
  },
  {
    id: 'br-ds',
    code: 'Data Science',
    name: 'Data Science & Engineering',
    departmentHead: 'Dr. Shalini Chatterjee',
  },
  {
    id: 'br-me',
    code: 'Mechanical',
    name: 'Mechanical Engineering',
    departmentHead: 'Prof. Harish Gokhale',
  },
];

const SEMESTERS = Array.from({ length: 8 }, (_, idx) => {
  const num = idx + 1;
  return {
    id: `sem-${num}`,
    number: num,
    label: `Semester ${num}`,
    academicYear: '2025-26',
    isAvailable: true,
  };
});

const SUBJECTS = [
  {
    id: 'sub-cs301',
    code: 'CS301',
    name: 'Data Structures & Algorithms',
    branchId: 'br-cse',
    semesterId: 'sem-3',
    semesterNumber: 3,
    credits: 4,
    description: 'Trees, graphs, dynamic programming, greedy paradigms, and asymptotic complexity.',
  },
  {
    id: 'sub-cs401',
    code: 'CS401',
    name: 'Operating Systems',
    branchId: 'br-cse',
    semesterId: 'sem-4',
    semesterNumber: 4,
    credits: 4,
    description: 'Process scheduling, concurrency, deadlocks, virtual memory, and file systems.',
  },
  {
    id: 'sub-cs402',
    code: 'CS402',
    name: 'DBMS',
    branchId: 'br-cse',
    semesterId: 'sem-4',
    semesterNumber: 4,
    credits: 4,
    description: 'Relational algebra, normalization, B+ tree indexing, ACID transactions, and query optimization.',
  },
  {
    id: 'sub-cs502',
    code: 'CS502',
    name: 'Computer Networks',
    branchId: 'br-cse',
    semesterId: 'sem-5',
    semesterNumber: 5,
    credits: 4,
    description: 'TCP/IP stack, routing protocols, congestion control, DNS, and TLS fundamentals.',
  },
  {
    id: 'sub-cs601',
    code: 'CS601',
    name: 'Cloud Computing',
    branchId: 'br-cse',
    semesterId: 'sem-6',
    semesterNumber: 6,
    credits: 4,
    description: 'AWS serverless computing, IAM security, containers, object storage, and distributed scaling.',
  },
  {
    id: 'sub-cs602',
    code: 'CS602',
    name: 'System Design',
    branchId: 'br-cse',
    semesterId: 'sem-6',
    semesterNumber: 6,
    credits: 3,
    description: 'Load balancing, consistent hashing, distributed caching, queues, and fault tolerance.',
  },
  {
    id: 'sub-ai301',
    code: 'AI301',
    name: 'Linear Algebra',
    branchId: 'br-aiml',
    semesterId: 'sem-3',
    semesterNumber: 3,
    credits: 4,
    description: 'Vector spaces, eigenvalues, SVD, and matrix calculus for machine learning.',
  },
  {
    id: 'sub-ai501',
    code: 'AI501',
    name: 'Deep Learning & Neural Nets',
    branchId: 'br-aiml',
    semesterId: 'sem-5',
    semesterNumber: 5,
    credits: 4,
    description: 'Convolutional networks, transformers, attention mechanisms, and backpropagation.',
  },
  {
    id: 'sub-ai601',
    code: 'AI601',
    name: 'Machine Learning',
    branchId: 'br-aiml',
    semesterId: 'sem-6',
    semesterNumber: 6,
    credits: 4,
    description: 'Supervised learning, gradient optimization, neural networks, and model evaluation.',
  },
  {
    id: 'sub-ec401',
    code: 'EC401',
    name: 'Digital Electronics',
    branchId: 'br-ece',
    semesterId: 'sem-4',
    semesterNumber: 4,
    credits: 4,
    description: 'Boolean logic minimization, combinational and sequential circuits, FSM design, and Verilog.',
  },
  {
    id: 'sub-ec501',
    code: 'EC501',
    name: 'Signals & Systems',
    branchId: 'br-ece',
    semesterId: 'sem-5',
    semesterNumber: 5,
    credits: 4,
    description: 'Fourier transforms, Laplace analysis, sampling theorem, and discrete LTI systems.',
  },
  {
    id: 'sub-it401',
    code: 'IT401',
    name: 'Web Engineering',
    branchId: 'br-it',
    semesterId: 'sem-4',
    semesterNumber: 4,
    credits: 4,
    description: 'Modern React architecture, TypeScript APIs, web accessibility, and REST security.',
  },
  {
    id: 'sub-it501',
    code: 'IT501',
    name: 'Information Security',
    branchId: 'br-it',
    semesterId: 'sem-5',
    semesterNumber: 5,
    credits: 4,
    description: 'Applied cryptography, OAuth2/OIDC, TLS PKI, and web application threat modeling.',
  },
  {
    id: 'sub-ds401',
    code: 'DS401',
    name: 'Statistical Inference',
    branchId: 'br-ds',
    semesterId: 'sem-4',
    semesterNumber: 4,
    credits: 4,
    description: 'Hypothesis testing, Bayesian estimation, confidence intervals, and regression analysis.',
  },
  {
    id: 'sub-ds501',
    code: 'DS501',
    name: 'Big Data Analytics',
    branchId: 'br-ds',
    semesterId: 'sem-5',
    semesterNumber: 5,
    credits: 4,
    description: 'Distributed data processing, Spark pipelines, columnar storage, and stream analytics.',
  },
  {
    id: 'sub-me401',
    code: 'ME401',
    name: 'Engineering Thermodynamics',
    branchId: 'br-me',
    semesterId: 'sem-4',
    semesterNumber: 4,
    credits: 4,
    description: 'Laws of thermodynamics, entropy, Rankine and Brayton cycles, and heat transfer basics.',
  },
];

const STUDY_GROUPS = [
  {
    id: 'grp-01',
    name: 'Cloud & Distributed Systems Cohort',
    subjectId: 'sub-cs601',
    subjectName: 'Cloud Computing',
    description: 'Weekly architecture walkthroughs, AWS hands-on labs, and CS601 PYQ problem-solving.',
    schedule: 'Wed & Sat, 6:30 PM',
    studyMode: 'Hybrid',
    locationOrLink: 'Innovation Lab 204 / Meet',
    maxMembers: 12,
    branch: 'CSE',
    semester: 6,
    tags: ['AWS', 'Serverless', 'CS601'],
    nextSession: 'Saturday 6:30 PM',
  },
  {
    id: 'grp-02',
    name: 'Algorithmic Problem Solving Circle',
    subjectId: 'sub-cs301',
    subjectName: 'Data Structures & Algorithms',
    description: 'Peer-led graph theory, dynamic programming, and timed interview practice.',
    schedule: 'Tue & Thu, 7:00 PM',
    studyMode: 'Online',
    locationOrLink: 'EduDrishti Virtual Room B',
    maxMembers: 15,
    branch: 'CSE',
    semester: 3,
    tags: ['DSA', 'Graphs', 'DP'],
    nextSession: 'Thursday 7:00 PM',
  },
  {
    id: 'grp-03',
    name: 'Applied ML & Research Paper Reading',
    subjectId: 'sub-ai601',
    subjectName: 'Machine Learning',
    description: 'Gradient optimization derivations, scikit-learn labs, and end-semester paper walkthroughs.',
    schedule: 'Fri, 5:30 PM',
    studyMode: 'Hybrid',
    locationOrLink: 'AI Seminar Hall / Meet',
    maxMembers: 10,
    branch: 'AI & ML',
    semester: 6,
    tags: ['ML', 'Optimization', 'AI601'],
    nextSession: 'Friday 5:30 PM',
  },
  {
    id: 'grp-04',
    name: 'DBMS & SQL Query Tuning Pod',
    subjectId: 'sub-cs402',
    subjectName: 'DBMS',
    description: 'Relational normalization drills, B+ tree tracing, and PostgreSQL indexing workshops.',
    schedule: 'Mon & Wed, 5:00 PM',
    studyMode: 'In-Person',
    locationOrLink: 'Central Library Study Pod 3',
    maxMembers: 8,
    branch: 'CSE',
    semester: 4,
    tags: ['DBMS', 'PostgreSQL', 'Indexing'],
    nextSession: 'Wednesday 5:00 PM',
  },
];

const SEED_PYQS = [
  {
    docId: 'doc-pyq-01',
    pyqId: 'pyq-01',
    title: 'Cloud Computing End-Semester Examination 2025',
    academicYear: '2025-26',
    branch: 'CSE',
    semester: 6,
    subjectId: 'sub-cs601',
    subject: 'Cloud Computing',
    subjectCode: 'CS601',
    examType: 'End-Semester',
    objectKey: 'pyqs/CSE/sem-6/CS601-end-sem-2025.pdf',
    originalFilename: 'CS601-Cloud-Computing-EndSem-2025.pdf',
    fileSizeBytes: 1468006,
  },
  {
    docId: 'doc-pyq-02',
    pyqId: 'pyq-02',
    title: 'System Design Mid-Semester Question Paper 2025',
    academicYear: '2025-26',
    branch: 'CSE',
    semester: 6,
    subjectId: 'sub-cs602',
    subject: 'System Design',
    subjectCode: 'CS602',
    examType: 'Mid-Semester',
    objectKey: 'pyqs/CSE/sem-6/CS602-mid-sem-2025.pdf',
    originalFilename: 'CS602-System-Design-MidSem-2025.pdf',
    fileSizeBytes: 1003520,
  },
  {
    docId: 'doc-pyq-03',
    pyqId: 'pyq-03',
    title: 'Operating Systems End-Semester Paper 2024',
    academicYear: '2024-25',
    branch: 'CSE',
    semester: 4,
    subjectId: 'sub-cs401',
    subject: 'Operating Systems',
    subjectCode: 'CS401',
    examType: 'End-Semester',
    objectKey: 'pyqs/CSE/sem-4/CS401-end-sem-2024.pdf',
    originalFilename: 'CS401-Operating-Systems-EndSem-2024.pdf',
    fileSizeBytes: 1258291,
  },
  {
    docId: 'doc-pyq-04',
    pyqId: 'pyq-04',
    title: 'Machine Learning End-Semester Paper 2025',
    academicYear: '2025-26',
    branch: 'AI & ML',
    semester: 6,
    subjectId: 'sub-ai601',
    subject: 'Machine Learning',
    subjectCode: 'AI601',
    examType: 'End-Semester',
    objectKey: 'pyqs/AIML/sem-6/AI601-end-sem-2025.pdf',
    originalFilename: 'AI601-Machine-Learning-EndSem-2025.pdf',
    fileSizeBytes: 1572864,
  },
];

const SEED_RESOURCES = [
  {
    docId: 'doc-res-01',
    resourceId: 'res-01',
    title: 'AWS Serverless & IAM Architecture Notes',
    description:
      'Comprehensive unit notes covering Cognito JWT validation, API Gateway, Lambda, and cloud patterns.',
    resourceType: 'Notes',
    branch: 'CSE',
    semester: 6,
    subjectId: 'sub-cs601',
    subject: 'Cloud Computing',
    subjectCode: 'CS601',
    objectKey: 'resources/CSE/sem-6/CS601-serverless-iam-notes.pdf',
    originalFilename: 'CS601-Serverless-IAM-Notes.pdf',
    fileSizeBytes: 2202009,
  },
  {
    docId: 'doc-res-02',
    resourceId: 'res-02',
    title: 'Distributed Caching & Sharding PDF Guide',
    description:
      'Visual reference guide for consistent hashing, Redis clustering, and read replicas.',
    resourceType: 'PDF Guide',
    branch: 'CSE',
    semester: 6,
    subjectId: 'sub-cs602',
    subject: 'System Design',
    subjectCode: 'CS602',
    objectKey: 'resources/CSE/sem-6/CS602-caching-sharding-guide.pdf',
    originalFilename: 'CS602-Caching-Sharding-Guide.pdf',
    fileSizeBytes: 1887436,
  },
  {
    docId: 'doc-res-03',
    resourceId: 'res-03',
    title: 'Regularization, Backprop & Optimization Lecture Notes',
    description:
      'Step-by-step derivations of gradient descent variants, L1/L2 regularization, and batch normalization.',
    resourceType: 'Notes',
    branch: 'AI & ML',
    semester: 6,
    subjectId: 'sub-ai601',
    subject: 'Machine Learning',
    subjectCode: 'AI601',
    objectKey: 'resources/AIML/sem-6/AI601-optimization-notes.pdf',
    originalFilename: 'AI601-Optimization-Notes.pdf',
    fileSizeBytes: 1677721,
  },
  {
    docId: 'doc-res-04',
    resourceId: 'res-04',
    title: 'DBMS Transactions & Indexing Question Bank',
    description:
      'Practice questions on B+ trees, serializability, two-phase locking, and MVCC.',
    resourceType: 'Question Bank',
    branch: 'CSE',
    semester: 4,
    subjectId: 'sub-cs402',
    subject: 'DBMS',
    subjectCode: 'CS402',
    objectKey: 'resources/CSE/sem-4/CS402-dbms-question-bank.pdf',
    originalFilename: 'CS402-DBMS-Question-Bank.pdf',
    fileSizeBytes: 943718,
  },
];

const SEED_NOTES_POOL = [
  {
    docId: 'doc-note-01',
    noteId: 'note-01',
    title: 'CS301 Dynamic Programming Patterns Cheat Sheet',
    summary: 'Memoization vs tabulation templates for knapsack, LIS, DAG shortest paths, and interval DP.',
    branch: 'CSE',
    semester: 3,
    subjectId: 'sub-cs301',
    subject: 'Data Structures & Algorithms',
    subjectCode: 'CS301',
    tags: ['DP', 'Algorithms', 'CheatSheet'],
    upvotes: 24,
    objectKey: 'notes-pool/CSE/sem-3/CS301-dp-patterns-cheatsheet.pdf',
    originalFilename: 'CS301-DP-Patterns-CheatSheet.pdf',
    fileSizeBytes: 842100,
  },
  {
    docId: 'doc-note-02',
    noteId: 'note-02',
    title: 'CS502 TCP Congestion Control & TLS 1.3 Summary',
    summary: 'Concise diagrams comparing Reno, CUBIC, BBR, and TLS 1.3 handshake round-trips.',
    branch: 'CSE',
    semester: 5,
    subjectId: 'sub-cs502',
    subject: 'Computer Networks',
    subjectCode: 'CS502',
    tags: ['TCP', 'TLS', 'Networking'],
    upvotes: 19,
    objectKey: 'notes-pool/CSE/sem-5/CS502-tcp-tls-summary.pdf',
    originalFilename: 'CS502-TCP-TLS-Summary.pdf',
    fileSizeBytes: 1120400,
  },
  {
    docId: 'doc-note-03',
    noteId: 'note-03',
    title: 'EC401 Karnaugh Maps & FSM Timing Diagrams',
    summary: 'Solved K-map reductions, Mealy vs Moore state machines, and setup/hold timing analysis.',
    branch: 'ECE',
    semester: 4,
    subjectId: 'sub-ec401',
    subject: 'Digital Electronics',
    subjectCode: 'EC401',
    tags: ['DigitalLogic', 'FSM', 'Verilog'],
    upvotes: 14,
    objectKey: 'notes-pool/ECE/sem-4/EC401-kmap-fsm-notes.pdf',
    originalFilename: 'EC401-KMap-FSM-Notes.pdf',
    fileSizeBytes: 965200,
  },
  {
    docId: 'doc-note-04',
    noteId: 'note-04',
    title: 'DS401 Maximum Likelihood & Hypothesis Testing Handbook',
    summary: 'Formula reference for p-values, t-tests, chi-square goodness of fit, and MLE derivations.',
    branch: 'Data Science',
    semester: 4,
    subjectId: 'sub-ds401',
    subject: 'Statistical Inference',
    subjectCode: 'DS401',
    tags: ['Statistics', 'MLE', 'HypothesisTesting'],
    upvotes: 17,
    objectKey: 'notes-pool/DS/sem-4/DS401-statistical-inference-handbook.pdf',
    originalFilename: 'DS401-Statistical-Inference-Handbook.pdf',
    fileSizeBytes: 1048576,
  },
];

export async function runSeed(): Promise<SeedResult> {
  const bucketName = env.AWS_S3_BUCKET;

  return withTransaction(async (client) => {
    const inserted: Record<string, number> = {
      academic_years: 0,
      branches: 0,
      semesters: 0,
      subjects: 0,
      study_groups: 0,
      documents: 0,
      pyq_metadata: 0,
      study_resource_metadata: 0,
      notes_pool_items: 0,
    };

    for (const ay of ACADEMIC_YEARS) {
      const res = await client.query(
        `INSERT INTO academic_years (id, label, is_current, is_active)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO NOTHING`,
        [ay.id, ay.label, ay.isCurrent, ay.isActive]
      );
      inserted.academic_years += res.rowCount ?? 0;
    }

    for (const branch of BRANCHES) {
      const res = await client.query(
        `INSERT INTO branches (id, code, name, department_head, is_active)
         VALUES ($1, $2, $3, $4, TRUE)
         ON CONFLICT (id) DO NOTHING`,
        [branch.id, branch.code, branch.name, branch.departmentHead]
      );
      inserted.branches += res.rowCount ?? 0;
    }

    for (const sem of SEMESTERS) {
      const res = await client.query(
        `INSERT INTO semesters (id, number, label, academic_year, is_available)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO NOTHING`,
        [sem.id, sem.number, sem.label, sem.academicYear, sem.isAvailable]
      );
      inserted.semesters += res.rowCount ?? 0;
    }

    for (const sub of SUBJECTS) {
      const res = await client.query(
        `INSERT INTO subjects (id, code, name, branch_id, semester_id, semester_number, credits, description)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO NOTHING`,
        [
          sub.id,
          sub.code,
          sub.name,
          sub.branchId,
          sub.semesterId,
          sub.semesterNumber,
          sub.credits,
          sub.description,
        ]
      );
      inserted.subjects += res.rowCount ?? 0;
    }

    for (const grp of STUDY_GROUPS) {
      const res = await client.query(
        `INSERT INTO study_groups (
           id, name, subject_id, subject_name, description, schedule, study_mode,
           location_or_link, max_members, branch, semester, tags, next_session, creator_id
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NULL)
         ON CONFLICT (id) DO NOTHING`,
        [
          grp.id,
          grp.name,
          grp.subjectId,
          grp.subjectName,
          grp.description,
          grp.schedule,
          grp.studyMode,
          grp.locationOrLink,
          grp.maxMembers,
          grp.branch,
          grp.semester,
          grp.tags,
          grp.nextSession,
        ]
      );
      inserted.study_groups += res.rowCount ?? 0;
    }

    for (const pyq of SEED_PYQS) {
      const docRes = await client.query(
        `INSERT INTO documents (
           id, original_filename, object_key, bucket_name, file_size_bytes, mime_type,
           uploaded_by, category, approval_status, academic_year, branch, semester,
           subject_id, subject_name, subject_code, exam_type
         )
         VALUES ($1, $2, $3, $4, $5, 'application/pdf', NULL, 'PYQ', 'APPROVED', $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (id) DO NOTHING`,
        [
          pyq.docId,
          pyq.originalFilename,
          pyq.objectKey,
          bucketName,
          pyq.fileSizeBytes,
          pyq.academicYear,
          pyq.branch,
          pyq.semester,
          pyq.subjectId,
          pyq.subject,
          pyq.subjectCode,
          pyq.examType,
        ]
      );
      inserted.documents += docRes.rowCount ?? 0;

      const metaRes = await client.query(
        `INSERT INTO pyq_metadata (
           id, document_id, title, academic_year, branch, semester, subject, subject_code, exam_type
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (id) DO NOTHING`,
        [
          pyq.pyqId,
          pyq.docId,
          pyq.title,
          pyq.academicYear,
          pyq.branch,
          pyq.semester,
          pyq.subject,
          pyq.subjectCode,
          pyq.examType,
        ]
      );
      inserted.pyq_metadata += metaRes.rowCount ?? 0;
    }

    for (const item of SEED_RESOURCES) {
      const docRes = await client.query(
        `INSERT INTO documents (
           id, original_filename, object_key, bucket_name, file_size_bytes, mime_type,
           uploaded_by, category, approval_status, branch, semester,
           subject_id, subject_name, subject_code
         )
         VALUES ($1, $2, $3, $4, $5, 'application/pdf', NULL, 'STUDY_RESOURCE', 'APPROVED', $6, $7, $8, $9, $10)
         ON CONFLICT (id) DO NOTHING`,
        [
          item.docId,
          item.originalFilename,
          item.objectKey,
          bucketName,
          item.fileSizeBytes,
          item.branch,
          item.semester,
          item.subjectId,
          item.subject,
          item.subjectCode,
        ]
      );
      inserted.documents += docRes.rowCount ?? 0;

      const metaRes = await client.query(
        `INSERT INTO study_resource_metadata (
           id, document_id, title, description, resource_type, branch, semester, subject, subject_code
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (id) DO NOTHING`,
        [
          item.resourceId,
          item.docId,
          item.title,
          item.description,
          item.resourceType,
          item.branch,
          item.semester,
          item.subject,
          item.subjectCode,
        ]
      );
      inserted.study_resource_metadata += metaRes.rowCount ?? 0;
    }

    for (const note of SEED_NOTES_POOL) {
      const docRes = await client.query(
        `INSERT INTO documents (
           id, original_filename, object_key, bucket_name, file_size_bytes, mime_type,
           uploaded_by, category, approval_status, branch, semester,
           subject_id, subject_name, subject_code
         )
         VALUES ($1, $2, $3, $4, $5, 'application/pdf', NULL, 'NOTES_POOL', 'APPROVED', $6, $7, $8, $9, $10)
         ON CONFLICT (id) DO NOTHING`,
        [
          note.docId,
          note.originalFilename,
          note.objectKey,
          bucketName,
          note.fileSizeBytes,
          note.branch,
          note.semester,
          note.subjectId,
          note.subject,
          note.subjectCode,
        ]
      );
      inserted.documents += docRes.rowCount ?? 0;

      const noteRes = await client.query(
        `INSERT INTO notes_pool_items (
           id, document_id, title, summary, branch, semester, subject, subject_code, tags, upvotes
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (id) DO NOTHING`,
        [
          note.noteId,
          note.docId,
          note.title,
          note.summary,
          note.branch,
          note.semester,
          note.subject,
          note.subjectCode,
          note.tags,
          note.upvotes,
        ]
      );
      inserted.notes_pool_items += noteRes.rowCount ?? 0;
    }

    const tables = Object.keys(inserted);
    const totals: Record<string, number> = {};
    for (const table of tables) {
      const countRes = await client.query<{ count: string }>(
        `SELECT COUNT(*)::TEXT AS count FROM ${table}`
      );
      totals[table] = Number.parseInt(countRes.rows[0]?.count || '0', 10);
    }

    return { inserted, totals };
  });
}

async function main(): Promise<void> {
  try {
    const result = await runSeed();
    console.log(
      JSON.stringify(
        {
          event: 'DB_SEED_COMPLETE',
          inserted: result.inserted,
          totals: result.totals,
        },
        null,
        2
      )
    );
  } finally {
    await closePool();
  }
}

if (require.main === module) {
  main()
    .then(() => process.exit(0))
    .catch((err) => {
      logger.error('DB_SEED_FAILED', 'Database seed failed', {
        meta: { error: err instanceof Error ? err.message : String(err) },
      });
      process.exit(1);
    });
}
