export type ClientType = "individual" | "legal";
export type ClientStatus = "potential" | "active" | "inactive" | "archived";

export interface ManagerRef {
  id: number;
  fullName: string;
}

export interface Client {
  id: number;
  type: ClientType;
  name: string;
  legalFormId: number | null;
  legalFormName: string | null;
  headName: string;
  inn: string;
  passportIssuedAt: string | null;
  passportExpiresAt: string | null;
  address: string;
  phone: string;
  email: string;
  status: ClientStatus;
  managers: ManagerRef[];
  createdAt: string;
  updatedAt: string;
  canEdit: boolean;
}

export const clientTypeNames: Record<ClientType, string> = {
  individual: "Физическое лицо",
  legal: "Юридическое лицо",
};

export const clientStatusNames: Record<ClientStatus, string> = {
  potential: "Потенциальный",
  active: "Активный",
  inactive: "Неактивный",
  archived: "Архивный",
};

export const clientStatusBadge: Record<ClientStatus, string> = {
  potential: "badge-blue",
  active: "badge-green",
  inactive: "badge-gray",
  archived: "badge-gray",
};