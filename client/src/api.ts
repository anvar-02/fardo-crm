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

function authHeaders(): Record<string, string> {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function send(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(`${apiBase}${path}`, init);
  } catch {
    throw new ApiError("Нет связи с сервером", 0);
  }
}

function handleUnauthorized(response: Response, path: string) {
  if (response.status === 401 && path !== "/auth/login" && unauthorizedHandler) {
    unauthorizedHandler();
  }
}

async function parse<T>(response: Response, path: string): Promise<T> {
  const data = await response.json().catch(() => ({}));
  handleUnauthorized(response, path);
  if (!response.ok) {
    throw new ApiError(data.message ?? "Ошибка запроса", response.status, data.code);
  }
  return data as T;
}

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const headers: Record<string, string> = { ...authHeaders() };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  const response = await send(path, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  return parse<T>(response, path);
}

// Загрузка файла: тело запроса это сам файл, имя передаётся в заголовке.
export async function apiUpload<T>(path: string, file: File): Promise<T> {
  const response = await send(path, {
    method: "POST",
    headers: {
      ...authHeaders(),
      "Content-Type": file.type || "application/octet-stream",
      "X-File-Name": encodeURIComponent(file.name),
    },
    body: file,
  });
  return parse<T>(response, path);
}

// Скачивание файла с проверкой прав: токен передаётся в заголовке, а не в адресе.
export async function apiDownload(path: string, fileName: string): Promise<void> {
  const response = await send(path, { headers: authHeaders() });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    handleUnauthorized(response, path);
    throw new ApiError(data.message ?? "Не удалось скачать файл", response.status);
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}