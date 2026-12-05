import "dotenv/config";
import express from "express";
import { pool } from "./db.js";
import { authRouter } from "./routes/auth.js";

const app = express();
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

const port = Number(process.env.PORT) || 3001;
app.listen(port, () => {
  console.log(`Сервер запущен: http://localhost:${port}`);
});