import { roleNames, type Role } from "./api";
import { clientStatusNames, type ClientStatus } from "./clientTypes";
import { contractStatusNames, type ContractStatus } from "./contractTypes";
import { dealStatusNames, type DealStatus } from "./dealTypes";
import { formatDate, formatMoney } from "./format";

export const entityTypeNames: Record<string, string> = {
  user: "Пользователь",
  client: "Клиент",
  deal: "Сделка",
  contract: "Договор",
  charge: "Начисление",
  payment: "Оплата",
  template: "Шаблон",
  invoice: "Счёт",
  act: "Акт",
};

export const actionNames: Record<string, string> = {
  create: "Создание",
  update: "Изменение",
  status_change: "Смена статуса",
  block: "Блокировка",
  unblock: "Разблокировка",
  change_role: "Смена роли",
  reset_password: "Сброс пароля",
  end_sessions: "Завершение сеансов",
  change_password: "Смена пароля",
  submit: "Отправка на согласование",
  approve: "Согласование / утверждение",
  return: "Возврат на доработку",
  reject: "Отклонение",
  close: "Закрытие",
  cancel: "Отмена",
  complete: "Завершение",
  archive: "Архивирование",
  upload: "Загрузка шаблона",
  generate_document: "Формирование документа",
};

export const fieldNames: Record<string, string> = {
  login: "Логин",
  fullName: "ФИО",
  role: "Роль",
  isActive: "Статус",
  name: "Название / ФИО",
  legalFormName: "ОПФ",
  headName: "Руководитель",
  inn: "ИНН",
  passportIssuedAt: "Паспорт, дата выдачи",
  passportExpiresAt: "Паспорт, действителен до",
  address: "Адрес",
  phone: "Телефон",
  email: "Email",
  status: "Статус",
  managers: "Ответственные менеджеры",
  clientName: "Клиент",
  serviceName: "Услуга",
  standardPrice: "Стандартная цена",
  price: "Цена",
  priceComment: "Комментарий к цене",
  startDate: "Дата начала",
  endDate: "Дата окончания",
  comment: "Комментарий",
  decisionComment: "Комментарий к решению",
  number: "Номер",
  billingDay: "День начисления",
  paymentTermDays: "Срок оплаты",
  version: "Версия",
  fileName: "Файл",
  note: "Комментарий к версии",
  document: "Документ",
  contractNumber: "Договор",
  period: "Период",
  chargeDate: "Дата начисления",
  dueDate: "Срок оплаты",
  amount: "Сумма",
  paidAt: "Дата оплаты",
  methodName: "Способ оплаты",
  recipient: "Получатель",
  allocated: "Погашено начислений",
  advance: "Аванс",
  issueDate: "Дата счёта",
  periodFrom: "Период с",
  periodTo: "Период по",
  chargesCount: "Начислений в акте",
};

export function formatChangeValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  switch (field) {
    case "role":
      return roleNames[value as Role] ?? String(value);
    case "status":
      if (value === "posted") return "Проведена";
      if (value === "cancelled") return "Отменено";
      if (value === "active") return "Действует";
      return (
        clientStatusNames[value as ClientStatus] ??
        dealStatusNames[value as DealStatus] ??
        contractStatusNames[value as ContractStatus] ??
        String(value)
      );
    case "isActive":
      return value ? "Активен" : "Заблокирован";
    case "passportIssuedAt":
    case "passportExpiresAt":
    case "startDate":
    case "endDate":
    case "period":
    case "chargeDate":
    case "dueDate":
    case "paidAt":
    case "issueDate":
    case "periodFrom":
    case "periodTo":
      return formatDate(String(value));
    case "price":
    case "standardPrice":
    case "amount":
    case "allocated":
    case "advance":
      return `${formatMoney(String(value))} TJS`;
    case "paymentTermDays":
      return `${value} дн.`;
    default:
      return String(value);
  }
}