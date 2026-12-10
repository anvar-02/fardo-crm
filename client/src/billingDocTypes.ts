export interface LatestDocument {
  id: number;
  version: number;
  hasPdf: boolean;
  createdAt: string;
}

export interface DocumentVersion {
  id: number;
  version: number;
  hasPdf: boolean;
  createdAt: string;
  templateVersion: number;
  generatedByName: string | null;
}

export interface Invoice {
  id: number;
  number: string;
  chargeId: number;
  contractId: number;
  contractNumber: string;
  clientId: number;
  clientName: string;
  amount: string;
  issueDate: string;
  dueDate: string;
  annulled: boolean;
  latestDocument: LatestDocument | null;
}

export interface Act {
  id: number;
  number: string;
  contractId: number;
  contractNumber: string;
  clientId: number;
  clientName: string;
  serviceName: string;
  periodFrom: string;
  periodTo: string;
  amount: string;
  status: "active" | "cancelled";
  cancelReason: string;
  createdAt: string;
  createdByName: string | null;
  latestDocument: LatestDocument | null;
  canWork: boolean;
  canCancel: boolean;
}

export interface ActCharge {
  id: number;
  kind: "one_time" | "monthly";
  period: string;
  amount: string;
}