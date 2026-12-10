import fs from "node:fs/promises";
import path from "node:path";
import { pool } from "./db.js";
import {
  explainTemplateError,
  renderDocx,
  TEMPLATE_KINDS,
  type TemplateKind,
} from "./documentFields.js";
import { convertDocxToPdf } from "./pdf.js";
import { removeFile, saveFile, storagePath } from "./storage.js";

// Ошибка, текст которой можно показать пользователю.
export class DocumentError extends Error {
  status: number;

  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}

const MONTHS = [
  "январь",
  "февраль",
  "март",
  "апрель",
  "май",
  "июнь",
  "июль",
  "август",
  "сентябрь",
  "октябрь",
  "ноябрь",
  "декабрь",
];

export function ruDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const [year, month, day] = iso.slice(0, 10).split("-");
  return `${day}.${month}.${year}`;
}

export function ruMoney(value: string): string {
  const [integer, decimals = ""] = String(value).split(".");
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, "\u00A0");
  return `${grouped},${decimals.padEnd(2, "0")}`;
}

// "2026-12-01" -> "декабрь 2026"
export function ruPeriod(iso: string): string {
  const [year, month] = iso.split("-");
  return `${MONTHS[Number(month) - 1]} ${year}`;
}

export function dash(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value).trim();
  return text === "" ? "—" : text;
}

export function todayDushanbe(): string {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Dushanbe" });
}

// Данные клиента для подстановки в любой документ.
export async function clientData(clientId: number): Promise<Record<string, string>> {
  const result = await pool.query(
    `SELECT c.name, c.inn, c.address, c.phone, c.email, c.head_name,
            lf.name AS legal_form,
            to_char(c.passport_issued_at, 'DD.MM.YYYY') AS passport_issued_at,
            to_char(c.passport_expires_at, 'DD.MM.YYYY') AS passport_expires_at
     FROM clients c
     LEFT JOIN legal_forms lf ON lf.id = c.legal_form_id
     WHERE c.id = $1`,
    [clientId]
  );
  const c = result.rows[0];
  return {
    client_name: dash(c?.name),
    client_inn: dash(c?.inn),
    client_address: dash(c?.address),
    client_phone: dash(c?.phone),
    client_email: dash(c?.email),
    legal_form: dash(c?.legal_form),
    head_name: dash(c?.head_name),
    passport_issued_at: dash(c?.passport_issued_at),
    passport_expires_at: dash(c?.passport_expires_at),
  };
}

export interface StoredFiles {
  templateId: number;
  docxName: string;
  pdfName: string | null;
  warning: string;
}

// Заполняет действующий шаблон, сохраняет DOCX и пытается получить PDF.
// Если PDF не получился, документ всё равно создаётся (только DOCX) с предупреждением.
export async function renderAndStore(
  kind: TemplateKind,
  data: Record<string, string>
): Promise<StoredFiles> {
  const title = TEMPLATE_KINDS.find((k) => k.kind === kind)?.title ?? kind;

  const found = await pool.query(
    "SELECT id, storage_name FROM document_templates WHERE kind = $1 AND is_active",
    [kind]
  );
  const template = found.rows[0];
  if (!template) {
    throw new DocumentError(
      `Не загружен действующий шаблон «${title}». Загрузите его в разделе «Шаблоны документов».`
    );
  }

  let buffer: Buffer;
  try {
    buffer = await fs.readFile(storagePath("templates", template.storage_name));
  } catch {
    throw new DocumentError("Файл шаблона не найден на сервере. Загрузите шаблон заново.");
  }

  let rendered: Buffer;
  try {
    rendered = renderDocx(buffer, data);
  } catch (error) {
    throw new DocumentError(`Не удалось заполнить шаблон: ${explainTemplateError(error)}`, 422);
  }

  const docxName = await saveFile("documents", "docx", rendered);

  let pdfName: string | null = null;
  let warning = "";
  try {
    const pdfPath = await convertDocxToPdf(storagePath("documents", docxName));
    pdfName = path.basename(pdfPath);
  } catch (error) {
    console.error("Не удалось создать PDF:", error);
    warning =
      "PDF не создан: LibreOffice не найден или не запустился. Документ доступен в формате DOCX.";
  }

  return { templateId: template.id, docxName, pdfName, warning };
}

export async function discardFiles(files: { docxName: string; pdfName: string | null }) {
  await removeFile("documents", files.docxName);
  if (files.pdfName) await removeFile("documents", files.pdfName);
}