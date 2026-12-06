import { Router } from "express";
import bcrypt from "bcryptjs";
import { pool } from "../db.js";
import { requireAuth, signToken } from "../auth.js";
import { asyncHandler } from "../http.js";
import { writeAudit } from "../audit.js";

export const authRouter = Router();

authRouter.post(
  "/login",
  asyncHandler(async (req, res) => {
    const { login, password } = req.body ?? {};

    if (typeof login !== "string" || typeof password !== "string" || !login || !password) {
      res.status(400).json({ message: "Введите логин и пароль" });
      return;
    }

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
  })
);

authRouter.get("/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});

authRouter.post(
  "/change-password",
  requireAuth,
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body ?? {};

    if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
      res.status(400).json({ message: "Введите текущий и новый пароль" });
      return;
    }
    if (newPassword.length < 8) {
      res.status(400).json({ message: "Новый пароль должен быть не короче 8 символов" });
      return;
    }
    if (newPassword === currentPassword) {
      res.status(400).json({ message: "Новый пароль должен отличаться от текущего" });
      return;
    }

    const current = await pool.query("SELECT password_hash FROM users WHERE id = $1", [
      req.user!.id,
    ]);
    const passwordOk = await bcrypt.compare(currentPassword, current.rows[0].password_hash);
    if (!passwordOk) {
      res.status(400).json({ message: "Текущий пароль указан неверно" });
      return;
    }

    const hash = await bcrypt.hash(newPassword, 12);
    const updated = await pool.query(
      `UPDATE users
       SET password_hash = $1, must_change_password = FALSE,
           token_version = token_version + 1, updated_at = now()
       WHERE id = $2
       RETURNING token_version`,
      [hash, req.user!.id]
    );
    await writeAudit(pool, {
      user: req.user!,
      action: "change_password",
      entityType: "user",
      entityId: req.user!.id,
      entityLabel: req.user!.login,
    });

    res.json({ token: signToken(req.user!.id, updated.rows[0].token_version) });
  })
);