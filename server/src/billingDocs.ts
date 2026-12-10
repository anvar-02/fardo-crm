import { pool, withTransaction } from "./db.js";
import { diffFields, writeAudit, type Db } from "./audit.js";
import type { AuthUser } from "./auth.js";
import {
  clientData,
  discardFiles,
  DocumentError,
  renderAndStore,
  ruDate,
  ruMoney,
  ruPeriod,
  todayDushanbe,
} from "./docgen.js";
import { nextNumber } from "./numbering.js";

// ---------- счета ----------

// Создаёт счёт на начисление (если его ещё нет). Вызывать внутри транзакции начисления.
// Номер берётся из счётчика в этой же транзакции, поэтому дублей и пропусков из-за сбоев нет.
export async function createInvoiceForCharge(db: Db, chargeId: number): Promise<number | null> {
  const found = await db.query(
    `SELECT ch.id, ch.contract_id, ch.client_id, ch.amount, ch.status,
            to_char(ch.charge_date, 'YYYY-MM-DD') AS charge_date,
            to_char(ch.due_date, 'YYYY-MM-DD') AS due_date
     FROM charges ch WHERE ch.id = $1 FOR UPDATE`,
    [chargeId]
  );
  const charge = found.rows[0];
  if (!charge || charge.status !== "active") return null;

  const exists = await db.query("SELECT 1 FROM invoices WHERE charge_id = $1", [chargeId]);
  if (exists.rows.length > 0) return null;

  const number = await nextNumber(db, "invoice");
  const inserted = await db.query(
    `INSERT INTO invoices (number, charge_id, contract_id, client_id, amount, issue_date, due_date)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [
      number,
      chargeId,
      charge.contract_id,
      charge.client_id,
      charge.amount,
      charge.charge_date,
      charge.due_date,
    ]
  );
  const id: number = inserted.rows[0].id;

  await writeAudit(db, {
    user: null,
    action: "create",
    entityType: "invoice",
    entityId: id,
    entityLabel: `Счёт ${number}`,
    changes: diffFields(
      {},
      {
        number,
        amount: charge.amount,
        issueDate: charge.charge_date,
        dueDate: charge.due_date,
      },
      ["number", "amount", "issueDate", "dueDate"]
    ),
  });

  kickInvoiceGeneration();
  return id;
}

// Счета для начислений, у которых их ещё нет (например, созданных до появления счетов).
export async function createMissingInvoices(): Promise<number> {
  const result = await pool.query(
    `SELECT ch.id FROM charges ch
     WHERE ch.status = 'active'
       AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.charge_id = ch.id)
     ORDER BY ch.id`
  );
  let created = 0;
  for (const row of result.rows) {
    const id = await withTransaction((db) => createInvoiceForCharge(db, row.id));
    if (id !== null) created += 1;
  }
  return created;
}

export async function generateInvoiceDocument(
  invoiceId: number,
  user: AuthUser | null
): Promise<{ documentId: number; warning: string }> {
  const result = await pool.query(
    `SELECT i.id, i.number, i.amount, i.client_id,
            to_char(i.issue_date, 'YYYY-MM-DD') AS issue_date,
            to_char(i.due_date, 'YYYY-MM-DD') AS due_date,
            ct.number AS contract_number, ct.service_name,
            to_char(ct.start_date, 'YYYY-MM-DD') AS start_date,
            ch.kind, to_char(ch.period, 'YYYY-MM-DD') AS period, ch.status AS charge_status
     FROM invoices i
     JOIN contracts ct ON ct.id = i.contract_id
     JOIN charges ch ON ch.id = i.charge_id
     WHERE i.id = $1`,
    [invoiceId]
  );
  const invoice = result.rows[0];
  if (!invoice) throw new DocumentError("Счёт не найден", 404);
  if (invoice.charge_status !== "active") {
    throw new DocumentError("Начисление отменено, счёт аннулирован");
  }

  const methods = await pool.query(
    "SELECT name, details FROM payment_methods WHERE is_active AND details <> '' ORDER BY name"
  );
  const paymentDetails =
    methods.rows.map((m) => `${m.name}: ${m.details}`).join("\n") ||
    "Реквизиты для оплаты уточняйте у вашего менеджера.";

  const data = {
    ...(await clientData(invoice.client_id)),
    invoice_number: invoice.number,
    invoice_date: ruDate(invoice.issue_date),
    due_date: ruDate(invoice.due_date),
    contract_number: invoice.contract_number,
    contract_start_date: ruDate(invoice.start_date),
    service_name: invoice.service_name,
    period_label: invoice.kind === "monthly" ? ruPeriod(invoice.period) : "Разовая услуга",
    amount: ruMoney(invoice.amount),
    currency: "TJS",
    payment_details: paymentDetails,
  };

  const files = await renderAndStore("invoice", data);

  try {
    const documentId = await withTransaction(async (db) => {
      await db.query("SELECT id FROM invoices WHERE id = $1 FOR UPDATE", [invoiceId]);
      const next = await db.query(
        "SELECT COALESCE(MAX(version), 0) + 1 AS version FROM generated_documents WHERE invoice_id = $1",
        [invoiceId]
      );
      const version: number = next.rows[0].version;

      const inserted = await db.query(
        `INSERT INTO generated_documents
           (doc_kind, invoice_id, template_id, number, version, docx_name, pdf_name, generated_by)
         VALUES ('invoice', $1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [
          invoiceId,
          files.templateId,
          invoice.number,
          version,
          files.docxName,
          files.pdfName,
          user?.id ?? null,
        ]
      );

      await writeAudit(db, {
        user,
        action: "generate_document",
        entityType: "invoice",
        entityId: invoiceId,
        entityLabel: `Счёт ${invoice.number}`,
        changes: { document: { from: null, to: `Версия ${version}` } },
      });
      return inserted.rows[0].id as number;
    });
    return { documentId, warning: files.warning };
  } catch (error) {
    await discardFiles(files);
    throw error;
  }
}

// Фоновое формирование файлов счетов: по одному счёту за раз, чтобы не перегружать сервер.
let running = false;
let scheduled: ReturnType<typeof setTimeout> | null = null;

async function logRun(started: Date, ok: boolean, details: string) {
  await pool.query(
    `INSERT INTO job_runs (job, started_at, finished_at, ok, details)
     VALUES ('invoice_documents', $1, now(), $2, $3)`,
    [started, ok, details]
  );
}

export async function generatePendingInvoiceDocuments(): Promise<number> {
  if (running) return 0;
  running = true;

  const started = new Date();
  let created = 0;
  const failures: string[] = [];

  try {
    const pending = await pool.query(
      `SELECT i.id, i.number
       FROM invoices i
       JOIN charges ch ON ch.id = i.charge_id
       WHERE ch.status = 'active'
         AND NOT EXISTS (SELECT 1 FROM generated_documents g WHERE g.invoice_id = i.id)
       ORDER BY i.id
       LIMIT 100`
    );

    for (const row of pending.rows) {
      try {
        await generateInvoiceDocument(row.id, null);
        created += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        failures.push(`Счёт ${row.number}: ${message}`);
        // Нет шаблона или он недоступен: остальные счета тоже не получатся.
        if (error instanceof DocumentError && error.status === 409) break;
      }
    }
  } finally {
    running = false;
  }

  if (created > 0) {
    await logRun(started, true, `Сформировано счетов: ${created}`);
  }
  if (failures.length > 0) {
    // Чтобы не засорять диагностику, одинаковая ошибка записывается не чаще раза в 6 часов.
    const recent = await pool.query(
      `SELECT 1 FROM job_runs
       WHERE job = 'invoice_documents' AND ok = FALSE AND started_at > now() - interval '6 hours'
       LIMIT 1`
    );
    if (recent.rows.length === 0) await logRun(started, false, failures.join("\n"));
  }
  return created;
}

// Запускает формирование через пару секунд (после завершения транзакции начисления).
// Повторные вызовы подряд объединяются в один запуск.
export function kickInvoiceGeneration(): void {
  if (scheduled) return;
  scheduled = setTimeout(() => {
    scheduled = null;
    generatePendingInvoiceDocuments().catch((error) =>
      console.error("Формирование счетов:", error)
    );
  }, 2000);
}

// ---------- акты ----------

export async function generateActDocument(
  actId: number,
  user: AuthUser | null
): Promise<{ documentId: number; warning: string }> {
  const result = await pool.query(
    `SELECT a.id, a.number, a.amount, a.client_id, a.service_name, a.status,
            to_char(a.period_from, 'YYYY-MM-DD') AS period_from,
            to_char(a.period_to, 'YYYY-MM-DD') AS period_to,
            ct.number AS contract_number,
            to_char(ct.start_date, 'YYYY-MM-DD') AS start_date
     FROM acts a JOIN contracts ct ON ct.id = a.contract_id
     WHERE a.id = $1`,
    [actId]
  );
  const act = result.rows[0];
  if (!act) throw new DocumentError("Акт не найден", 404);
  if (act.status !== "active") throw new DocumentError("Акт отменён, документ не формируется");

  const lines = await pool.query(
    `SELECT ch.kind, to_char(ch.period, 'YYYY-MM-DD') AS period, ch.amount
     FROM act_charges ac JOIN charges ch ON ch.id = ac.charge_id
     WHERE ac.act_id = $1 ORDER BY ch.charge_date, ch.id`,
    [actId]
  );
  const chargesList = lines.rows
    .map(
      (r) =>
        `${r.kind === "monthly" ? ruPeriod(r.period) : "Разовая услуга"}: ${ruMoney(r.amount)} TJS`
    )
    .join("\n");

  const periodFrom = ruDate(act.period_from);
  const periodTo = ruDate(act.period_to);

  const data = {
    ...(await clientData(act.client_id)),
    act_number: act.number,
    act_date: ruDate(todayDushanbe()),
    contract_number: act.contract_number,
    contract_start_date: ruDate(act.start_date),
    service_name: act.service_name,
    period_from: periodFrom,
    period_to: periodTo,
    period: `с ${periodFrom} по ${periodTo}`,
    charges_list: chargesList,
    charges_count: String(lines.rows.length),
    amount: ruMoney(act.amount),
    currency: "TJS",
  };

  const files = await renderAndStore("act", data);

  try {
    const documentId = await withTransaction(async (db) => {
      await db.query("SELECT id FROM acts WHERE id = $1 FOR UPDATE", [actId]);
      const next = await db.query(
        "SELECT COALESCE(MAX(version), 0) + 1 AS version FROM generated_documents WHERE act_id = $1",
        [actId]
      );
      const version: number = next.rows[0].version;

      const inserted = await db.query(
        `INSERT INTO generated_documents
           (doc_kind, act_id, template_id, number, version, docx_name, pdf_name, generated_by)
         VALUES ('act', $1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [
          actId,
          files.templateId,
          act.number,
          version,
          files.docxName,
          files.pdfName,
          user?.id ?? null,
        ]
      );

      await writeAudit(db, {
        user,
        action: "generate_document",
        entityType: "act",
        entityId: actId,
        entityLabel: `Акт ${act.number}`,
        changes: { document: { from: null, to: `Версия ${version}` } },
      });
      return inserted.rows[0].id as number;
    });
    return { documentId, warning: files.warning };
  } catch (error) {
    await discardFiles(files);
    throw error;
  }
}