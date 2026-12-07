import { Router } from "express";
import fs from "node:fs/promises";
import path from "node:path";
import { pool, withTransaction } from "../db.js";
import { writeAudit } from "../audit.js";
import { requireAuth, requirePasswordChanged, requireRole } from "../auth.js";
import { asyncHandler } from "../http.js";
import { explainTemplateError, renderDocx } from "../documentFields.js";
import { convertDocxToPdf } from "../pdf.js";
import { removeFile, saveFile, storagePath } from "../storage.js";
import { canManage, canView, loadContract } from "./contracts.js";

export const documentsRouter = Router();
documentsRouter.use(requireAuth, requirePasswordChanged);

const NO_DOCUMENT_STATUSES = ["cancelled", "archived"];

function ruDate(iso: string | null): string {
  if (!iso) return "";
  const [year, month, day] = iso.slice(0, 10).split("-");
  return `${day}.${month}.${year}`;
}

function ruMoney(value: string): string {
  const [integer, decimals = ""] = String(value).split(".");
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, "\u00A0");
  return `${grouped},${decimals.padEnd(2, "0")}`;
}

function dash(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value).trim();
  return text === "" ? "—" : text;
}

function buildData(contract: any, client: any): Record<string, string> {
  const monthly = contract.billing_type === "monthly";
  const start = ruDate(contract.start_date);
  const end = ruDate(contract.end_date);
  const managers: { fullName: string }[] = contract.managers ?? [];
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Dushanbe" });

  return {
    contract_number: contract.number,
    contract_date: ruDate(today),
    client_name: dash(client.name),
    client_inn: dash(client.inn),
    client_address: dash(client.address),
    client_phone: dash(client.phone),
    client_email: dash(client.email),
    legal_form: dash(client.legal_form),
    head_name: dash(client.head_name),
    passport_issued_at: dash(client.passport_issued_at),
    passport_expires_at: dash(client.passport_expires_at),
    service_name: contract.service_name,
    billing_type: monthly ? "Ежемесячная" : "Разовая",
    price: ruMoney(contract.price),
    currency: "TJS",
    price_period: monthly ? "в месяц" : "единовременно",
    billing_terms: monthly
      ? `Начисление производится ${contract.billing_day} числа каждого месяца.`
      : "Начисление производится единовременно.",
    payment_term_days: String(contract.payment_term_days),
    start_date: dash(start),
    end_date: dash(end),
    validity_period: end
      ? `с ${start} по ${end}`
      : `с ${start} до полного исполнения обязательств`,
    manager_names: dash(managers.map((m) => m.fullName).join(", ")),
    comment: dash(contract.comment),
  };
}

function toDto(row: any) {
  return {
    id: row.id,
    contractId: row.contract_id,
    number: row.number,
    version: row.version,
    templateVersion: row.template_version,
    hasPdf: Boolean(row.pdf_name),
    createdAt: row.created_at,
    generatedByName: row.generated_by_name,
  };
}

const DOCUMENT_SELECT = `
  SELECT g.id, g.contract_id, g.number, g.version, g.pdf_name, g.created_at,
         t.version AS template_version, u.full_name AS generated_by_name
  FROM generated_documents g
  JOIN document_templates t ON t.id = g.template_id
  LEFT JOIN users u ON u.id = g.generated_by`;

documentsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const contractId = Number(req.query.contractId);
    if (!Number.isInteger(contractId) || contractId <= 0) {
      res.status(400).json({ message: "Укажите договор" });
      return;
    }
    const contract = await loadContract(contractId);
    if (!contract || !canView(user, contract)) {
      res.status(404).json({ message: "Договор не найден" });
      return;
    }
    const result = await pool.query(
      `${DOCUMENT_SELECT} WHERE g.contract_id = $1 ORDER BY g.version DESC`,
      [contractId]
    );
    res.json({ documents: result.rows.map(toDto) });
  })
);

documentsRouter.post(
  "/",
  requireRole("admin", "manager"),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const contractId = Number(req.body?.contractId);
    if (!Number.isInteger(contractId) || contractId <= 0) {
      res.status(400).json({ message: "Укажите договор" });
      return;
    }

    const contract = await loadContract(contractId);
    if (!contract || !canView(user, contract)) {
      res.status(404).json({ message: "Договор не найден" });
      return;
    }
    if (!canManage(user, contract)) {
      res.status(403).json({ message: "Недостаточно прав" });
      return;
    }
    if (NO_DOCUMENT_STATUSES.includes(contract.status)) {
      res.status(409).json({ message: "Для отменённого или архивного договора документ не формируется" });
      return;
    }

    const clientResult = await pool.query(
      `SELECT c.name, c.inn, c.address, c.phone, c.email, c.head_name,
              lf.name AS legal_form,
              to_char(c.passport_issued_at, 'DD.MM.YYYY') AS passport_issued_at,
              to_char(c.passport_expires_at, 'DD.MM.YYYY') AS passport_expires_at
       FROM clients c
       LEFT JOIN legal_forms lf ON lf.id = c.legal_form_id
       WHERE c.id = $1`,
      [contract.client_id]
    );
    const client = clientResult.rows[0];

    const kind = contract.client_type === "legal" ? "contract_legal" : "contract_individual";
    const templateResult = await pool.query(
      "SELECT id, storage_name FROM document_templates WHERE kind = $1 AND is_active",
      [kind]
    );
    const template = templateResult.rows[0];
    if (!template) {
      res.status(409).json({
        message:
          "Не загружен действующий шаблон договора для этого типа клиента. " +
          "Загрузите его в разделе «Шаблоны документов».",
      });
      return;
    }

    let templateBuffer: Buffer;
    try {
      templateBuffer = await fs.readFile(storagePath("templates", template.storage_name));
    } catch {
      res.status(409).json({ message: "Файл шаблона не найден на сервере. Загрузите шаблон заново." });
      return;
    }

    let rendered: Buffer;
    try {
      rendered = renderDocx(templateBuffer, buildData(contract, client));
    } catch (error) {
      res.status(422).json({ message: `Не удалось заполнить шаблон: ${explainTemplateError(error)}` });
      return;
    }

    let docxName: string | null = null;
    let pdfName: string | null = null;
    let warning = "";

    const cleanup = async () => {
      if (docxName) await removeFile("documents", docxName);
      if (pdfName) await removeFile("documents", pdfName);
    };

    try {
      docxName = await saveFile("documents", "docx", rendered);

      try {
        const pdfPath = await convertDocxToPdf(storagePath("documents", docxName));
        pdfName = path.basename(pdfPath);
      } catch (error) {
        console.error("Не удалось создать PDF:", error);
        warning =
          "PDF не создан: LibreOffice не найден или не запустился. Документ доступен в формате DOCX.";
      }

      const savedDocName = docxName;
      const savedPdfName = pdfName;

      const createdId = await withTransaction(async (db) => {
        const locked = await loadContract(contractId, db, true);
        if (!locked || NO_DOCUMENT_STATUSES.includes(locked.status)) return null;

        const next = await db.query(
          "SELECT COALESCE(MAX(version), 0) + 1 AS version FROM generated_documents WHERE contract_id = $1",
          [contractId]
        );
        const version: number = next.rows[0].version;

        const inserted = await db.query(
          `INSERT INTO generated_documents
             (contract_id, template_id, number, version, docx_name, pdf_name, generated_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [contractId, template.id, contract.number, version, savedDocName, savedPdfName, user.id]
        );

        await writeAudit(db, {
          user,
          action: "generate_document",
          entityType: "contract",
          entityId: contractId,
          entityLabel: `Договор ${contract.number}: ${contract.client_name}`,
          changes: { document: { from: null, to: `Версия ${version}` } },
        });
        return inserted.rows[0].id as number;
      });

      if (createdId === null) {
        await cleanup();
        res.status(409).json({ message: "Состояние договора изменилось, документ не сформирован" });
        return;
      }

      const created = await pool.query(`${DOCUMENT_SELECT} WHERE g.id = $1`, [createdId]);
      res.status(201).json({ document: toDto(created.rows[0]), warning });
    } catch (error) {
      await cleanup();
      throw error;
    }
  })
);

documentsRouter.get(
  "/:id/file",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const id = Number(req.params.id);
    const format = req.query.format === "pdf" ? "pdf" : "docx";
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }

    const result = await pool.query(
      "SELECT contract_id, number, version, docx_name, pdf_name FROM generated_documents WHERE id = $1",
      [id]
    );
    const doc = result.rows[0];
    const contract = doc ? await loadContract(doc.contract_id) : null;
    if (!doc || !contract || !canView(user, contract)) {
      res.status(404).json({ message: "Документ не найден" });
      return;
    }

    const storedName = format === "pdf" ? doc.pdf_name : doc.docx_name;
    if (!storedName) {
      res.status(404).json({ message: "PDF-версия этого документа не была сформирована" });
      return;
    }

    const downloadName = `Договор ${doc.number} (версия ${doc.version}).${format}`;
    res.download(storagePath("documents", storedName), downloadName, (error) => {
      if (error && !res.headersSent) {
        res.status(404).json({ message: "Файл не найден на сервере" });
      }
    });
  })
);