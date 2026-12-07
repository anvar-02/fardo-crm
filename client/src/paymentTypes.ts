export interface Payment {
  id: number;
  clientId: number;
  clientName: string;
  contractId: number | null;
  contractNumber: string | null;
  chargeId: number | null;
  amount: string;
  allocated: string;
  advance: string;
  paidAt: string;
  methodName: string;
  recipient: string;
  comment: string;
  status: "posted" | "cancelled";
  cancelReason: string;
  cancelledByName: string | null;
  cancelledAt: string | null;
  createdByName: string | null;
  createdAt: string;
  canCancel: boolean;
}

export interface PaymentAllocation {
  id: number;
  amount: string;
  chargeId: number;
  contractId: number;
  contractNumber: string;
  kind: "one_time" | "monthly";
  period: string;
}

export interface FinanceSummary {
  charged: string;
  paid: string;
  balance: string;
  overdue: string;
  overdueCount: number;
  maxDays: number;
  advance: string | null;
}

export interface Debtor {
  clientId: number;
  clientName: string;
  chargesCount: number;
  debt: string;
  maxDays: number;
  oldestDue: string;
  advance: string;
}