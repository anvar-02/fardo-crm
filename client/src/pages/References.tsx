import { useState } from "react";
import type { User } from "../api";
import DictionaryTab, { type FieldDef } from "./references/DictionaryTab";
import ServicesTab from "./references/ServicesTab";

type TabId = "services" | "categories" | "legal" | "payments";

const TABS: { id: TabId; label: string }[] = [
  { id: "services", label: "Услуги" },
  { id: "categories", label: "Категории услуг" },
  { id: "legal", label: "ОПФ" },
  { id: "payments", label: "Способы оплаты" },
];

const CATEGORY_FIELDS: FieldDef[] = [{ key: "name", label: "Название", required: true }];

const LEGAL_FIELDS: FieldDef[] = [
  { key: "name", label: "Сокращение", required: true },
  { key: "fullName", label: "Полное название" },
];

const PAYMENT_FIELDS: FieldDef[] = [
  { key: "name", label: "Название", required: true },
  { key: "details", label: "Реквизиты", multiline: true },
  { key: "comment", label: "Комментарий", multiline: true },
];

export default function References({ currentUser }: { currentUser: User }) {
  const canEdit = currentUser.role === "admin";
  const [tab, setTab] = useState<TabId>("services");

  return (
    <>
      <h1>Справочники и услуги</h1>
      {!canEdit && <p className="muted">Просмотр: изменять справочники может администратор.</p>}

      <div className="tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={"tab" + (tab === t.id ? " active" : "")}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "services" && <ServicesTab canEdit={canEdit} />}
      {tab === "categories" && (
        <DictionaryTab
          key="categories"
          endpoint="/service-categories"
          fields={CATEGORY_FIELDS}
          canEdit={canEdit}
          addLabel="Добавить категорию"
          dialogTitle="Новая категория"
        />
      )}
      {tab === "legal" && (
        <DictionaryTab
          key="legal"
          endpoint="/legal-forms"
          fields={LEGAL_FIELDS}
          canEdit={canEdit}
          addLabel="Добавить ОПФ"
          dialogTitle="Новая ОПФ"
        />
      )}
      {tab === "payments" && (
        <DictionaryTab
          key="payments"
          endpoint="/payment-methods"
          fields={PAYMENT_FIELDS}
          canEdit={canEdit}
          addLabel="Добавить способ оплаты"
          dialogTitle="Новый способ оплаты"
        />
      )}
    </>
  );
}