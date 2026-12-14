import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { InvoiceStatus, UserRole } from "@medicore/shared-types";
import {
  createInvoiceSchema,
  paginationQuerySchema,
  recordPaymentSchema,
  uuidParamSchema
} from "@medicore/validation";
import type { ApiContext } from "../../types/context.js";
import { type AuthenticatedRequest, requireRole } from "../../middleware/auth.js";
import { validateBody, validateParams, validateQuery } from "../../middleware/validate.js";
import { AppError } from "../../middleware/errorHandler.js";
import { sendPaginated, sendSuccess } from "../../lib/response.js";
import { recordAuditEvent } from "../audit-logs/audit.service.js";

export function createBillingRouter(ctx: ApiContext): Router {
  const router = Router();

  router.post(
    "/invoices",
    ctx.authenticate,
    requireRole(UserRole.BILLING_OFFICER, UserRole.HOSPITAL_ADMIN),
    validateBody(createInvoiceSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const body = req.body as z.infer<typeof createInvoiceSchema>;
        const encounter = await ctx.prisma.clinicalEncounter.findUnique({
          where: { id: body.encounterId }
        });
        if (!encounter) throw new AppError(404, "ENCOUNTER_NOT_FOUND", "Encounter not found");

        const subtotalCents = body.items.reduce(
          (sum, item) => sum + item.quantity * item.unitPriceCents,
          0
        );
        const taxCents = Math.round((subtotalCents * body.taxRateBasisPoints) / 10_000);
        const totalCents = subtotalCents + taxCents;
        const invoiceNumber = `INV-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

        const invoice = await ctx.prisma.invoice.create({
          data: {
            invoiceNumber,
            patientId: encounter.patientId,
            encounterId: encounter.id,
            status: InvoiceStatus.ISSUED,
            subtotalCents,
            taxCents,
            totalCents,
            balanceDueCents: totalCents,
            items: {
              create: body.items.map((item) => ({
                description: item.description,
                code: item.code ?? null,
                quantity: item.quantity,
                unitPriceCents: item.unitPriceCents,
                lineTotalCents: item.quantity * item.unitPriceCents
              }))
            }
          },
          include: { items: true }
        });

        await recordAuditEvent(ctx.prisma, {
          actorId: user.userId,
          actorRole: user.role,
          action: "INVOICE_ISSUED",
          resourceType: "Invoice",
          resourceId: invoice.id,
          outcome: "SUCCESS",
          ipAddress: req.ip,
          correlationId: req.headers["x-correlation-id"] as string | undefined,
          metadata: { invoiceNumber, totalCents }
        });

        sendSuccess(req, res, invoice, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/invoices",
    ctx.authenticate,
    requireRole(UserRole.PATIENT, UserRole.BILLING_OFFICER, UserRole.HOSPITAL_ADMIN),
    validateQuery(paginationQuerySchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const { page, limit } = req.query as unknown as z.infer<typeof paginationQuerySchema>;
        const where =
          user.role === UserRole.PATIENT ? { patientId: user.patientProfileId ?? "__none__" } : {};

        const [rows, total] = await Promise.all([
          ctx.prisma.invoice.findMany({
            where,
            include: { items: true, payments: true },
            orderBy: { issuedAt: "desc" },
            skip: (page - 1) * limit,
            take: limit
          }),
          ctx.prisma.invoice.count({ where })
        ]);
        sendPaginated(req, res, rows, { page, limit, total });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/invoices/:id",
    ctx.authenticate,
    requireRole(UserRole.PATIENT, UserRole.BILLING_OFFICER, UserRole.HOSPITAL_ADMIN),
    validateParams(uuidParamSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const { id } = req.params as { id: string };
        const invoice = await ctx.prisma.invoice.findUnique({
          where: { id },
          include: { items: true, payments: true }
        });
        if (!invoice) throw new AppError(404, "INVOICE_NOT_FOUND", "Invoice not found");
        if (user.role === UserRole.PATIENT && invoice.patientId !== user.patientProfileId) {
          throw new AppError(403, "IDOR_FORBIDDEN", "Patients may only view their own invoices");
        }
        sendSuccess(req, res, invoice);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/invoices/:id/payments",
    ctx.authenticate,
    requireRole(UserRole.BILLING_OFFICER),
    validateParams(uuidParamSchema),
    validateBody(recordPaymentSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const { id } = req.params as { id: string };
        const body = req.body as z.infer<typeof recordPaymentSchema>;

        const updated = await ctx.prisma.$transaction(async (tx) => {
          const invoice = await tx.invoice.findUnique({ where: { id } });
          if (!invoice) throw new AppError(404, "INVOICE_NOT_FOUND", "Invoice not found");
          if (invoice.status === InvoiceStatus.VOID) {
            throw new AppError(409, "INVOICE_VOIDED", "Cannot record payment on a voided invoice");
          }
          if (invoice.status === InvoiceStatus.PAID || invoice.balanceDueCents <= 0) {
            throw new AppError(409, "INVOICE_ALREADY_PAID", "Invoice is already paid in full");
          }
          if (body.amountCents > invoice.balanceDueCents) {
            throw new AppError(
              400,
              "OVERPAYMENT_REJECTED",
              `Payment (${body.amountCents}) exceeds remaining balance (${invoice.balanceDueCents})`
            );
          }

          const newBalance = invoice.balanceDueCents - body.amountCents;
          const nextStatus =
            newBalance === 0 ? InvoiceStatus.PAID : InvoiceStatus.PARTIALLY_PAID;

          const payment = await tx.payment.create({
            data: {
              invoiceId: id,
              recordedById: user.staffProfileId!,
              amountCents: body.amountCents,
              method: body.method,
              reference: body.reference
            }
          });

          const updatedInvoice = await tx.invoice.update({
            where: { id },
            data: {
              balanceDueCents: newBalance,
              status: nextStatus
            },
            include: { items: true, payments: true }
          });

          await recordAuditEvent(tx, {
            actorId: user.userId,
            actorRole: user.role,
            action: "PAYMENT_RECORDED",
            resourceType: "Invoice",
            resourceId: id,
            outcome: "SUCCESS",
            ipAddress: req.ip,
            correlationId: req.headers["x-correlation-id"] as string | undefined,
            metadata: { paymentId: payment.id, amountCents: body.amountCents, nextStatus }
          });

          return updatedInvoice;
        });

        sendSuccess(req, res, updated, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/invoices/:id/void",
    ctx.authenticate,
    requireRole(UserRole.BILLING_OFFICER, UserRole.HOSPITAL_ADMIN),
    validateParams(uuidParamSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const { id } = req.params as { id: string };
        const invoice = await ctx.prisma.invoice.findUnique({ where: { id } });
        if (!invoice) throw new AppError(404, "INVOICE_NOT_FOUND", "Invoice not found");
        if (invoice.status === InvoiceStatus.PAID || invoice.status === InvoiceStatus.PARTIALLY_PAID) {
          throw new AppError(409, "CANNOT_VOID_PAID_INVOICE", "Cannot void an invoice with recorded payments");
        }
        if (invoice.status === InvoiceStatus.VOID) {
          throw new AppError(409, "ALREADY_VOID", "Invoice is already voided");
        }

        const voided = await ctx.prisma.invoice.update({
          where: { id },
          data: { status: InvoiceStatus.VOID, voidedAt: new Date(), balanceDueCents: 0 }
        });

        await recordAuditEvent(ctx.prisma, {
          actorId: user.userId,
          actorRole: user.role,
          action: "INVOICE_VOIDED",
          resourceType: "Invoice",
          resourceId: id,
          outcome: "SUCCESS",
          ipAddress: req.ip,
          correlationId: req.headers["x-correlation-id"] as string | undefined
        });

        sendSuccess(req, res, voided);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
