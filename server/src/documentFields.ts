import Docxtemplater from "docxtemplater";
import PizZip from "pizzip";

export type TemplateKind = "contract_individual" | "contract_legal" | "invoice" | "act";

export const TEMPLATE_KINDS: { kind: TemplateKind; title: string }[] = [
  { kind: "contract_individual", title: "Договор для физических лиц" },
  { kind: "contract_legal", title: "Договор для юридических лиц" },
  { kind: "invoice", title: "Счёт на оплату" },
  { kind: "act", title: "Акт оказанных услуг" },
];

export interface FieldInfo {
  tag: string;
  description: string;
  usedIn: TemplateKind[];
  requiredFor: TemplateKind[];
}

const CONTRACTS: TemplateKind[] = ["contract_individual", "contract_legal"];
const EVERY: TemplateKind[] = ["contract_individual", "contract_legal", "invoice", "act"];
const INVOICE_AND_ACT: TemplateKind[] = ["invoice", "act"];

const f = (
  tag: string,
  description: string,
  usedIn: TemplateKind[],
  requiredFor: TemplateKind[] = []
): FieldInfo => ({ tag, description, usedIn, requiredFor });

export const ALL_FIELDS: FieldInfo[] = [
  // Клиент, услуга и договор: общие для всех документов.
  f("client_name", "ФИО клиента или название организации", EVERY, EVERY),
  f("client_inn", "ИНН клиента", EVERY),
  f("client_address", "Адрес (для юридических лиц: юридический адрес)", EVERY),
  f("client_phone", "Телефон клиента", EVERY),
  f("client_email", "Email клиента", EVERY),
  f("legal_form", "ОПФ (только для юридических лиц)", EVERY),
  f("head_name", "Руководитель (только для юридических лиц)", EVERY),
  f("passport_issued_at", "Паспорт: дата выдачи (только для физических лиц)", EVERY),
  f("passport_expires_at", "Паспорт: действителен до (только для физических лиц)", EVERY),
  f("contract_number", "Номер договора", EVERY, CONTRACTS),
  f("service_name", "Название услуги", EVERY, EVERY),
  f("currency", "Валюта (TJS)", EVERY),

  // Договор.
  f("contract_date", "Дата формирования договора", CONTRACTS),
  f("billing_type", "Тип оплаты: разовая или ежемесячная", CONTRACTS),
  f("price", "Цена, например 1 500,00", CONTRACTS, CONTRACTS),
  f("price_period", "«в месяц» или «единовременно»", CONTRACTS),
  f("billing_terms", "Условие начисления одной фразой", CONTRACTS),
  f("payment_term_days", "Срок оплаты, дней после начисления", CONTRACTS),
  f("start_date", "Дата начала договора", CONTRACTS),
  f("end_date", "Дата окончания договора", CONTRACTS),
  f("validity_period", "Срок действия одной фразой: «с … по …»", CONTRACTS),
  f("manager_names", "Ответственные менеджеры", CONTRACTS),
  f("comment", "Комментарий к договору", CONTRACTS),

  // Счёт и акт.
  f("contract_start_date", "Дата начала договора", INVOICE_AND_ACT),
  f("amount", "Сумма, например 1 500,00", INVOICE_AND_ACT, INVOICE_AND_ACT),

  // Счёт.
  f("invoice_number", "Номер счёта", ["invoice"], ["invoice"]),
  f("invoice_date", "Дата счёта", ["invoice"]),
  f("due_date", "Срок оплаты", ["invoice"]),
  f("period_label", "Расчётный период: «декабрь 2026» или «Разовая услуга»", ["invoice"]),
  f("payment_details", "Реквизиты для оплаты из справочника способов оплаты", ["invoice"]),

  // Акт.
  f("act_number", "Номер акта", ["act"], ["act"]),
  f("act_date", "Дата акта", ["act"]),
  f("period_from", "Начало периода", ["act"]),
  f("period_to", "Конец периода", ["act"]),
  f("period", "Период одной фразой: «с … по …»", ["act"]),
  f("charges_list", "Список начислений, каждое с новой строки", ["act"]),
  f("charges_count", "Количество начислений", ["act"]),
];

function explain(error: any): string {
  const list = error?.properties?.errors;
  const items: string[] = Array.isArray(list)
    ? list.map((e: any) => e?.properties?.explanation ?? e?.message)
    : [error?.properties?.explanation ?? error?.message];
  return items.filter(Boolean).join("; ");
}

// Возвращает список ошибок шаблона. Пустой список означает, что шаблон подходит.
export function inspectTemplate(buffer: Buffer, kind: TemplateKind): string[] {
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
  const allowed = ALL_FIELDS.filter((field) => field.usedIn.includes(kind));
  const known = new Set(allowed.map((field) => field.tag));

  const errors: string[] = [];
  const unknown = [...found].filter((tag) => !known.has(tag));
  if (unknown.length > 0) {
    errors.push(
      `Неизвестные для этого шаблона поля: ${unknown.map((tag) => `{${tag}}`).join(", ")}`
    );
  }
  const missing = allowed.filter((field) => field.requiredFor.includes(kind) && !found.has(field.tag));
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