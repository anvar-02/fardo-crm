import type { Role } from "./api";

export interface NavItem {
  path: string;
  label: string;
  roles: Role[];
}

const ALL: Role[] = ["admin", "manager", "accountant", "director"];

export const navItems: NavItem[] = [
  { path: "/", label: "Дашборд", roles: ALL },
  { path: "/clients", label: "Клиенты", roles: ALL },
  { path: "/deals", label: "Сделки", roles: ALL },
  { path: "/contracts", label: "Договоры", roles: ALL },
  { path: "/billing", label: "Начисления и счета", roles: ALL },
  { path: "/invoices", label: "Счета", roles: ALL },
  { path: "/acts", label: "Акты", roles: ALL },
  { path: "/payments", label: "Оплаты и долги", roles: ALL },
  { path: "/reports", label: "Отчёты", roles: ALL },
  { path: "/references", label: "Справочники и услуги", roles: ALL },
  { path: "/templates", label: "Шаблоны документов", roles: ["admin"] },
  { path: "/import", label: "Импорт", roles: ["admin", "director"] },
  { path: "/audit", label: "Журнал действий", roles: ["admin", "director"] },
  { path: "/users", label: "Пользователи", roles: ["admin", "director"] },
];