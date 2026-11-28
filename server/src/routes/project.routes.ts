import integrationWebhookRoutes from './integration-webhook.routes';
import { Router } from 'express';
import integrationManagementRoutes from './integration-management.routes';
import { requireAuth, requireProject, requireRole } from '../middleware/auth.middleware';
import { validate } from '../middleware/validate.middleware';
import { idParamsSchema, objectIdSchema } from '../validators/common';
import { z } from 'zod';
import { createProjectSchema, updateProjectSchema } from '../validators/project.validator';
import { createProjectHandler, deleteProjectHandler, listProjectsHandler, updateProjectHandler } from '../controllers/project.controller';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/pagination';
import { completeOnboarding, getOnboardingStatus } from '../services/onboarding.service';
import { recordAudit } from '../services/audit.service';
import { listSalesTeams, replaceSalesTeams } from '../services/sales-team.service';
import { isProjectManager } from '../utils/access';

const router = Router();
router.use(requireAuth);
router.use('/integrations', integrationManagementRoutes);
router.use('/integrations', integrationWebhookRoutes);
router.get('/', listProjectsHandler);
const teamUserId = objectIdSchema.transform(id => id.toLowerCase());
const teamsBody = z.object({
  version: z.number().int().nonnegative(),
  teams: z.array(z.object({
    id: teamUserId.optional(), name: z.string().trim().min(1).max(80),
    leadId: teamUserId, memberIds: z.array(teamUserId).max(200),
  })).max(30),
});
router.get('/sales-teams/access', requireProject, asyncHandler(async (req, res) => {
  const actor = req.user!;
  sendSuccess(res, {
    projectId: actor.projectId,
    canConfigure: isProjectManager(actor),
    canReview: isProjectManager(actor) || Boolean(actor.managedSalesUserIds?.length),
  });
}));
router.get('/sales-teams', requireProject, asyncHandler(async (req, res) => {
  sendSuccess(res, await listSalesTeams(req.user!));
}));
router.put('/sales-teams', requireProject, validate({ body: teamsBody }), asyncHandler(async (req, res) => {
  const result = await replaceSalesTeams(req.user!, req.body.version, req.body.teams);
  await recordAudit({
    actor: req.user, request: req, action: 'project.sales_teams.changed', targetType: 'project',
    targetId: req.user!.projectId, detail: { version: result.version, teamCount: result.teams.length },
  });
  sendSuccess(res, result);
}));
// Keep these before /:id so "onboarding" is not parsed as a project id.
router.get('/onboarding', requireProject, asyncHandler(async (req, res) => {
  sendSuccess(res, await getOnboardingStatus(req.user!.projectId!, req.user!));
}));
router.post('/onboarding/complete', requireProject, asyncHandler(async (req, res) => {
  const status = await completeOnboarding(req.user!.projectId!, req.user!);
  await recordAudit({
    actor: req.user, action: 'project.onboarding.completed', targetType: 'project',
    targetId: req.user!.projectId!, projectId: req.user!.projectId!, request: req,
  });
  sendSuccess(res, status);
}));
router.post('/', requireRole('admin'), validate({ body: createProjectSchema }), createProjectHandler);
router.put('/:id', requireRole('admin', 'project_admin'), validate({ params: idParamsSchema, body: updateProjectSchema }), updateProjectHandler);
router.delete('/:id', requireRole('admin'), validate({ params: idParamsSchema }), deleteProjectHandler);
export default router;
