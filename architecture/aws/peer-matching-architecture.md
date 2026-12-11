# Unified Peer Matching Architecture (Smart Peer Connect & Peer-to-Teach)

## 1. Overview & Phase 1 Scope Boundary

EduDrishti unifies **Smart Peer Connect** (seeking peer study partners) and **Peer-to-Teach** (offering peer tutoring or mutual skill exchange) under a single relational model (`learning_opportunities`) and a single deterministic TypeScript scoring engine (`backend/src/services/matchingEngine.ts`, version `smart-peer-connect-v1`).

In the current repository, `learningOpportunitiesService.ts` and `peerConnectService.ts` execute recommendation calculation (`computeAndPersistOpportunityRecommendations`) and stale expiration (`expireStaleOpportunities`, `expireStalePendingMatchRequests`) **synchronously** inside HTTP request handlers. In the target AWS architecture, recommendation calculation is decoupled onto an **event-driven asynchronous pipeline** (`EventBridge -> SQS -> peer-matching-worker-fn`) while preserving the exact 8-factor matching algorithm, relational schema (`004`–`007`), and synchronous transactional safety checks on match creation/acceptance.

> [!NOTE]
> **Phase 1 Documentation Boundary**: The `peer-matching-worker-fn`, EventBridge (`edudrishti-bus`), and SQS (`edudrishti-matching-queue` / `edudrishti-matching-dlq`) pipeline documented in Section 4 represent the **target AWS asynchronous migration design**. Neither the matching engine (`matchingEngine.ts`) nor the async worker is re-implemented in Phase 1 docs.

---

## 2. Unified Relational Data Model (`004`–`007` Migrations)

All matching state, explainability breakdowns, invitations, collaborations, scheduled sessions, and feedback are persisted in Amazon Aurora PostgreSQL across migrations `004` through `007`:

| Table | Migration | Role in Unified Peer Matching | Key Constraints & Indexes |
| :--- | :--- | :--- | :--- |
| **`subject_topics`** | `006` | Structured subject-linked topics with `cluster_key` and `aliases` for semantic topic matching | `UNIQUE (subject_id, slug)`, `idx_subject_topics_subject` |
| **`peer_learning_profiles`** | `001`, `004`, `006` | Student discovery opt-in (`discoverable`), `teach_topics`, `learn_topics`, `learn_topics_structured`, `current_knowledge_level`, `preferred_learning_methods`, `languages`, `preferred_formats`, `reliability_score`, `completed_collaborations`, `max_active_collaborations` | `FK user_id -> users UNIQUE CASCADE`, `idx_peer_profiles_discoverable` |
| **`peer_availability_slots`** | `004` | Weekly availability intervals (`day_of_week` 0–6, `start_minute`, `end_minute`, IANA `timezone`, `is_active`) | `CHECK (end_minute > start_minute)`, `idx_peer_availability_user_day` |
| **`peer_blocks`** | `004` | Bidirectional pair exclusion between students | `UNIQUE (blocker_id, blocked_id)`, `CHECK (blocker_id <> blocked_id)` |
| **`learning_opportunities`** | `006` | Unified entity for `LOOKING_TO_LEARN`, `AVAILABLE_TO_TEACH`, and `MUTUAL_LEARNING` (with reverse subject/topics, `max_collaborations`, `status`, `expires_at`, and `legacy_learning_request_id` backfill from `peer_learning_requests`) | `idx_learning_opps_student_type_status`, `idx_learning_opps_discovery`, `idx_learning_opps_subject_status` |
| **`matching_results`** | `001`, `004`, `006`, `007` | Persisted `DIRECT` and `RECIPROCAL` recommendations with `compatibility_score`, `criterion_scores` JSONB, `explanation_reasons`, `limitation_notes`, `compatibility_band`, `algorithm_version`, `calculated_at` | Partial unique `idx_matching_results_opp_candidate` on `(opportunity_id, matched_student_id, COALESCE(target_opportunity_id, '')) WHERE opportunity_id IS NOT NULL`; `007` scopes `idx_matching_results_legacy_pair` to legacy rows only |
| **`peer_match_requests`** | `004`, `005`, `006` | Match invitations (`Pending`, `Accepted`, `Declined`, `Cancelled`, `Expired`) with 7-day `expires_at` | `idx_peer_match_unique_pending_opp`, `idx_peer_match_requests_pending_expires`, `chk_peer_match_requests_source_ref` |
| **`peer_collaborations`** | `005`, `006` | Active collaboration records (`Active`, `Paused`, `Completed`, `Cancelled`) with `collaboration_mode` (`DIRECT` / `RECIPROCAL`) | `UNIQUE match_request_id`, `idx_peer_collaborations_opportunity`, `chk_peer_collaborations_source_ref` |
| **`peer_collaboration_sessions`** | `005` | Scheduled study/tutoring sessions (`Proposed`, `Confirmed`, `Reschedule Requested`, `Declined`, `Cancelled`, `Completed`) | `CHECK (end_at > start_at)`, `idx_peer_sessions_collab_start`, `idx_peer_sessions_status_window` |
| **`peer_collaboration_feedback`** | `005` | Post-collaboration ratings (`1..5`), `attended` boolean, `helpfulness_tags`, and comments driving `reliability_score` | `UNIQUE (collaboration_id, reviewer_id)`, `CHECK (reviewer_id <> reviewee_id)` |

---

## 3. End-to-End Matching & Collaboration Lifecycle

### 3.1 Opportunity Publishing & Explicit Confirmation Gate
- Students create or edit opportunities via `POST /api/v1/learning-opportunities` and `PUT /api/v1/learning-opportunities/:id` (`requireRole('STUDENT')`).
- **Explicit Confirmation Gate**: `createLearningOpportunity` and `updateLearningOpportunity` in [learningOpportunitiesService.ts](../../backend/src/services/learningOpportunitiesService.ts#L1847-L1862) require `confirmed: true` to publish with `status = 'ACTIVE'`. Without explicit confirmation, opportunities remain in `DRAFT` and do not trigger recommendations or appear in discovery. Active opportunities with `expiresAt` must specify a future timestamp.

### 3.2 Deterministic Candidate Eligibility Filters
Before scoring any pair, `matchingEngine.ts` (`checkBaseProfileAndOpportunityEligibility` and `checkCandidateEligibility`) enforces hard exclusions:
1. **Self-Exclusion**: `candidate.userId !== requesterId`.
2. **Account & Role Gate**: Candidate must have `status === 'ACTIVE'` and `role === 'STUDENT'`.
3. **Discovery Opt-In**: `candidate.discoverable === true` (and if `targetOpportunity` is present, `status === 'ACTIVE'`, `discoverable !== false`, and `expiresAt > nowMs`).
4. **Bidirectional Block Exclusion**: Neither party appears in `peer_blocks` (`getBidirectionalBlockedIds`).
5. **Conflict & Capacity Gates (`checkCapacityEligibility`)**:
   - Excludes candidates flagged with `hasConflictingActiveMatch === true`.
   - Enforces `candidate.activeCollaborationsCount < candidate.maxActiveCollaborations` (when set).
   - Enforces `opp.activeOpportunityCollaborations < opp.maxCollaborations` (when set).
6. **Mandatory Format Compatibility (`checkMandatoryFormatCompatibility`)**: If either side sets `mandatoryFormat: true`, `learningFormat` must be mutually compatible.

### 3.3 Exact 8-Factor Scoring Model (`smart-peer-connect-v1`)

`matchingEngine.ts` preserves the deterministic weighted scoring model (`MATCHING_WEIGHTS`, total = **100** across active non-null criteria, normalized and clamped `0–100`):

| Factor Key | Weight | Scoring Behavior in `matchingEngine.ts` |
| :--- | :---: | :--- |
| **`subjectTopic`** | **25** | Matches subject ID/code/name (including curated `SUBJECT_ALIASES`) plus structured `subject_topics` IDs, `cluster_key`, and aliases (`matchedTopics`, `relatedTopicsMatched`). |
| **`availability`** | **20** | Converts weekly slots to UTC reference-week intervals via DST-safe `Intl.DateTimeFormat` (`slotToUtcWeekIntervals`), merges intervals, and measures overlap against `sessionDurationMinutes`. |
| **`learningGoal`** | **15** | Compares `learningGoal` against candidate teaching goals/capabilities (`Conceptual understanding`, `Exam preparation`, `Practice`, `Project assistance`, `Revision`, `Interview preparation`). |
| **`knowledgeLevel`** | **15** | Compares `Beginner` (1), `Intermediate` (2), and `Advanced` (3) readiness / `maxTeachLevel` / `expertiseLevel`. |
| **`preferences`** | **10** | Measures overlap in `preferredMethods` / `preferredLearningMethods`. |
| **`language`** | **5** | Matches spoken/preferred instruction languages (`languages`). |
| **`format`** | **5** | Scores `Online`, `In-Person`, `Group`, `One-to-one`, or `Hybrid` compatibility. |
| **`reliability`** | **5** | Uses candidate `reliabilityScore` (derived from `peer_collaboration_feedback`, defaulting cleanly when unrated). |
| **Total** | **100** | Mapped to `CompatibilityBand`: `>= 85` (`Excellent Match`), `>= 70` (`Strong Match`), `>= 50` (`Potential Match`), `< 50` (`Low Compatibility`). |

- **Direct Scoring (`scoreCandidateMatch`)**: Evaluates single-direction learner <-> teacher or profile compatibility.
- **Reciprocal Scoring (`scoreReciprocalMatch`)**: Used for `MUTUAL_LEARNING` opportunities, computing both `forwardScore` (they teach you) and `reverseScore` (you teach them) along with `reciprocalSummary` (`theyTeachYou`, `youTeachThem`).

### 3.4 Non-Consuming Recommendations & Capacity Revalidation
- **Non-Consuming Teaching Opportunities**: In [peerConnectService.ts](../../backend/src/services/peerConnectService.ts#L1595-L1600), `getEffectiveOpportunityLimit(opp)` returns `opp.max_collaborations` when explicitly configured, or defaults to **`1`** for `LOOKING_TO_LEARN` and **`null` (unlimited)** for `AVAILABLE_TO_TEACH` and `MUTUAL_LEARNING`. Consequently, multiple independent learners can receive recommendations for, invite, and collaborate with the same `AVAILABLE_TO_TEACH` peer without consuming that opportunity on the first accepted match.
- **Capacity Revalidation & Fulfillment**:
  - Both `POST /api/v1/peer/matches` and `PATCH /api/v1/peer/matches/:id` (`Accepted`) lock the source opportunity (`FOR UPDATE`) and target opportunity (`FOR SHARE`) inside a PostgreSQL transaction (`withTransaction`).
  - They re-check opportunity `status`, `expires_at`, requester/candidate `max_active_collaborations`, opportunity `max_collaborations`, bidirectional blocks, and full eligibility (`evaluateCandidateMatchForOpportunity`).
  - Only when an opportunity reaches its effective limit (`activeCount + 1 >= effectiveLimit`) is it transitioned to `FULFILLED` and competing `Pending` requests expired with notifications.

### 3.5 Collaboration, Scheduling, Feedback & `reliability_score`
1. **Collaboration Creation**: Accepting a match (`PATCH /api/v1/peer/matches/:id`) updates `peer_match_requests` to `'Accepted'` and inserts a `peer_collaborations` row (`status = 'Active'`, `collaboration_mode = 'DIRECT' | 'RECIPROCAL'`).
2. **Session Scheduling (`collaborationService.ts`)**: Participants propose, confirm, request reschedules, decline, or complete sessions in `peer_collaboration_sessions`. Confirmation enforces active account checks (`status = 'ACTIVE'`) and prevents overlapping `Confirmed` session windows for either participant.
3. **Feedback & `reliability_score` Recomputation**: `submitCollaborationFeedback` inserts a `peer_collaboration_feedback` row (`rating` 1–5, `attended` boolean) and recalculates the reviewee's `reliability_score` in `peer_learning_profiles`:
   - Formula ([collaborationService.ts](../../backend/src/services/collaborationService.ts#L1247-L1269)): `ROUND(AVG(LEAST(100, GREATEST(0, (rating * 18) + (CASE WHEN attended THEN 10 ELSE 0 END)))), 2)` (default `75` if no prior rows).

---

## 4. Event-Driven Asynchronous Migration Design (AWS Target)

Moving `computeAndPersistOpportunityRecommendations` out of synchronous API request handlers prevents API Gateway timeouts (`29s` max) and isolates matching spikes from user-facing CRUD latency.

### 4.1 Asynchronous Pipeline Components

1. **Event Producer (`peer-matching-api-fn`)**:
   - Commits the authoritative database mutation in Aurora PostgreSQL first (via RDS Proxy).
   - Emits domain events to **Amazon EventBridge (`edudrishti-bus`)** via `events:PutEvents`:
     - `LearningOpportunityPublished` (triggered when an opportunity becomes `ACTIVE` via `confirmed: true`, or when an `ACTIVE` opportunity's matching criteria change)
     - `PeerProfileUpdated` (triggered on `PUT /api/v1/peer/profile` when `discoverable`, `teach_topics`, `learn_topics_structured`, or preferences change)
     - `AvailabilityUpdated` (triggered when `peer_availability_slots` change)
2. **EventBridge Rule & SQS Buffer**:
   - EventBridge rule on `edudrishti-bus` matches `source = "edudrishti.peer-matching"` and routes events to **Amazon SQS (`edudrishti-matching-queue`)**.
   - **Dead-Letter Queue Redrive Policy**: Configured with `maxReceiveCount: 3`, forwarding repeatedly failing events to **`edudrishti-matching-dlq`**.
3. **Matching Worker (`peer-matching-worker-fn`)**:
   - Invoked by SQS Event Source Mapping with `FunctionResponseTypes: ["ReportBatchItemFailures"]` (partial batch failure reporting) and tuned concurrency to protect RDS Proxy connection pools.
   - Reads the target opportunity (or affected opportunities for profile/availability updates), candidate profiles, `peer_availability_slots`, `peer_blocks`, and `subject_topics` from Aurora PostgreSQL.
   - Executes the **unchanged** `matchingEngine.ts` (`rankPeerCandidates`, `scoreCandidateMatch`, `scoreReciprocalMatch`).
   - Persists recommendations into `matching_results` using the existing idempotent upsert (`ON CONFLICT (opportunity_id, matched_student_id, COALESCE(target_opportunity_id, '')) WHERE opportunity_id IS NOT NULL DO UPDATE SET ...`).
4. **Scheduled Expiry Maintenance (`maintenance-expiry-fn`)**:
   - EventBridge Scheduler periodically runs `expireStaleOpportunities()` and `expireStalePendingMatchRequests()` so expiration no longer depends solely on lazy execution during user `GET` requests.

### 4.2 Mermaid Diagram #6: Unified Peer Matching Event Architecture

```mermaid
flowchart LR
    SPA["React SPA (Peer Connect UI)"] -->|"1. POST /learning-opportunities (confirmed: true)"| APIGW["API Gateway HTTP API"]
    APIGW -->|"JWT verified"| APIFn["Lambda: peer-matching-api-fn"]
    APIFn -->|"2. Write ACTIVE opportunity"| RDSProxy["RDS Proxy"]
    RDSProxy --> Aurora["Aurora PostgreSQL (learning_opportunities, matching_results)"]
    APIFn -->|"3. PutEvents (LearningOpportunityPublished / ProfileUpdated)"| EB["EventBridge (edudrishti-bus)"]
    APIFn -->|"4. Return opportunity (201/202)"| SPA

    EB -->|"Rule match"| SQS["SQS: edudrishti-matching-queue"]
    SQS -->|"maxReceiveCount: 3 exceeded"| DLQ["SQS DLQ: edudrishti-matching-dlq"]
    DLQ -->|"Alarm"| CW["CloudWatch Alarm + Operator Replay"]

    SQS -->|"5. Batch trigger (ReportBatchItemFailures)"| WorkerFn["Lambda: peer-matching-worker-fn"]
    WorkerFn -->|"6. Load candidates, slots, blocks + run matchingEngine.ts"| RDSProxy
    WorkerFn -->|"7. Idempotent ON CONFLICT upsert into matching_results"| RDSProxy

    SPA -->|"8. Poll GET /learning-opportunities/:id/recommendations"| APIGW
    SPA -->|"9. POST /peer/matches (sync transactional revalidation)"| APIGW
    APIGW -->|"FOR UPDATE / capacity & eligibility check"| APIFn
```

### 4.3 Reliability, Idempotency & Edge-Case Controls

| Concern | Production AWS Design Control |
| :--- | :--- |
| **Duplicate Event Prevention** | SQS Standard guarantees at-least-once delivery. `matching_results` uses `ON CONFLICT (opportunity_id, matched_student_id, COALESCE(target_opportunity_id, '')) WHERE opportunity_id IS NOT NULL DO UPDATE`. Including `eventTimestamp` / opportunity `updated_at` in the event payload and guarding updates with `WHERE matching_results.calculated_at <= EXCLUDED.calculated_at` prevents out-of-order stale overwrites. |
| **Retry Handling** | Transient RDS Proxy or Aurora Serverless v2 scaling delays return the failed message ID via SQS `batchItemFailures`. Visibility Timeout is set to `>= 6x` the worker Lambda timeout (e.g., `180s` visibility for `30s` Lambda timeout) across `3` attempts before DLQ routing. |
| **DLQ Replay & Alarms** | A CloudWatch Alarm on `edudrishti-matching-dlq` (`ApproximateNumberOfMessagesVisible > 0`) alerts operators. After root-cause resolution, **SQS DLQ Redrive** replays quarantined messages back to `edudrishti-matching-queue` safely because writes are idempotent. |
| **Stale Recommendation Revalidation** | Because `matching_results` becomes eventually consistent under async scoring, `POST /api/v1/peer/matches` continues to run synchronous transactional revalidation (`FOR UPDATE` / `FOR SHARE`, `evaluateCandidateMatchForOpportunity`, capacity and block checks) and rejects stale candidates with `409 STALE_RECOMMENDATION` or `409 CONFLICTING_ACTIVE_MATCH`. |
| **Frontend Polling While Async Settles** | After publishing (`confirmed: true`), the SPA renders the created opportunity immediately and polls `GET /api/v1/learning-opportunities/:id/recommendations` with bounded backoff (e.g., `2s -> 4s -> 8s` up to `30s`) while `calculated_at` catches up, alongside the existing `30,000 ms` notification poll in `AppContext.tsx` for incoming match requests. |
