import { query } from '../db/pool';
import type { AuthenticatedUser } from '../middleware/auth';
import { listSubjects } from './academicsService';
import { listAuditLogs } from './adminService';
import { listGroups } from './groupsService';
import { listPyqs, listResources } from './vaultService';

export async function getAdminDashboard() {
  const [countsRes, recentPyqs, recentResources, recentAuditLogsResult] =
    await Promise.all([
      query<{
        total_students: string;
        active_students: string;
        total_admins: string;
        active_admins: string;
        total_branches: string;
        total_semesters: string;
        total_subjects: string;
        total_pyqs: string;
        total_resources: string;
        total_notes_pool: string;
        total_groups: string;
        total_tutors: string;
      }>(
        `SELECT
           (SELECT COUNT(*) FROM users WHERE role = 'STUDENT')::TEXT AS total_students,
           (SELECT COUNT(*) FROM users WHERE role = 'STUDENT' AND status = 'ACTIVE')::TEXT AS active_students,
           (SELECT COUNT(*) FROM users WHERE role IN ('ADMIN', 'SUPER_ADMIN'))::TEXT AS total_admins,
           (SELECT COUNT(*) FROM users WHERE role IN ('ADMIN', 'SUPER_ADMIN') AND status = 'ACTIVE')::TEXT AS active_admins,
           (SELECT COUNT(*) FROM branches)::TEXT AS total_branches,
           (SELECT COUNT(*) FROM semesters)::TEXT AS total_semesters,
           (SELECT COUNT(*) FROM subjects)::TEXT AS total_subjects,
           (SELECT COUNT(*) FROM pyq_metadata)::TEXT AS total_pyqs,
           (SELECT COUNT(*) FROM study_resource_metadata)::TEXT AS total_resources,
           (SELECT COUNT(*) FROM notes_pool_items)::TEXT AS total_notes_pool,
           (SELECT COUNT(*) FROM study_groups)::TEXT AS total_groups,
           (SELECT COUNT(*) FROM peer_learning_profiles)::TEXT AS total_tutors`
      ),
      listPyqs({}),
      listResources({}),
      listAuditLogs({ limit: 20, offset: 0 }),
    ]);

  const c = countsRes.rows[0];
  return {
    counts: {
      totalStudents: Number.parseInt(c?.total_students || '0', 10),
      activeStudents: Number.parseInt(c?.active_students || '0', 10),
      totalAdmins: Number.parseInt(c?.total_admins || '0', 10),
      activeAdmins: Number.parseInt(c?.active_admins || '0', 10),
      totalBranches: Number.parseInt(c?.total_branches || '0', 10),
      totalSemesters: Number.parseInt(c?.total_semesters || '0', 10),
      totalSubjects: Number.parseInt(c?.total_subjects || '0', 10),
      totalPyqs: Number.parseInt(c?.total_pyqs || '0', 10),
      totalResources: Number.parseInt(c?.total_resources || '0', 10),
      totalNotesPool: Number.parseInt(c?.total_notes_pool || '0', 10),
      totalGroups: Number.parseInt(c?.total_groups || '0', 10),
      totalTutors: Number.parseInt(c?.total_tutors || '0', 10),
    },
    recentPyqs: recentPyqs.slice(0, 6),
    recentResources: recentResources.slice(0, 6),
    recentAuditLogs: recentAuditLogsResult.logs,
  };
}

export async function getStudentDashboard(actor: AuthenticatedUser) {
  const [subjects, recentPyqs, recentResources, groups, unreadRes] =
    await Promise.all([
      listSubjects({
        branchId: actor.branch,
        semesterNumber: actor.semester,
      }),
      listPyqs({
        branch: actor.branch,
        semester: actor.semester,
      }),
      listResources({
        branch: actor.branch,
        semester: actor.semester,
      }),
      listGroups(
        {
          branch: actor.branch,
          status: 'ACTIVE',
        },
        actor.id
      ),
      query<{ count: string }>(
        'SELECT COUNT(*)::TEXT AS count FROM notifications WHERE user_id = $1 AND is_read = FALSE',
        [actor.id]
      ),
    ]);

  return {
    subjects,
    recentPyqs: recentPyqs.slice(0, 6),
    recentResources: recentResources.slice(0, 6),
    groups: groups.slice(0, 6),
    unreadNotifications: Number.parseInt(unreadRes.rows[0]?.count || '0', 10),
  };
}
