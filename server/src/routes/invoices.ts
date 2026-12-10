import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requirePasswordChanged, requireRole } from "../auth.js";
import { asyncHandler } from "../http.js";
import { generateInvoiceDocument } from "../billingDocs.js";
import { DocumentError } from "../docgen.js";
import { storagePath } from "../storage.js";

export const invoicesRouter = Router();
invoicesRouter.use(requireAuth, requirePasswordChanged);

const SELECT = `
  SELECT i.id, i.number, i.charge_id, i.contract_id, ct.number AS contract_number,
         i.client_id, cl.name AS client_name, i.amount,
         to_char(i.issue_date, 'YYYY-MM-DD') AS issue_date,
         to_char(i.due_date, 'YYYY-MM-DD') AS due_date,
         ch.status AS charge_status,
         doc.id AS doc_id, doc.version AS doc_version, doc.has_pdf AS doc_has_pdf,
         doc.created_at AS doc_created_at
  FROM invoices i
  JOIN charges ch ON ch.id = i.charge_id
  JOIN contracts ct ON ct.id = i.contract_id
  JOIN clients cl ON cl.id = i.client_id
  LEFT JOIN LATERAL (
    SELECT g.id, g.version, g.pdf_name IS NOT NULL AS has_pdf, g.created_at
    FROM generated_documents g
    WHERE g.invoice_id = i.id
    ORDER BY g.version DESC LIMIT 1
  ) doc ON TRUE`;

function toDto(row: any) {
  return {
    id: row.id,
    number: row.number,
    chargeId: row.charge_id,
    contractId: row.contract_id,
    contractNumber: row.contract_number,
    clientId: row.client_id,
    clientName: row.client_name,
    amount: row.amount,
    issueDate: row.issue_date,
    dueDate: row.due_date,
    annulled: row.charge_status === "cancelled",
    latestDocument: row.doc_id
      ? {
          id: row.doc_id,
          version: row.doc_version,
          hasPdf: row.doc_has_pdf,
          createdAt: row.doc_created_at,
        }
      : null,
  };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

// Скачивание файла счёта. Раньше, чем маршрут "/:id", чтобы адреса не пересеклись.
invoicesRouter.get(
  "/documents/:docId/file",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.docId);
    const format = req.query.format === "pdf" ? "pdf" : "docx";
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }
    const result = await pool.query(
      `SELECT number, version, docx_name, pdf_name
       FROM generated_documents WHERE id = $1 AND doc_kind = 'invoice'`,
      [id]
    );
    const doc = result.rows[0];
    if (!doc) {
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
      `Счёт ${doc.number} (версия ${doc.version}).${format}`,
      (error) => {
        if (error && !res.headersSent) {
          res.status(404).json({ message: "Файл не найден на сервере" });
        }
      }
    );
  })
);

invoicesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };

    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (q) {
      const like = `%${escapeLike(q)}%`;
      where.push(
        `(i.number ILIKE ${add(like)} OR cl.name ILIKE ${add(like)} OR ct.number ILIKE ${add(like)})`
      );
    }

    for (const [param, column] of [
      ["chargeId", "i.charge_id"],
      ["clientId", "i.client_id"],
      ["contractId", "i.contract_id"],
    ] as const) {
      const value = Number(req.query[param]);
      if (req.query[param] && Number.isInteger(value)) {
        where.push(`${column} = ${add(value)}`);
      }
    }

    if (req.query.state === "annulled") where.push("ch.status = 'cancelled'");
    if (req.query.state === "active") where.push("ch.status = 'active'");

    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const count = await pool.query(
      `SELECT count(*)::int AS total
       FROM invoices i
       JOIN charges ch ON ch.id = i.charge_id
       JOIN contracts ct ON ct.id = i.contract_id
       JOIN clients cl ON cl.id = i.client_id ${whereSql}`,
      params
    );

    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const rows = await pool.query(
      `${SELECT} ${whereSql} ORDER BY i.id DESC LIMIT ${add(limit)} OFFSET ${add(offset)}`,
      params
    );

    res.json({ invoices: rows.rows.map(toDto), total: count.rows[0].total });
  })
);

invoicesRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }
    const result = await pool.query(`${SELECT} WHERE i.id = $1`, [id]);
    if (result.rows.length === 0) {
      res.status(404).json({ message: "Счёт не найден" });
      return;
    }

    const docs = await pool.query(
      `SELECT g.id, g.version, g.pdf_name IS NOT NULL AS has_pdf, g.created_at,
              t.version AS template_version, u.full_name AS generated_by_name
       FROM generated_documents g
       JOIN document_templates t ON t.id = g.template_id
       LEFT JOIN users u ON u.id = g.generated_by
       WHERE g.invoice_id = $1 ORDER BY g.version DESC`,
      [id]
    );

    res.json({
      invoice: toDto(result.rows[0]),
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

// Новая версия файла счёта (например, после смены шаблона или реквизитов оплаты).
invoicesRouter.post(
  "/:id/documents",
  requireRole("admin", "accountant"),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }
    try {
      const result = await generateInvoiceDocument(id, req.user!);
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