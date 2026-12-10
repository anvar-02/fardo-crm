import { diffFields, writeAudit, type Db } from "./audit.js";
import { fromCents, toCents } from "./money.js";
import { createInvoiceForCharge } from "./billingDocs.js";

const TODAY = "(now() AT TIME ZONE 'Asia/Dushanbe')::date";

// Блокировка клиента: финансовые операции одного клиента выстраиваются в очередь.
export async function lockClient(db: Db, clientId: number): Promise<void> {
  await db.query("SELECT id FROM clients WHERE id = $1 FOR UPDATE", [clientId]);
}

// Свободные деньги клиента (аванс) автоматически погашают новое начисление.
export async function applyAdvanceToCharge(db: Db, chargeId: number): Promise<void> {
  const found = await db.query(
    "SELECT client_id FROM charges WHERE id = $1 AND status = 'active'",
    [chargeId]
  );
  if (found.rows.length === 0) return;
  const clientId: number = found.rows[0].client_id;

  await lockClient(db, clientId);

  const balanceResult = await db.query(
    `SELECT ch.amount - COALESCE((
              SELECT SUM(a.amount) FROM payment_allocations a
              JOIN payments p ON p.id = a.payment_id AND p.status = 'posted'
              WHERE a.charge_id = ch.id), 0) AS balance
     FROM charges ch WHERE ch.id = $1`,
    [chargeId]
  );
  let need = toCents(balanceResult.rows[0].balance);
  if (need <= 0n) return;

  const free = await db.query(
    `SELECT p.id, p.amount - COALESCE(SUM(a.amount), 0) AS free
     FROM payments p
     LEFT JOIN payment_allocations a ON a.payment_id = p.id
     WHERE p.client_id = $1 AND p.status = 'posted'
     GROUP BY p.id
     HAVING p.amount - COALESCE(SUM(a.amount), 0) > 0
     ORDER BY p.paid_at, p.id`,
    [clientId]
  );

  for (const row of free.rows) {
    if (need <= 0n) break;
    const available = toCents(row.free);
    const take = available < need ? available : need;
    await db.query(
      "INSERT INTO payment_allocations (payment_id, charge_id, amount) VALUES ($1, $2, $3)",
      [row.id, chargeId, fromCents(take)]
    );
    need -= take;
  }
}

const ONE_TIME_SQL = `
  INSERT INTO charges (contract_id, client_id, kind, period, charge_date, due_date, amount, source)
  SELECT c.id, c.client_id, 'one_time',
         date_trunc('month', d.charge_date::timestamp)::date,
         d.charge_date, d.charge_date + c.payment_term_days, c.price, 'auto'
  FROM contracts c
  CROSS JOIN LATERAL (
    SELECT (COALESCE(c.approved_at, c.created_at) AT TIME ZONE 'Asia/Dushanbe')::date AS charge_date
  ) d
  WHERE c.id = $1 AND c.status = 'active' AND c.billing_type = 'one_time' AND c.price > 0
    AND NOT EXISTS (SELECT 1 FROM charges x WHERE x.contract_id = c.id)
  ON CONFLICT DO NOTHING
  RETURNING id`;

// Месяцы договора, у которых день начисления уже наступил и не раньше утверждения договора.
// Периоды, по которым начисление уже было (в том числе отменённое), не создаются повторно.
const MONTHLY_SQL = `
  INSERT INTO charges (contract_id, client_id, kind, period, charge_date, due_date, amount, source)
  SELECT c.id, c.client_id, 'monthly', g::date,
         g::date + (c.billing_day - 1),
         g::date + (c.billing_day - 1) + c.payment_term_days,
         c.price, 'auto'
  FROM contracts c
  CROSS JOIN LATERAL generate_series(
    date_trunc('month', c.start_date::timestamp),
    date_trunc('month', c.end_date::timestamp),
    interval '1 month'
  ) AS g
  WHERE c.id = $1 AND c.status = 'active' AND c.billing_type = 'monthly' AND c.price > 0
    AND c.end_date IS NOT NULL AND c.billing_day IS NOT NULL
    AND g::date + (c.billing_day - 1) >= c.start_date
    AND g::date + (c.billing_day - 1) >= (COALESCE(c.approved_at, c.created_at) AT TIME ZONE 'Asia/Dushanbe')::date
    AND g::date + (c.billing_day - 1) <= c.end_date
    AND g::date + (c.billing_day - 1) <= ${TODAY}
    AND NOT EXISTS (SELECT 1 FROM charges x WHERE x.contract_id = c.id AND x.period = g::date)
  ON CONFLICT DO NOTHING
  RETURNING id`;

// Создаёт недостающие начисления по одному договору. Безопасно вызывать сколько угодно раз.
// Возвращает номера новых начислений.
export async function generateChargesForContract(db: Db, contractId: number): Promise<number[]> {
  const ids: number[] = [];
  for (const sql of [ONE_TIME_SQL, MONTHLY_SQL]) {
    const result = await db.query(sql, [contractId]);
    ids.push(...result.rows.map((r: { id: number }) => r.id));
  }

  for (const id of ids) {
    await applyAdvanceToCharge(db, id);
    await createInvoiceForCharge(db, id);

    const info = await db.query(
      `SELECT ch.id, ct.number, cl.name AS client_name,
              to_char(ch.period, 'YYYY-MM-DD') AS period,
              to_char(ch.charge_date, 'YYYY-MM-DD') AS charge_date,
              to_char(ch.due_date, 'YYYY-MM-DD') AS due_date, ch.amount
       FROM charges ch
       JOIN contracts ct ON ct.id = ch.contract_id
       JOIN clients cl ON cl.id = ch.client_id
       WHERE ch.id = $1`,
      [id]
    );
    const row = info.rows[0];
    await writeAudit(db, {
      user: null,
      action: "create",
      entityType: "charge",
      entityId: id,
      entityLabel: `Начисление №${id}: договор ${row.number}, ${row.client_name}`,
      changes: diffFields(
        {},
        {
          contractNumber: row.number,
          period: row.period,
          chargeDate: row.charge_date,
          dueDate: row.due_date,
          amount: row.amount,
        },
        ["contractNumber", "period", "chargeDate", "dueDate", "amount"]
      ),
    });
  }
  return ids;
}


// SQL-фрагмент: свободные деньги клиента (аванс).
// clientExpr: выражение с номером клиента, например "$1" или "t.client_id".
export function advanceSql(clientExpr: string): string {
  return `(SELECT COALESCE(SUM(p.amount - COALESCE(al.allocated, 0)), 0)
           FROM payments p
           LEFT JOIN LATERAL (
             SELECT SUM(a.amount) AS allocated
             FROM payment_allocations a WHERE a.payment_id = p.id
           ) al ON TRUE
           WHERE p.client_id = ${clientExpr} AND p.status = 'posted')`;
}