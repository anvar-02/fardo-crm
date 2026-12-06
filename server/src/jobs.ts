import { pool, withTransaction } from "./db.js";
import { notifyDealTeam, notifyRoles } from "./notifications.js";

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