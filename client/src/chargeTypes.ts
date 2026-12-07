export type ChargeState = "unpaid" | "partial" | "overdue" | "paid" | "cancelled";

export interface Charge {
  id: number;
  contractId: number;
  contractNumber: string;
  serviceName: string;
  clientId: number;
  clientName: string;
  kind: "one_time" | "monthly";
  period: string;
  chargeDate: string;
  dueDate: string;
  amount: string;
  paid: string;
  balance: string;
  state: ChargeState;
  daysOverdue: number;
  cancelReason: string;
  source: "auto" | "manual";
  createdAt: string;
  canCancel: boolean;
}

export interface ChargeAllocation {
  id: number;
  amount: string;
  paymentId: number;
  paidAt: string;
  methodName: string;
  status: "posted" | "cancelled";
  comment: string;
}

export const chargeStateNames: Record<ChargeState, string> = {
  unpaid: "Ожидает оплаты",
  partial: "Частично оплачено",
  overdue: "Просрочено",
  paid: "Оплачено",
  cancelled: "Отменено",
};

export const chargeStateBadge: Record<ChargeState, string> = {
  unpaid: "badge-blue",
  partial: "badge-amber",
  overdue: "badge-red",
  paid: "badge-green",
  cancelled: "badge-gray",
};

export function daysWord(days: number): string {
  const mod100 = days % 100;
  const mod10 = days % 10;
  if (mod100 >= 11 && mod100 <= 14) return "дней";
  if (mod10 === 1) return "день";
  if (mod10 >= 2 && mod10 <= 4) return "дня";
  return "дней";
}