import crypto from "node:crypto";
import type { PrismaClient } from "@prisma/client";

type Row = Record<string, unknown>;

function toComparable(v: unknown): number | string {
  if (v instanceof Date) return v.getTime();
  if (typeof v === "number" || typeof v === "string") return v;
  return String(v ?? "");
}

function matchesWhere(row: Row, where: Row | undefined): boolean {
  if (!where) return true;
  for (const [key, cond] of Object.entries(where)) {
    if (cond === undefined) continue;
    if (key === "OR" && Array.isArray(cond)) {
      if (!cond.some((sub) => matchesWhere(row, sub as Row))) return false;
      continue;
    }
    if (key === "AND" && Array.isArray(cond)) {
      if (!cond.every((sub) => matchesWhere(row, sub as Row))) return false;
      continue;
    }
    const val = row[key];
    if (cond !== null && typeof cond === "object" && !(cond instanceof Date)) {
      const c = cond as Record<string, unknown>;
      if ("not" in c && val === c.not) return false;
      if ("notIn" in c && Array.isArray(c.notIn) && c.notIn.includes(val)) return false;
      if ("in" in c && Array.isArray(c.in) && !c.in.includes(val)) return false;
      if ("lt" in c && !(toComparable(val) < toComparable(c.lt))) return false;
      if ("gt" in c && !(toComparable(val) > toComparable(c.gt))) return false;
      if ("gte" in c && !(toComparable(val) >= toComparable(c.gte))) return false;
      if ("lte" in c && !(toComparable(val) <= toComparable(c.lte))) return false;
      if ("contains" in c) {
        const str = String(val ?? "").toLowerCase();
        if (!str.includes(String(c.contains).toLowerCase())) return false;
      }
      if ("some" in c) {
        return true;
      }
      continue;
    }
    if ((val ?? null) !== (cond ?? null)) return false;
  }
  return true;
}

function createTable(initial: Row[] = [], defaults: () => Row = () => ({})) {
  const rows: Row[] = [...initial];

  const makeApi = (enrich?: (row: Row, include?: Row) => Row) => ({
    rows,
    async findUnique({ where, include }: { where: Row; include?: Row }) {
      const found = rows.find((r) => {
        const composite = where.localResource_localId as
          | { localResource: unknown; localId: unknown }
          | undefined;
        if (composite) {
          return (
            r.localResource === composite.localResource &&
            r.localId === composite.localId
          );
        }
        return matchesWhere(r, where);
      });
      if (!found) return null;
      return enrich ? enrich({ ...found }, include) : { ...found };
    },
    async findFirst({ where, include }: { where?: Row; include?: Row } = {}) {
      const found = rows.find((r) => matchesWhere(r, where));
      if (!found) return null;
      return enrich ? enrich({ ...found }, include) : { ...found };
    },
    async findMany({
      where,
      include,
      skip = 0,
      take
    }: { where?: Row; include?: Row; skip?: number; take?: number } = {}) {
      const filtered = rows.filter((r) => matchesWhere(r, where));
      const sliced = take !== undefined ? filtered.slice(skip, skip + take) : filtered.slice(skip);
      return sliced.map((r) => (enrich ? enrich({ ...r }, include) : { ...r }));
    },
    async count({ where }: { where?: Row } = {}) {
      return rows.filter((r) => matchesWhere(r, where)).length;
    },
    async create({ data, include }: { data: Row; include?: Row }) {
      const now = new Date();
      const row: Row = {
        id: data.id ?? crypto.randomUUID(),
        createdAt: now,
        updatedAt: now,
        ...defaults(),
        ...data
      };
      rows.push(row);
      return enrich ? enrich({ ...row }, include) : { ...row };
    },
    async update({ where, data, include }: { where: Row; data: Row; include?: Row }) {
      const idx = rows.findIndex((r) => matchesWhere(r, where));
      if (idx === -1) throw new Error("Record not found");
      rows[idx] = { ...rows[idx], ...data, updatedAt: new Date() };
      return enrich ? enrich({ ...rows[idx] }, include) : { ...rows[idx] };
    },
    async updateMany({ where, data }: { where?: Row; data: Row }) {
      let count = 0;
      for (let i = 0; i < rows.length; i++) {
        if (matchesWhere(rows[i]!, where)) {
          rows[i] = { ...rows[i], ...data, updatedAt: new Date() };
          count++;
        }
      }
      return { count };
    },
    async upsert({
      where,
      update,
      create
    }: {
      where: Row;
      update: Row;
      create: Row;
    }) {
      const existing = await this.findUnique({ where });
      if (existing) {
        return this.update({ where: { id: existing.id }, data: update });
      }
      return this.create({ data: create });
    }
  });

  return makeApi;
}

export function createMockPrisma(): PrismaClient {
  const tables: Record<string, ReturnType<ReturnType<typeof createTable>>> = {};

  const enrichUser = (row: Row, include?: Row) => {
    if (!include) return row;
    if (include.patientProfile) {
      row.patientProfile = tables.patient!.rows.find((p) => p.userId === row.id) ?? null;
    }
    if (include.staffProfile) {
      row.staffProfile = tables.staffProfile!.rows.find((s) => s.userId === row.id) ?? null;
    }
    return row;
  };

  const enrichRefreshToken = (row: Row, include?: Row) => {
    if (!include?.user) return row;
    const u = tables.user!.rows.find((usr) => usr.id === row.userId);
    const nestedInclude = (include.user as { include?: Row }).include;
    row.user = u ? enrichUser({ ...u }, nestedInclude) : null;
    return row;
  };

  const enrichEncounter = (row: Row, include?: Row) => {
    if (!include) return row;
    if (include.diagnoses) {
      row.diagnoses = tables.diagnosis!.rows.filter((d) => d.encounterId === row.id);
    }
    if (include.prescriptions) {
      row.prescriptions = tables.prescription!.rows.filter((p) => p.encounterId === row.id);
    }
    if (include.labOrders) {
      row.labOrders = tables.labOrder!.rows.filter((l) => l.encounterId === row.id);
    }
    return row;
  };

  const enrichLabOrder = (row: Row, include?: Row) => {
    if (!include) return row;
    if (include.results) {
      row.results = tables.labResult!.rows.filter((r) => r.labOrderId === row.id);
    }
    if (include.patient) {
      row.patient = tables.patient!.rows.find((p) => p.id === row.patientId) ?? null;
    }
    return row;
  };

  const enrichInvoice = (row: Row, include?: Row) => {
    if (!include) return row;
    if (include.items) {
      row.items = tables.invoiceItem!.rows.filter((i) => i.invoiceId === row.id);
    }
    if (include.payments) {
      row.payments = tables.payment!.rows.filter((p) => p.invoiceId === row.id);
    }
    return row;
  };

  tables.user = createTable([], () => ({ failedLoginAttempts: 0, isActive: true }))(enrichUser);
  tables.refreshToken = createTable()(enrichRefreshToken);
  tables.department = createTable([], () => ({ isActive: true }))();
  tables.staffProfile = createTable([], () => ({ isAvailable: true }))();
  tables.patient = createTable([], () => ({ isSynthetic: true }))();
  tables.doctorSchedule = createTable([], () => ({ isBlocked: false }))();
  tables.appointment = createTable()();
  tables.clinicalEncounter = createTable()(enrichEncounter);
  tables.diagnosis = createTable()();
  tables.prescription = createTable()();
  tables.labOrder = createTable()(enrichLabOrder);
  tables.labResult = createTable()();
  tables.invoiceItem = createTable()();
  tables.payment = createTable()();
  tables.invoice = createTable()(enrichInvoice);
  tables.consent = createTable([], () => ({ grantedAt: new Date() }))();
  tables.auditLog = createTable()();
  tables.fhirMapping = createTable([], () => ({ lastSyncedAt: new Date() }))();
  tables.notification = createTable()();
  tables.incident = createTable()();

  const baseInvoiceCreate = tables.invoice.create.bind(tables.invoice);
  tables.invoice.create = async ({ data, include }: { data: Row; include?: Row }) => {
    const { items, ...rest } = data;
    const created = await baseInvoiceCreate({ data: rest });
    const itemCreates = (items as { create?: Row[] } | undefined)?.create;
    if (Array.isArray(itemCreates)) {
      for (const item of itemCreates) {
        await tables.invoiceItem!.create({ data: { ...item, invoiceId: created.id } });
      }
    }
    return enrichInvoice({ ...created }, include);
  };

  const client: Record<string, unknown> = {
    ...tables,
    async $transaction<T>(fn: (tx: Record<string, unknown>) => Promise<T>): Promise<T> {
      return fn(client);
    }
  };

  return client as unknown as PrismaClient;
}
