let apiBase = "/api";
const TOKEN_KEY = "fardo_token";

export function setApiBase(serverUrl: string) {
  apiBase = serverUrl ? `${serverUrl}/api` : "/api";
}

export type Role = "admin" | "manager" | "accountant" | "director";

export interface User {
  id: number;
  login: string;
  fullName: string;
  role: Role;
  mustChangePassword: boolean;
}

export const roleNames: Record<Role, string> = {
  admin: "Администратор",
  manager: "Менеджер",
  accountant: "Бухгалтер",
  director: "Руководитель",
};

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError("Нет связи с сервером", 0);
  }

  const data = await response.json().catch(() => ({}));

  if (response.status === 401 && path !== "/auth/login" && unauthorizedHandler) {
    unauthorizedHandler();
  }

  if (!response.ok) {
    throw new ApiError(data.message ?? "Ошибка запроса", response.status, data.code);
  }
  return data as T;
}