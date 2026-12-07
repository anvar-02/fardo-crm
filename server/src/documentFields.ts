import Docxtemplater from "docxtemplater";
import PizZip from "pizzip";

export type TemplateKind = "contract_individual" | "contract_legal";

export const TEMPLATE_KINDS: { kind: TemplateKind; title: string }[] = [
  { kind: "contract_individual", title: "Договор для физических лиц" },
  { kind: "contract_legal", title: "Договор для юридических лиц" },
];

export interface FieldInfo {
  tag: string;
  description: string;
  required: boolean;
}

const f = (tag: string, description: string, required = false): FieldInfo => ({
  tag,
  description,
  required,
});

export const CONTRACT_FIELDS: FieldInfo[] = [
  f("contract_number", "Номер договора", true),
  f("contract_date", "Дата формирования документа"),
  f("client_name", "ФИО клиента или название организации", true),
  f("client_inn", "ИНН клиента"),
  f("client_address", "Адрес (для юридических лиц: юридический адрес)"),
  f("client_phone", "Телефон клиента"),
  f("client_email", "Email клиента"),
  f("legal_form", "ОПФ (только для юридических лиц)"),
  f("head_name", "Руководитель (только для юридических лиц)"),
  f("passport_issued_at", "Паспорт: дата выдачи (только для физических лиц)"),
  f("passport_expires_at", "Паспорт: действителен до (только для физических лиц)"),
  f("service_name", "Название услуги", true),
  f("billing_type", "Тип оплаты: разовая или ежемесячная"),
  f("price", "Цена, например 1 500,00", true),
  f("currency", "Валюта (TJS)"),
  f("price_period", "«в месяц» или «единовременно»"),
  f("billing_terms", "Условие начисления одной фразой"),
  f("payment_term_days", "Срок оплаты, дней после начисления"),
  f("start_date", "Дата начала договора"),
  f("end_date", "Дата окончания договора"),
  f("validity_period", "Срок действия одной фразой: «с … по …»"),
  f("manager_names", "Ответственные менеджеры"),
  f("comment", "Комментарий к договору"),
];

function explain(error: any): string {
  const list = error?.properties?.errors;
  const items: string[] = Array.isArray(list)
    ? list.map((e: any) => e?.properties?.explanation ?? e?.message)
    : [error?.properties?.explanation ?? error?.message];
  return items.filter(Boolean).join("; ");
}

// Возвращает список ошибок шаблона. Пустой список означает, что шаблон подходит.
export function inspectTemplate(buffer: Buffer, fields: FieldInfo[] = CONTRACT_FIELDS): string[] {
  let zip: PizZip;
  try {
    zip = new PizZip(buffer);
  } catch {
    return ["Файл не является документом Word (.docx)"];
  }
  if (!zip.file("word/document.xml")) {
    return ["Файл не является документом Word (.docx)"];
  }

  let text: string;
  try {
    const doc = new Docxtemplater(zip, {
      paragraphLoop: true,
      linebreaks: true,
      errorLogging: false,
    });
    text = doc.getFullText();
  } catch (error) {
    return [
      `Ошибка в полях подстановки: ${explain(error)}. Проверьте, что каждая скобка { закрыта скобкой }.`,
    ];
  }

  const found = new Set(
    [...text.matchAll(/\{([^{}]+)\}/g)].map((match) => match[1].trim())
  );
  const known = new Set(fields.map((field) => field.tag));

  const errors: string[] = [];
  const unknown = [...found].filter((tag) => !known.has(tag));
  if (unknown.length > 0) {
    errors.push(`Неизвестные поля: ${unknown.map((tag) => `{${tag}}`).join(", ")}`);
  }
  const missing = fields.filter((field) => field.required && !found.has(field.tag));
  if (missing.length > 0) {
    errors.push(
      `Не хватает обязательных полей: ${missing.map((field) => `{${field.tag}}`).join(", ")}`
    );
  }
  return errors;
}

export function renderDocx(template: Buffer, data: Record<string, string>): Buffer {
  const zip = new PizZip(template);
  const doc = new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    errorLogging: false,
    nullGetter: () => "",
  });
  doc.render(data);
  return doc.getZip().generate({ type: "nodebuffer", compression: "DEFLATE" });
}

export { explain as explainTemplateError };