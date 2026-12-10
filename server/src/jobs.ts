import { pool, withTransaction } from "./db.js";
import { generateChargesForContract } from "./finance.js";
import { notifyDealTeam, notifyRoles } from "./notifications.js";
import { BASE } from "./routes/charges.js";
import { createMissingInvoices, generatePendingInvoiceDocuments } from "./billingDocs.js";

// Договоры, до окончания которых осталось не больше заданного числа дней
// (или срок уже прошёл). Безопасно запускать сколько угодно раз:
// повторное уведомление по тому же договору не создаётся.
export async function checkExpiringContracts(): Promise<number> {
  const result = await pool.query(`
    SELECT c.id, c.number, c.deal_id, c.created_by, cl.name AS client_name,
           to_char(c.end_date, 'DD.MM.YYYY') AS end_date,
           (c.end_date - (now() AT TIME ZONE 'Asia/Dushanbe')::date) AS days_left
    FROM contracts c
    JOIN clients cl ON cl.id = c.client_id
    WHERE c.status = 'active'
      AND c.end_date IS NOT NULL
      AND (c.end_date - (now() AT TIME ZONE 'Asia/Dushanbe')::date) <=
          COALESCE((SELECT value::int FROM settings WHERE key = 'contract_expiry_days'), 30)`);

  for (const row of result.rows) {
    await withTransaction(async (db) => {
      const notification = {
        type: "contract_expiring",
        title: row.days_left < 0 ? "Срок договора истёк" : "Договор скоро истекает",
        body: `Договор ${row.number}, ${row.client_name}. Окончание: ${row.end_date}`,
        link: `/contracts/${row.id}`,
        entityType: "contract",
        entityId: row.id as number,
        dedupeKey: `contract-expiring:${row.id}`,
      };
      await notifyRoles(db, ["director"], notification);
      await notifyDealTeam(db, row.deal_id, notification, undefined, [row.created_by]);
    });
  }
  return result.rows.length;
}

// Уведомление о просроченной оплате: один раз по каждому начислению.
export async function checkOverdueCharges(): Promise<number> {
  const result = await pool.query(
    `SELECT t.id, t.contract_number, t.client_name, t.balance, t.days_overdue, ct.deal_id
     FROM (${BASE}) t
     JOIN contracts ct ON ct.id = t.contract_id
     WHERE t.state = 'overdue'`
  );

  for (const row of result.rows) {
    await withTransaction(async (db) => {
      const notification = {
        type: "charge_overdue",
        title: "Просрочена оплата",
        body: `${row.client_name}, договор ${row.contract_number}. Остаток ${row.balance} TJS, просрочка ${row.days_overdue} дн.`,
        link: `/billing/${row.id}`,
        entityType: "charge",
        entityId: row.id as number,
        dedupeKey: `charge-overdue:${row.id}`,
      };
      await notifyRoles(db, ["accountant", "director"], notification);
      await notifyDealTeam(db, row.deal_id, notification);
    });
  }
  return result.rows.length;
}

// Создаёт недостающие начисления по всем активным договорам.
// Каждый договор обрабатывается отдельной транзакцией: ошибка одного не останавливает остальные.
// Результат записывается в job_runs, только если что-то создано или произошла ошибка.
export async function generateAllCharges(): Promise<number> {
  const started = new Date();
  const contracts = await pool.query("SELECT id FROM contracts WHERE status = 'active'");

  let created = 0;
  const failures: string[] = [];

  for (const row of contracts.rows) {
    try {
      const ids = await withTransaction((db) => generateChargesForContract(db, row.id));
      created += ids.length;
    } catch (error) {
      console.error(`Начисления по договору ${row.id}:`, error);
      failures.push(`Договор ${row.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (created > 0 || failures.length > 0) {
    const details = [`Создано начислений: ${created}`, ...failures].join("\n");
    await pool.query(
      `INSERT INTO job_runs (job, started_at, finished_at, ok, details)
       VALUES ('charges', $1, now(), $2, $3)`,
      [started, failures.length === 0, details]
    );
  }
  try {
    await createMissingInvoices();
    await generatePendingInvoiceDocuments();
  } catch (error) {
    console.error("Счета:", error);
  }
  return created;
}