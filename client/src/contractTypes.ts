import type { ClientType, ManagerRef } from "./clientTypes";
import type { BillingType } from "./dealTypes";

export type ContractStatus = "draft" | "pending" | "active" | "completed" | "cancelled" | "archived";
export type ContractAction = "submit" | "approve" | "return" | "cancel" | "complete" | "archive";

export interface Contract {
  id: number;
  number: string;
  dealId: number;
  clientId: number;
  clientName: string;
  clientType: ClientType;
  serviceId: number;
  serviceName: string;
  billingType: BillingType;
  price: string;
  startDate: string;
  endDate: string | null;
  billingDay: number | null;
  paymentTermDays: number;
  comment: string;
  status: ContractStatus;
  approvedAt: string | null;
  approvedByName: string | null;
  daysLeft: number | null;
  expiryDays: number;
  managers: ManagerRef[];
  createdAt: string;
  updatedAt: string;
  canEdit: boolean;
  allowedActions: ContractAction[];
}

export interface ContractEvent {
  id: number;
  createdAt: string;
  userName: string;
  action: string;
  fromStatus: ContractStatus | null;
  toStatus: ContractStatus;
  comment: string;
}

export const contractStatusNames: Record<ContractStatus, string> = {
  draft: "Черновик",
  pending: "На согласовании",
  active: "Активный",
  completed: "Завершён",
  cancelled: "Отменён",
  archived: "Архивный",
};

export const contractStatusBadge: Record<ContractStatus, string> = {
  draft: "badge-blue",
  pending: "badge-amber",
  active: "badge-green",
  completed: "badge-gray",
  cancelled: "badge-red",
  archived: "badge-gray",
};

export const contractActionButtons: Record<ContractAction, string> = {
  submit: "Отправить руководителю",
  approve: "Утвердить договор",
  return: "Вернуть на доработку",
  cancel: "Отменить договор",
  complete: "Завершить договор",
  archive: "В архив",
};

export const contractEventNames: Record<string, string> = {
  create: "Договор создан (черновик)",
  submit: "Отправлен на согласование",
  approve: "Утверждён, договор активен",
  return: "Возвращён на доработку",
  cancel: "Отменён",
  complete: "Завершён",
  archive: "Перенесён в архив",
};

// «Истекает» вычисляется, а не хранится: активный договор, до конца которого
// осталось не больше expiryDays дней.
export function expiryInfo(
  contract: Pick<Contract, "status" | "daysLeft" | "expiryDays">
): { text: string; badge: string } | null {
  if (contract.status !== "active" || contract.daysLeft === null) return null;
  if (contract.daysLeft < 0) {
    return { text: `Срок истёк ${-contract.daysLeft} дн. назад`, badge: "badge-red" };
  }
  if (contract.daysLeft <= contract.expiryDays) {
    return {
      text: contract.daysLeft === 0 ? "Истекает сегодня" : `Истекает через ${contract.daysLeft} дн.`,
      badge: "badge-amber",
    };
  }
  return null;
}