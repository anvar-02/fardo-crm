import "dotenv/config";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { pool } from "./db.js";

export type Role = "admin" | "manager" | "accountant" | "director";

export interface AuthUser {
  id: number;
  login: string;
  fullName: string;
  role: Role;
  mustChangePassword: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

function getSecret(): string {
  const value = process.env.JWT_SECRET;
  if (!value) throw new Error("В файле .env не задан JWT_SECRET");
  return value;
}

export function signToken(userId: number, tokenVersion: number): string {
  return jwt.sign({ sub: String(userId), tv: tokenVersion }, getSecret(), {
    expiresIn: "12h",
  });
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ message: "Требуется вход в систему" });
    return;
  }

  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(header.slice(7), getSecret()) as jwt.JwtPayload;
  } catch {
    res.status(401).json({ message: "Сеанс недействителен. Войдите заново" });
    return;
  }

  try {
    const result = await pool.query(
      `SELECT id, login, full_name, role, is_active, must_change_password, token_version
       FROM users WHERE id = $1`,
      [Number(payload.sub)]
    );
    const row = result.rows[0];

    if (!row || !row.is_active || row.token_version !== payload.tv) {
      res.status(401).json({ message: "Сеанс недействителен. Войдите заново" });
      return;
    }

    req.user = {
      id: row.id,
      login: row.login,
      fullName: row.full_name,
      role: row.role,
      mustChangePassword: row.must_change_password,
    };
    next();
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Ошибка сервера" });
  }
}

export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ message: "Недостаточно прав" });
      return;
    }
    next();
  };
}
export const ROLES: Role[] = ["admin", "manager", "accountant", "director"];

export function requirePasswordChanged(req: Request, res: Response, next: NextFunction) {
  if (req.user?.mustChangePassword) {
    res.status(403).json({
      code: "PASSWORD_CHANGE_REQUIRED",
      message: "Необходимо сменить временный пароль",
    });
    return;
  }
  next();
}