import { Router } from 'express';
import * as academicsController from '../controllers/academicsController';
import { requireAuth, requirePermission } from '../middleware/auth';
import {
  validate,
  validateBody,
  validateParams,
  validateQuery,
} from '../middleware/validate';
import {
  createAcademicYearSchema,
  createBranchSchema,
  createSemesterSchema,
  createSubjectSchema,
  idParamSchema,
  listSubjectsQuerySchema,
  updateAcademicYearSchema,
  updateBranchSchema,
  updateSemesterSchema,
  updateSubjectSchema,
} from '../validators/academics';

const router = Router();

router.use(requireAuth);

// Academic Years
router.get('/years', academicsController.getAcademicYears);
router.post(
  '/years',
  requirePermission('manage_academics'),
  validateBody(createAcademicYearSchema),
  academicsController.postAcademicYear
);
router.patch(
  '/years/:id',
  requirePermission('manage_academics'),
  validate({ params: idParamSchema, body: updateAcademicYearSchema }),
  academicsController.patchAcademicYear
);
router.delete(
  '/years/:id',
  requirePermission('manage_academics'),
  validateParams(idParamSchema),
  academicsController.deleteAcademicYear
);

// Branches
router.get('/branches', academicsController.getBranches);
router.post(
  '/branches',
  requirePermission('manage_academics'),
  validateBody(createBranchSchema),
  academicsController.postBranch
);
router.patch(
  '/branches/:id',
  requirePermission('manage_academics'),
  validate({ params: idParamSchema, body: updateBranchSchema }),
  academicsController.patchBranch
);
router.delete(
  '/branches/:id',
  requirePermission('manage_academics'),
  validateParams(idParamSchema),
  academicsController.deleteBranch
);

// Semesters
router.get('/semesters', academicsController.getSemesters);
router.post(
  '/semesters',
  requirePermission('manage_academics'),
  validateBody(createSemesterSchema),
  academicsController.postSemester
);
router.patch(
  '/semesters/:id',
  requirePermission('manage_academics'),
  validate({ params: idParamSchema, body: updateSemesterSchema }),
  academicsController.patchSemester
);
router.delete(
  '/semesters/:id',
  requirePermission('manage_academics'),
  validateParams(idParamSchema),
  academicsController.deleteSemester
);

// Subjects
router.get(
  '/subjects',
  validateQuery(listSubjectsQuerySchema),
  academicsController.getSubjects
);
router.get(
  '/subjects/:id',
  validateParams(idParamSchema),
  academicsController.getSubjectById
);
router.post(
  '/subjects',
  requirePermission('manage_academics'),
  validateBody(createSubjectSchema),
  academicsController.postSubject
);
router.put(
  '/subjects/:id',
  requirePermission('manage_academics'),
  validate({ params: idParamSchema, body: updateSubjectSchema }),
  academicsController.patchSubject
);
router.patch(
  '/subjects/:id',
  requirePermission('manage_academics'),
  validate({ params: idParamSchema, body: updateSubjectSchema }),
  academicsController.patchSubject
);
router.delete(
  '/subjects/:id',
  requirePermission('manage_academics'),
  validateParams(idParamSchema),
  academicsController.deleteSubject
);

export default router;
