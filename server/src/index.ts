import "dotenv/config";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { pool } from "./db.js";
import { checkExpiringContracts, checkOverdueCharges, generateAllCharges } from "./jobs.js";
import { auditRouter } from "./routes/audit.js";
import { authRouter } from "./routes/auth.js";
import { clientsRouter } from "./routes/clients.js";
import { contractsRouter } from "./routes/contracts.js";
import { dealsRouter } from "./routes/deals.js";
import { documentsRouter } from "./routes/documents.js";
import { notificationsRouter } from "./routes/notifications.js";
import {
  categoriesRouter,
  legalFormsRouter,
  paymentMethodsRouter,
} from "./routes/references.js";
import { servicesRouter } from "./routes/services.js";
import { templatesRouter } from "./routes/templates.js";
import { usersRouter } from "./routes/users.js";
import { chargesRouter } from "./routes/charges.js";
import { financeRouter } from "./routes/finance.js";
import { paymentsRouter } from "./routes/payments.js";
import { actsRouter } from "./routes/acts.js";
import { invoicesRouter } from "./routes/invoices.js";

const app = express();
app.use(cors());
app.use(express.json());

app.get("/api/health", async (_req, res) => {
  try {
    const result = await pool.query("SELECT now() AS time");
    res.json({ status: "ok", dbTime: result.rows[0].time });
  } catch (error) {
    console.error(error);
    res.status(500).json({ status: "error", message: "Нет связи с базой данных" });
  }
});

app.use("/api/auth", authRouter);
app.use("/api/users", usersRouter);
app.use("/api/service-categories", categoriesRouter);
app.use("/api/legal-forms", legalFormsRouter);
app.use("/api/payment-methods", paymentMethodsRouter);
app.use("/api/services", servicesRouter);
app.use("/api/clients", clientsRouter);
app.use("/api/audit", auditRouter);
app.use("/api/deals", dealsRouter);
app.use("/api/contracts", contractsRouter);
app.use("/api/charges", chargesRouter);
app.use("/api/payments", paymentsRouter);
app.use("/api/finance", financeRouter);
app.use("/api/invoices", invoicesRouter);
app.use("/api/acts", actsRouter);
app.use("/api/notifications", notificationsRouter);
app.use("/api/templates", templatesRouter);
app.use("/api/documents", documentsRouter);

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const status =
    typeof error === "object" && error !== null ? (error as { status?: number }).status : undefined;
  if (status === 413) {
    res.status(413).json({ message: "Файл слишком большой (не больше 10 МБ)" });
    return;
  }
  console.error(error);
  res.status(500).json({ message: "Ошибка сервера" });
});

const port = Number(process.env.PORT) || 3001;
app.listen(port, () => {
  console.log(`Сервер запущен: http://localhost:${port}`);
});

// Фоновые задачи: при запуске и далее раз в час.
async function runJobs() {
  try {
    await checkExpiringContracts();
  } catch (error) {
    console.error("Проверка истекающих договоров завершилась ошибкой:", error);
  }
  try {
    await generateAllCharges();
  } catch (error) {
    console.error("Генерация начислений завершилась ошибкой:", error);
  }
  try {
    await checkOverdueCharges();
  } catch (error) {
    console.error("Проверка просроченных оплат завершилась ошибкой:", error);
  }
}

runJobs();
setInterval(runJobs, 60 * 60 * 1000);