import "dotenv/config";
import express, { type NextFunction, type Request, type Response } from "express";
import { pool } from "./db.js";
import { authRouter } from "./routes/auth.js";
import { usersRouter } from "./routes/users.js";
import { categoriesRouter, legalFormsRouter, paymentMethodsRouter } from "./routes/references.js";
import { servicesRouter } from "./routes/services.js";
import { clientsRouter } from "./routes/clients.js";
import { dealsRouter } from "./routes/deals.js";
import { contractsRouter } from "./routes/contracts.js";
import cors from "cors";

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
app.use("/api/deals", dealsRouter);
app.use("/api/contracts", contractsRouter);
app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error(error);
  res.status(500).json({ message: "Ошибка сервера" });
});

const port = Number(process.env.PORT) || 3001;
app.listen(port, () => {
  console.log(`Сервер запущен: http://localhost:${port}`);
});