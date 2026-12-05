import { Router } from "express";
import bcrypt from "bcryptjs";
import { pool } from "../db.js";
import { requireAuth, signToken } from "../auth.js";

export const authRouter = Router();

authRouter.post("/login", async (req, res) => {
  const { login, password } = req.body ?? {};

  if (typeof login !== "string" || typeof password !== "string" || !login || !password) {
    res.status(400).json({ message: "Введите логин и пароль" });
    return;
  }

  try {
    const result = await pool.query(
      `SELECT id, login, full_name, password_hash, role, is_active,
              must_change_password, token_version
       FROM users WHERE login = $1`,
      [login.trim().toLowerCase()]
    );
    const user = result.rows[0];

    const passwordOk = user ? await bcrypt.compare(password, user.password_hash) : false;
    if (!user || !passwordOk) {
      res.status(401).json({ message: "Неверный логин или пароль" });
      return;
    }

    if (!user.is_active) {
      res.status(403).json({ message: "Учётная запись заблокирована" });
      return;
    }

    res.json({
      token: signToken(user.id, user.token_version),
      user: {
        id: user.id,
        login: user.login,
        fullName: user.full_name,
        role: user.role,
        mustChangePassword: user.must_change_password,
      },
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Ошибка сервера" });
  }
});

authRouter.get("/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});