import { Router } from "express";
import { z } from "zod";
import { UserRole } from "@medicore/shared-types";
import { aiApprovalDecisionSchema, aiChatRequestSchema, uuidParamSchema } from "@medicore/validation";
import { env } from "../../config/env.js";
import type { ApiContext } from "../../types/context.js";
import type { AuthenticatedRequest } from "../../middleware/auth.js";
import { validateBody, validateParams } from "../../middleware/validate.js";
import { AppError } from "../../middleware/errorHandler.js";
import { sendSuccess } from "../../lib/response.js";
import { recordAuditEvent } from "../audit-logs/audit.service.js";
import { executeHitlToolInDb, verifyInternalSignature } from "./hitlExecutor.js";

const internalExecuteSchema = z.object({
  approvalId: z.string().min(1),
  actorUserId: z.string().min(1),
  actorRole: z.nativeEnum(UserRole),
  patientProfileId: z.string().uuid().nullable().optional(),
  toolName: z.string().min(1),
  toolArgs: z.record(z.unknown())
});

export interface AiServiceTransport {
  chat(authHeader: string, body: unknown): Promise<{ status: number; json: Record<string, unknown> }>;
  resolveApproval(
    authHeader: string,
    approvalId: string,
    body: { decision: "APPROVED" | "REJECTED"; comment?: string; executionResult?: Record<string, unknown> }
  ): Promise<{ status: number; json: Record<string, unknown> }>;
}

export function createDefaultAiServiceTransport(): AiServiceTransport {
  return {
    async chat(authHeader, body) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15_000);
      try {
        const res = await fetch(`${env.ANALYTICS_URL}/api/v1/ai/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: authHeader },
          body: JSON.stringify(body),
          signal: controller.signal
        });
        const json = (await res.json()) as Record<string, unknown>;
        return { status: res.status, json };
      } finally {
        clearTimeout(timeout);
      }
    },
    async resolveApproval(authHeader, approvalId, body) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15_000);
      try {
        const res = await fetch(`${env.ANALYTICS_URL}/api/v1/ai/approvals/${approvalId}/resolve`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: authHeader },
          body: JSON.stringify(body),
          signal: controller.signal
        });
        const json = (await res.json()) as Record<string, unknown>;
        return { status: res.status, json };
      } finally {
        clearTimeout(timeout);
      }
    }
  };
}

export function createAiGatewayRouter(
  ctx: ApiContext,
  transport: AiServiceTransport = createDefaultAiServiceTransport()
): Router {
  const router = Router();

  router.post(
    "/chat",
    ctx.authenticate,
    validateBody(aiChatRequestSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const upstream = await transport.chat(req.headers.authorization!, req.body);
        if (upstream.status >= 400) {
          throw new AppError(
            upstream.status,
            "AI_SERVICE_ERROR",
            JSON.stringify(upstream.json.detail ?? upstream.json)
          );
        }

        await recordAuditEvent(ctx.prisma, {
          actorId: req.user!.userId,
          actorRole: req.user!.role,
          action: "AI_CHAT_REQUESTED",
          resourceType: "AiConversation",
          outcome: "SUCCESS",
          ipAddress: req.ip,
          correlationId: req.headers["x-correlation-id"] as string | undefined
        });
        sendSuccess(req, res, upstream.json.data);
      } catch (err) {
        if (err instanceof AppError) {
          next(err);
          return;
        }
        sendSuccess(req, res, {
          degraded: true,
          reply: "AI service is temporarily unavailable; core MediCore workflows remain operational.",
          diagnosticGenerationAllowed: false
        });
      }
    }
  );

  router.post(
    "/approvals/:id/decision",
    ctx.authenticate,
    validateParams(uuidParamSchema),
    validateBody(aiApprovalDecisionSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const { id } = req.params as { id: string };
        const body = req.body as z.infer<typeof aiApprovalDecisionSchema>;

        const upstream = await transport.resolveApproval(req.headers.authorization!, id, body);
        if (upstream.status >= 400) {
          throw new AppError(
            upstream.status,
            "AI_APPROVAL_ERROR",
            JSON.stringify(upstream.json.detail ?? upstream.json)
          );
        }

        const resolvedApproval = upstream.json.data as Record<string, unknown>;
        let executionResult = resolvedApproval.execution_result as Record<string, unknown> | undefined;

        if (
          body.decision === "APPROVED" &&
          (!executionResult || executionResult.persisted !== true)
        ) {
          const toolName = String(resolvedApproval.tool_name ?? "");
          const toolArgs = (resolvedApproval.tool_args as Record<string, unknown> | undefined) ?? {};
          executionResult = await executeHitlToolInDb(ctx, req.user!, toolName, toolArgs, {
            ipAddress: req.ip,
            correlationId: req.headers["x-correlation-id"] as string | undefined
          });
        }

        await recordAuditEvent(ctx.prisma, {
          actorId: req.user!.userId,
          actorRole: req.user!.role,
          action: `AI_TOOL_APPROVAL_${body.decision}`,
          resourceType: "AiToolApproval",
          resourceId: id,
          outcome: "SUCCESS",
          ipAddress: req.ip,
          correlationId: req.headers["x-correlation-id"] as string | undefined
        });

        sendSuccess(req, res, {
          ...resolvedApproval,
          execution_result: executionResult ?? resolvedApproval.execution_result
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/internal/execute-tool",
    validateBody(internalExecuteSchema),
    async (req, res, next) => {
      try {
        const rawBody = JSON.stringify(req.body);
        const signature = req.headers["x-internal-signature"] as string | undefined;
        if (!verifyInternalSignature(signature, rawBody, env.INTERNAL_SERVICE_SECRET)) {
          throw new AppError(401, "INVALID_INTERNAL_SIGNATURE", "Missing or invalid service signature");
        }

        const body = req.body as z.infer<typeof internalExecuteSchema>;
        const result = await executeHitlToolInDb(
          ctx,
          {
            userId: body.actorUserId,
            role: body.actorRole,
            patientProfileId: body.patientProfileId ?? null
          },
          body.toolName,
          body.toolArgs,
          {
            ipAddress: req.ip,
            correlationId: req.headers["x-correlation-id"] as string | undefined
          }
        );

        sendSuccess(req, res, { approvalId: body.approvalId, ...result }, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
