import { Router } from "express";
import { pool, withTransaction } from "../db.js";
import { diffFields, writeAudit } from "../audit.js";
import { requireAuth, requirePasswordChanged, requireRole, type AuthUser } from "../auth.js";
import { asyncHandler } from "../http.js";
import { generateActDocument } from "../billingDocs.js";
import { DocumentError } from "../docgen.js";
import { fromCents, toCents } from "../money.js";
import { nextNumber } from "../numbering.js";
import { storagePath } from "../storage.js";
import { parseDate } from "../validation.js";

export const actsRouter = Router();
actsRouter.use(requireAuth, requirePasswordChanged);

const VIEW_ALL_ROLES = ["admin", "accountant", "director"];

const SELECT = `
  SELECT a.id, a.number, a.contract_id, ct.number AS contract_number,
         a.client_id, cl.name AS client_name, a.service_name,
         to_char(a.period_from, 'YYYY-MM-DD') AS period_from,
         to_char(a.period_to, 'YYYY-MM-DD') AS period_to,
         a.amount, a.status, a.cancel_reason, a.created_at,
         u.full_name AS created_by_name,
         ct.created_by AS contract_created_by, d.created_by AS deal_created_by,
         COALESCE((SELECT json_agg(json_build_object('id', dm.user_id))
                   FROM deal_managers dm WHERE dm.deal_id = ct.deal_id), '[]'::json) AS managers,
         doc.id AS doc_id, doc.version AS doc_version, doc.has_pdf AS doc_has_pdf,
         doc.created_at AS doc_created_at
  FROM acts a
  JOIN contracts ct ON ct.id = a.contract_id
  JOIN deals d ON d.id = ct.deal_id
  JOIN clients cl ON cl.id = a.client_id
  LEFT JOIN users u ON u.id = a.created_by
  LEFT JOIN LATERAL (
    SELECT g.id, g.version, g.pdf_name IS NOT NULL AS has_pdf, g.created_at
    FROM generated_documents g
    WHERE g.act_id = a.id
    ORDER BY g.version DESC LIMIT 1
  ) doc ON TRUE`;

// ---------- права доступа ----------

function isOwn(user: AuthUser, row: any): boolean {
  const managers: { id: number }[] = row.managers ?? [];
  return (
    row.contract_created_by === user.id ||
    row.deal_created_by === user.id ||
    managers.some((m) => m.id === user.id)
  );
}

function canView(user: AuthUser, row: any): boolean {
  return VIEW_ALL_ROLES.includes(user.role) || (user.role === "manager" && isOwn(user, row));
}

function canWork(user: AuthUser, row: any): boolean {
  return (
    user.role === "admin" ||
    user.role === "accountant" ||
    (user.role === "manager" && isOwn(user, row))
  );
}

function toDto(row: any, user: AuthUser) {
  const active = row.status === "active";
  return {
    id: row.id,
    number: row.number,
    contractId: row.contract_id,
    contractNumber: row.contract_number,
    clientId: row.client_id,
    clientName: row.client_name,
    serviceName: row.service_name,
    periodFrom: row.period_from,
    periodTo: row.period_to,
    amount: row.amount,
    status: row.status,
    cancelReason: row.cancel_reason,
    createdAt: row.created_at,
    createdByName: row.created_by_name,
    latestDocument: row.doc_id
      ? {
          id: row.doc_id,
          version: row.doc_version,
          hasPdf: row.doc_has_pdf,
          createdAt: row.doc_created_at,
        }
      : null,
    canWork: active && canWork(user, row),
    canCancel: active && (user.role === "admin" || user.role === "accountant"),
  };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

async function loadAct(id: number) {
  const result = await pool.query(`${SELECT} WHERE a.id = $1`, [id]);
  return result.rows[0];
}

actsRouter.get(
  "/documents/:docId/file",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const id = Number(req.params.docId);
    const format = req.query.format === "pdf" ? "pdf" : "docx";
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }
    const result = await pool.query(
      `SELECT act_id, number, version, docx_name, pdf_name
       FROM generated_documents WHERE id = $1 AND doc_kind = 'act'`,
      [id]
    );
    const doc = result.rows[0];
    const act = doc ? await loadAct(doc.act_id) : null;
    if (!doc || !act || !canView(user, act)) {
      res.status(404).json({ message: "Документ не найден" });
      return;
    }
    const storedName = format === "pdf" ? doc.pdf_name : doc.docx_name;
    if (!storedName) {
      res.status(404).json({ message: "PDF-версия этого документа не была сформирована" });
      return;
    }
    res.download(
      storagePath("documents", storedName),
      `Акт ${doc.number} (версия ${doc.version}).${format}`,
      (error) => {
        if (error && !res.headersSent) {
          res.status(404).json({ message: "Файл не найден на сервере" });
        }
      }
    );
  })
);

actsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    if (!VIEW_ALL_ROLES.includes(user.role) && user.role !== "manager") {
      res.json({ acts: [], total: 0 });
      return;
    }

    const where: string[] = [];
    const params: unknown[] = [];
    const add = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };

    if (user.role === "manager") {
      const p = add(user.id);
      where.push(
        `(ct.created_by = ${p} OR d.created_by = ${p} OR EXISTS (
           SELECT 1 FROM deal_managers dm WHERE dm.deal_id = ct.deal_id AND dm.user_id = ${p}))`
      );
    }

    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (q) {
      const like = `%${escapeLike(q)}%`;
      where.push(
        `(a.number ILIKE ${add(like)} OR cl.name ILIKE ${add(like)} OR ct.number ILIKE ${add(like)})`
      );
    }

    const status = req.query.status;
    if (status === "active" || status === "cancelled") where.push(`a.status = ${add(status)}`);

    for (const [param, column] of [
      ["contractId", "a.contract_id"],
      ["clientId", "a.client_id"],
    ] as const) {
      const value = Number(req.query[param]);
      if (req.query[param] && Number.isInteger(value)) {
        where.push(`${column} = ${add(value)}`);
      }
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const count = await pool.query(
      `SELECT count(*)::int AS total
       FROM acts a
       JOIN contracts ct ON ct.id = a.contract_id
       JOIN deals d ON d.id = ct.deal_id
       JOIN clients cl ON cl.id = a.client_id ${whereSql}`,
      params
    );

    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const rows = await pool.query(
      `${SELECT} ${whereSql} ORDER BY a.id DESC LIMIT ${add(limit)} OFFSET ${add(offset)}`,
      params
    );

    res.json({ acts: rows.rows.map((row) => toDto(row, user)), total: count.rows[0].total });
  })
);

actsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }
    const row = await loadAct(id);
    if (!row || !canView(user, row)) {
      res.status(404).json({ message: "Акт не найден" });
      return;
    }

    const charges = await pool.query(
      `SELECT ch.id, ch.kind, to_char(ch.period, 'YYYY-MM-DD') AS period, ch.amount
       FROM act_charges ac JOIN charges ch ON ch.id = ac.charge_id
       WHERE ac.act_id = $1 ORDER BY ch.charge_date, ch.id`,
      [id]
    );
    const docs = await pool.query(
      `SELECT g.id, g.version, g.pdf_name IS NOT NULL AS has_pdf, g.created_at,
              t.version AS template_version, u.full_name AS generated_by_name
       FROM generated_documents g
       JOIN document_templates t ON t.id = g.template_id
       LEFT JOIN users u ON u.id = g.generated_by
       WHERE g.act_id = $1 ORDER BY g.version DESC`,
      [id]
    );

    res.json({
      act: toDto(row, user),
      charges: charges.rows,
      documents: docs.rows.map((d) => ({
        id: d.id,
        version: d.version,
        hasPdf: d.has_pdf,
        createdAt: d.created_at,
        templateVersion: d.template_version,
        generatedByName: d.generated_by_name,
      })),
    });
  })
);

// Создание акта за период. Сумма считается из действующих начислений договора.
actsRouter.post(
  "/",
  requireRole("admin", "accountant", "manager"),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const contractId = Number(req.body?.contractId);
    if (!Number.isInteger(contractId) || contractId <= 0) {
      res.status(400).json({ message: "Выберите договор" });
      return;
    }

    const from = parseDate(req.body?.periodFrom, "Начало периода");
    if ("error" in from) {
      res.status(400).json({ message: from.error });
      return;
    }
    const to = parseDate(req.body?.periodTo, "Конец периода");
    if ("error" in to) {
      res.status(400).json({ message: to.error });
      return;
    }
    if (!from.value || !to.value) {
      res.status(400).json({ message: "Укажите период" });
      return;
    }
    if (to.value < from.value) {
      res.status(400).json({ message: "Конец периода раньше начала" });
      return;
    }

    const contractResult = await pool.query(
      `SELECT ct.id, ct.number, ct.client_id, ct.status, ct.service_name,
              ct.created_by AS contract_created_by, d.created_by AS deal_created_by,
              COALESCE((SELECT json_agg(json_build_object('id', dm.user_id))
                        FROM deal_managers dm WHERE dm.deal_id = ct.deal_id), '[]'::json) AS managers
       FROM contracts ct JOIN deals d ON d.id = ct.deal_id
       WHERE ct.id = $1`,
      [contractId]
    );
    const contract = contractResult.rows[0];
    if (!contract || !canWork(user, contract)) {
      res.status(404).json({ message: "Договор не найден" });
      return;
    }
    if (contract.status === "draft" || contract.status === "pending") {
      res.status(409).json({ message: "По этому договору ещё нет начислений" });
      return;
    }

    type Outcome = { error: { status: number; message: string } } | { id: number };

    const outcome = await withTransaction(async (db): Promise<Outcome> => {
      await db.query("SELECT id FROM contracts WHERE id = $1 FOR UPDATE", [contractId]);

      const charges = await db.query(
        `SELECT ch.id, ch.amount FROM charges ch
         WHERE ch.contract_id = $1 AND ch.status = 'active'
           AND ch.charge_date BETWEEN $2::date AND $3::date
         ORDER BY ch.charge_date, ch.id`,
        [contractId, from.value, to.value]
      );
      if (charges.rows.length === 0) {
        return {
          error: { status: 409, message: "В выбранном периоде у договора нет действующих начислений" },
        };
      }

      const ids: number[] = charges.rows.map((r: { id: number }) => r.id);
      const conflict = await db.query(
        `SELECT DISTINCT a.number
         FROM act_charges ac JOIN acts a ON a.id = ac.act_id
         WHERE ac.charge_id = ANY($1::int[]) AND a.status = 'active'`,
        [ids]
      );
      if (conflict.rows.length > 0) {
        const numbers = conflict.rows.map((r: { number: string }) => r.number).join(", ");
        return {
          error: {
            status: 409,
            message: `Начисления этого периода уже вошли в акт: ${numbers}. Отмените его или выберите другой период`,
          },
        };
      }

      let sum = 0n;
      for (const row of charges.rows) sum += toCents(row.amount);
      const amount = fromCents(sum);

      const number = await nextNumber(db, "act");
      const inserted = await db.query(
        `INSERT INTO acts (number, contract_id, client_id, service_name, period_from, period_to, amount, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [
          number,
          contractId,
          contract.client_id,
          contract.service_name,
          from.value,
          to.value,
          amount,
          user.id,
        ]
      );
      const id: number = inserted.rows[0].id;

      await db.query(
        "INSERT INTO act_charges (act_id, charge_id) SELECT $1, unnest($2::int[])",
        [id, ids]
      );

      await writeAudit(db, {
        user,
        action: "create",
        entityType: "act",
        entityId: id,
        entityLabel: `Акт ${number}`,
        changes: diffFields(
          {},
          {
            number,
            contractNumber: contract.number,
            periodFrom: from.value,
            periodTo: to.value,
            amount,
            chargesCount: ids.length,
          },
          ["number", "contractNumber", "periodFrom", "periodTo", "amount", "chargesCount"]
        ),
      });
      return { id };
    });

    if ("error" in outcome) {
      res.status(outcome.error.status).json({ message: outcome.error.message });
      return;
    }

    // Документ формируется сразу. Если не получилось, акт всё равно создан,
    // а файл можно сформировать позже кнопкой «Сформировать заново».
    let warning = "";
    try {
      const generated = await generateActDocument(outcome.id, user);
      warning = generated.warning;
    } catch (error) {
      console.error("Документ акта не сформирован:", error);
      warning =
        error instanceof DocumentError
          ? `Акт создан, но документ не сформирован: ${error.message}`
          : "Акт создан, но документ не сформирован. Попробуйте позже.";
    }

    res.status(201).json({ act: toDto(await loadAct(outcome.id), user), warning });
  })
);

actsRouter.post(
  "/:id/documents",
  requireRole("admin", "accountant", "manager"),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }
    const row = await loadAct(id);
    if (!row || !canView(user, row)) {
      res.status(404).json({ message: "Акт не найден" });
      return;
    }
    if (!canWork(user, row)) {
      res.status(403).json({ message: "Недостаточно прав" });
      return;
    }
    try {
      const result = await generateActDocument(id, user);
      res.status(201).json(result);
    } catch (error) {
      if (error instanceof DocumentError) {
        res.status(error.status).json({ message: error.message });
        return;
      }
      throw error;
    }
  })
);

// Отмена акта с причиной. Начисления освобождаются для нового акта.
actsRouter.post(
  "/:id/cancel",
  requireRole("admin", "accountant"),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const id = Number(req.params.id);
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";

    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }
    if (!reason) {
      res.status(400).json({ message: "Укажите причину отмены" });
      return;
    }
    if (reason.length > 1000) {
      res.status(400).json({ message: "Причина не длиннее 1000 символов" });
      return;
    }

    type Outcome = { error: { status: number; message: string } } | { ok: true };

    const outcome = await withTransaction(async (db): Promise<Outcome> => {
      const found = await db.query("SELECT number, status FROM acts WHERE id = $1 FOR UPDATE", [id]);
      const act = found.rows[0];
      if (!act) return { error: { status: 404, message: "Акт не найден" } };
      if (act.status === "cancelled") return { error: { status: 409, message: "Акт уже отменён" } };

      await db.query(
        `UPDATE acts SET status = 'cancelled', cancel_reason = $1, cancelled_by = $2, cancelled_at = now()
         WHERE id = $3`,
        [reason, user.id, id]
      );
      await writeAudit(db, {
        user,
        action: "cancel",
        entityType: "act",
        entityId: id,
        entityLabel: `Акт ${act.number}`,
        changes: {
          status: { from: "active", to: "cancelled" },
          decisionComment: { from: null, to: reason },
        },
      });
      return { ok: true };
    });

    if ("error" in outcome) {
      res.status(outcome.error.status).json({ message: outcome.error.message });
      return;
    }
    res.json({ act: toDto(await loadAct(id), user) });
  })
);