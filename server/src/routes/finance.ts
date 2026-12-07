import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requirePasswordChanged } from "../auth.js";
import { asyncHandler } from "../http.js";
import { advanceSql } from "../finance.js";
import { BASE } from "./charges.js";

export const financeRouter = Router();
financeRouter.use(requireAuth, requirePasswordChanged);

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

// Финансовая сводка по клиенту или по договору.
financeRouter.get(
  "/summary",
  asyncHandler(async (req, res) => {
    const clientId = Number(req.query.clientId);
    const contractId = Number(req.query.contractId);

    let column: "client_id" | "contract_id";
    let id: number;
    if (req.query.clientId && Number.isInteger(clientId)) {
      column = "client_id";
      id = clientId;
    } else if (req.query.contractId && Number.isInteger(contractId)) {
      column = "contract_id";
      id = contractId;
    } else {
      res.status(400).json({ message: "Укажите клиента или договор" });
      return;
    }

    const result = await pool.query(
      `SELECT COALESCE(SUM(amount) FILTER (WHERE status = 'active'), 0) AS charged,
              COALESCE(SUM(paid) FILTER (WHERE status = 'active'), 0) AS paid,
              COALESCE(SUM(balance) FILTER (WHERE status = 'active'), 0) AS balance,
              COALESCE(SUM(balance) FILTER (WHERE state = 'overdue'), 0) AS overdue,
              (count(*) FILTER (WHERE state = 'overdue'))::int AS overdue_count,
              COALESCE(MAX(days_overdue), 0)::int AS max_days
       FROM (${BASE}) t WHERE t.${column} = $1`,
      [id]
    );
    const row = result.rows[0];

    let advance: string | null = null;
    if (column === "client_id") {
      const adv = await pool.query(`SELECT ${advanceSql("$1")} AS advance`, [id]);
      advance = adv.rows[0].advance;
    }

    res.json({
      summary: {
        charged: row.charged,
        paid: row.paid,
        balance: row.balance,
        overdue: row.overdue,
        overdueCount: row.overdue_count,
        maxDays: row.max_days,
        advance,
      },
    });
  })
);

// Должники: клиенты, у которых есть просроченные начисления.
financeRouter.get(
  "/debts",
  asyncHandler(async (req, res) => {
    const params: unknown[] = [];
    const where: string[] = ["t.state = 'overdue'"];

    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (q) {
      params.push(`%${escapeLike(q)}%`);
      where.push(`t.client_name ILIKE $${params.length}`);
    }

    const result = await pool.query(
      `SELECT t.client_id, t.client_name,
              count(*)::int AS charges_count,
              SUM(t.balance) AS debt,
              MAX(t.days_overdue)::int AS max_days,
              MIN(t.due_date) AS oldest_due,
              ${advanceSql("t.client_id")} AS advance
       FROM (${BASE}) t
       WHERE ${where.join(" AND ")}
       GROUP BY t.client_id, t.client_name
       ORDER BY debt DESC, t.client_name`,
      params
    );

    const sum = await pool.query(
      `SELECT COALESCE(SUM(t.balance), 0) AS debt FROM (${BASE}) t WHERE ${where.join(" AND ")}`,
      params
    );

    res.json({
      debtors: result.rows.map((r) => ({
        clientId: r.client_id,
        clientName: r.client_name,
        chargesCount: r.charges_count,
        debt: r.debt,
        maxDays: r.max_days,
        oldestDue: r.oldest_due,
        advance: r.advance,
      })),
      totalDebt: sum.rows[0].debt,
    });
  })
);