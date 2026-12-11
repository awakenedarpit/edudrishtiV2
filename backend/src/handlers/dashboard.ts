import { QueryCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { requireAuth, requirePermission, requireRole } from '../lib/authMiddleware';
import { docClient, ENV } from '../lib/awsClients';
import { notFound, ok, serverError } from '../lib/http';
import type {
  AuditLogRecord,
  AuthorizedEvent,
  BranchRecord,
  PYQRecord,
  StudyGroupRecord,
  StudyResourceRecord,
  SubjectRecord,
  UserRecord,
} from '../types';

async function getRecentAuditLogs(limit = 25): Promise<AuditLogRecord[]> {
  const res = await docClient.send(
    new QueryCommand({
      TableName: ENV.auditTable,
      KeyConditionExpression: 'logBucket = :bucket',
      ExpressionAttributeValues: { ':bucket': 'AUDIT' },
      ScanIndexForward: false,
      Limit: limit,
    })
  );
  return (res.Items || []) as AuditLogRecord[];
}

export async function handler(
  event: AuthorizedEvent
): Promise<APIGatewayProxyStructuredResultV2> {
  try {
    const authResult = await requireAuth(event);
    if (!authResult.ok) return authResult.response;
    const { auth } = authResult;

    const method = event.requestContext.http.method.toUpperCase();
    const path = event.rawPath || event.requestContext.http.path;

    if (method === 'GET' && path.endsWith('/admin/audit-logs')) {
      const permErr = requirePermission(auth, 'view_audit_logs');
      if (permErr) return permErr;

      const limit = Math.min(
        100,
        Math.max(1, Number(event.queryStringParameters?.limit) || 50)
      );
      const logs = await getRecentAuditLogs(limit);
      return ok({ auditLogs: logs, count: logs.length });
    }

    if (method === 'GET' && path.endsWith('/dashboard/admin')) {
      const roleErr = requireRole(auth, ['ADMIN', 'SUPER_ADMIN']);
      if (roleErr) return roleErr;

      const [
        usersRes,
        branchesRes,
        semestersRes,
        subjectsRes,
        pyqsRes,
        resourcesRes,
        groupsRes,
        tutorsRes,
        recentLogs,
      ] = await Promise.all([
        docClient.send(new ScanCommand({ TableName: ENV.usersTable })),
        docClient.send(
          new QueryCommand({
            TableName: ENV.academicsTable,
            KeyConditionExpression: 'entityType = :et',
            ExpressionAttributeValues: { ':et': 'BRANCH' },
          })
        ),
        docClient.send(
          new QueryCommand({
            TableName: ENV.academicsTable,
            KeyConditionExpression: 'entityType = :et',
            ExpressionAttributeValues: { ':et': 'SEMESTER' },
          })
        ),
        docClient.send(
          new QueryCommand({
            TableName: ENV.academicsTable,
            KeyConditionExpression: 'entityType = :et',
            ExpressionAttributeValues: { ':et': 'SUBJECT' },
          })
        ),
        docClient.send(new ScanCommand({ TableName: ENV.pyqsTable })),
        docClient.send(new ScanCommand({ TableName: ENV.resourcesTable })),
        docClient.send(
          new QueryCommand({
            TableName: ENV.collaborationTable,
            KeyConditionExpression: 'itemType = :it',
            ExpressionAttributeValues: { ':it': 'GROUP' },
          })
        ),
        docClient.send(
          new QueryCommand({
            TableName: ENV.collaborationTable,
            KeyConditionExpression: 'itemType = :it',
            ExpressionAttributeValues: { ':it': 'TUTOR' },
          })
        ),
        getRecentAuditLogs(20),
      ]);

      const users = (usersRes.Items || []) as UserRecord[];
      const students = users.filter((u) => u.role === 'STUDENT');
      const admins = users.filter((u) => u.role === 'ADMIN' || u.role === 'SUPER_ADMIN');
      const pyqs = ((pyqsRes.Items || []) as PYQRecord[]).sort((a, b) =>
        b.uploadDate.localeCompare(a.uploadDate)
      );
      const resources = ((resourcesRes.Items || []) as StudyResourceRecord[]).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      );

      return ok({
        counts: {
          totalStudents: students.length,
          activeStudents: students.filter((s) => s.status === 'ACTIVE').length,
          totalAdmins: admins.length,
          activeAdmins: admins.filter((a) => a.status === 'ACTIVE').length,
          totalBranches: (branchesRes.Items || []).length,
          totalSemesters: (semestersRes.Items || []).length,
          totalSubjects: (subjectsRes.Items || []).length,
          totalPyqs: pyqs.length,
          totalResources: resources.length,
          totalGroups: (groupsRes.Items || []).length,
          totalTutors: (tutorsRes.Items || []).length,
        },
        recentPyqs: pyqs.slice(0, 6),
        recentResources: resources.slice(0, 6),
        recentAuditLogs: recentLogs,
      });
    }

    if (method === 'GET' && path.endsWith('/dashboard/student')) {
      const studentBranch = (auth.user.branch || '').toLowerCase();
      const studentSem = auth.user.semester;

      const [branchesRes, subjectsRes, pyqsRes, resourcesRes, groupsRes] = await Promise.all([
        docClient.send(
          new QueryCommand({
            TableName: ENV.academicsTable,
            KeyConditionExpression: 'entityType = :et',
            ExpressionAttributeValues: { ':et': 'BRANCH' },
          })
        ),
        docClient.send(
          new QueryCommand({
            TableName: ENV.academicsTable,
            KeyConditionExpression: 'entityType = :et',
            ExpressionAttributeValues: { ':et': 'SUBJECT' },
          })
        ),
        docClient.send(new ScanCommand({ TableName: ENV.pyqsTable })),
        docClient.send(new ScanCommand({ TableName: ENV.resourcesTable })),
        docClient.send(
          new QueryCommand({
            TableName: ENV.collaborationTable,
            KeyConditionExpression: 'itemType = :it',
            ExpressionAttributeValues: { ':it': 'GROUP' },
          })
        ),
      ]);

      const branches = (branchesRes.Items || []) as BranchRecord[];
      const allSubjects = (subjectsRes.Items || []) as SubjectRecord[];
      const allPyqs = (pyqsRes.Items || []) as PYQRecord[];
      const allResources = (resourcesRes.Items || []) as StudyResourceRecord[];
      const allGroups = (groupsRes.Items || []) as StudyGroupRecord[];

      const matchesAcademicContext = (branchNameOrId?: string, sem?: number): boolean => {
        if (!studentBranch && !studentSem) return true;
        const branchMatch =
          !studentBranch ||
          !branchNameOrId ||
          branchNameOrId.toLowerCase() === studentBranch;
        const semMatch = !studentSem || !sem || sem === studentSem;
        return branchMatch && semMatch;
      };

      const subjects = allSubjects.filter((s) =>
        matchesAcademicContext(s.branchCode || s.branchName, s.semesterNumber)
      );
      const pyqs = allPyqs
        .filter((p) => matchesAcademicContext(p.branch, p.semester))
        .sort((a, b) => b.uploadDate.localeCompare(a.uploadDate));
      const resources = allResources
        .filter((r) => matchesAcademicContext(r.branch, r.semester))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const groups = allGroups.filter(
        (g) =>
          g.memberIds.includes(auth.user.userId) ||
          matchesAcademicContext(g.branch, g.semester)
      );

      return ok({
        student: {
          userId: auth.user.userId,
          name: auth.user.name,
          memberId: auth.user.memberId,
          branch: auth.user.branch,
          semester: auth.user.semester,
          academicYear: auth.user.academicYear,
        },
        counts: {
          subjectsCount: subjects.length,
          pyqsCount: pyqs.length,
          resourcesCount: resources.length,
          groupsCount: groups.length,
          activeBranchesCount: branches.filter((b) => b.isActive).length,
        },
        subjects,
        recentPyqs: pyqs.slice(0, 8),
        recentResources: resources.slice(0, 8),
        groups: groups.slice(0, 8),
      });
    }

    return notFound(`Route ${method} ${path} not found.`);
  } catch (err) {
    return serverError(err);
  }
}
