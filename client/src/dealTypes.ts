import type { ClientType, ManagerRef } from "./clientTypes";

export type DealStatus = "draft" | "pending" | "approved" | "rejected" | "closed";
export type BillingType = "one_time" | "monthly";
export type DealAction = "submit" | "approve" | "return" | "reject" | "close";

export interface Deal {
  id: number;
  clientId: number;
  clientName: string;
  clientType: ClientType;
  serviceId: number;
  serviceName: string;
  billingType: BillingType;
  standardPrice: string;
  price: string;
  priceComment: string;
  startDate: string;
  endDate: string | null;
  comment: string;
  status: DealStatus;
  managers: ManagerRef[];
  createdAt: string;
  updatedAt: string;
  canEdit: boolean;
  allowedActions: DealAction[];
}

export interface DealEvent {
  id: number;
  createdAt: string;
  userName: string;
  action: string;
  fromStatus: DealStatus | null;
  toStatus: DealStatus;
  comment: string;
}

export const dealStatusNames: Record<DealStatus, string> = {
  draft: "Черновик",
  pending: "На согласовании",
  approved: "Согласована",
  rejected: "Отклонена",
  closed: "Закрыта",
};

export const dealStatusBadge: Record<DealStatus, string> = {
  draft: "badge-blue",
  pending: "badge-amber",
  approved: "badge-green",
  rejected: "badge-red",
  closed: "badge-gray",
};

export const billingNames: Record<BillingType, string> = {
  one_time: "Разовая",
  monthly: "Ежемесячная",
};

export const dealActionButtons: Record<DealAction, string> = {
  submit: "Отправить на согласование",
  approve: "Согласовать",
  return: "Вернуть на доработку",
  reject: "Отклонить",
  close: "Закрыть сделку",
};

export const dealEventNames: Record<string, string> = {
  create: "Сделка создана",
  submit: "Отправлена на согласование",
  approve: "Согласована",
  return: "Возвращена на доработку",
  reject: "Отклонена",
  close: "Закрыта",
};