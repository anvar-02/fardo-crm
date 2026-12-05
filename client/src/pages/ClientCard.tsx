import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../api";
import {
  clientStatusBadge,
  clientStatusNames,
  clientTypeNames,
  type Client,
  type ClientStatus,
} from "../clientTypes";
import { formatDate, formatTimestamp } from "../format";

export default function ClientCard() {
  const { id } = useParams();
  const [client, setClient] = useState<Client | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await api<{ client: Client }>(`/clients/${id}`);
      setClient(data.client);
      setError("");
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setNotFound(true);
      else setError(e instanceof Error ? e.message : "Не удалось загрузить клиента");
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function changeStatus(status: ClientStatus) {
    if (
      status === "archived" &&
      !window.confirm("Перенести клиента в архив? Данные и история сохранятся.")
    ) {
      return;
    }
    setError("");
    try {
      await api(`/clients/${id}`, { method: "PATCH", body: { status } });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось изменить статус");
    }
  }

  if (notFound) {
    return (
      <>
        <Link to="/clients">← Клиенты</Link>
        <h1>Клиент не найден</h1>
        <p className="muted">Такого клиента нет, или у вас нет доступа к его карточке.</p>
      </>
    );
  }

  if (!client) {
    return error ? <div className="error">{error}</div> : <p className="muted">Загрузка…</p>;
  }

  const isLegal = client.type === "legal";

  return (
    <>
      <Link to="/clients">← Клиенты</Link>

      <div className="page-header card-header">
        <div>
          <h1>{client.name}</h1>
          <span className={`badge ${clientStatusBadge[client.status]}`}>
            {clientStatusNames[client.status]}
          </span>
          <span className="badge badge-gray">{clientTypeNames[client.type]}</span>
        </div>
        {client.canEdit && (
          <div className="header-actions">
            <select
              className="select"
              value={client.status}
              onChange={(e) => changeStatus(e.target.value as ClientStatus)}
            >
              {(Object.keys(clientStatusNames) as ClientStatus[]).map((s) => (
                <option key={s} value={s}>
                  {clientStatusNames[s]}
                </option>
              ))}
            </select>
            <Link className="btn-outline btn-link" to={`/clients/${client.id}/edit`}>
              Изменить
            </Link>
          </div>
        )}
      </div>

      {error && <div className="error">{error}</div>}

      <div className="card">
        <dl className="info-grid">
          {isLegal && (
            <>
              <dt>ОПФ</dt>
              <dd>{client.legalFormName ?? "—"}</dd>
              <dt>Руководитель</dt>
              <dd>{client.headName || "—"}</dd>
            </>
          )}
          <dt>ИНН</dt>
          <dd>{client.inn || "—"}</dd>
          <dt>{isLegal ? "Юридический адрес" : "Адрес"}</dt>
          <dd>{client.address || "—"}</dd>
          <dt>Телефон</dt>
          <dd>{client.phone || "—"}</dd>
          <dt>Email</dt>
          <dd>{client.email || "—"}</dd>
          {!isLegal && (
            <>
              <dt>Паспорт выдан</dt>
              <dd>{formatDate(client.passportIssuedAt)}</dd>
              <dt>Паспорт действителен до</dt>
              <dd>{formatDate(client.passportExpiresAt)}</dd>
            </>
          )}
          <dt>Ответственные менеджеры</dt>
          <dd>{client.managers.map((m) => m.fullName).join(", ") || "Не назначены"}</dd>
          <dt>Создан</dt>
          <dd>{formatTimestamp(client.createdAt)}</dd>
          <dt>Изменён</dt>
          <dd>{formatTimestamp(client.updatedAt)}</dd>
        </dl>
      </div>

      <div className="card">
        <h2 className="card-title">Связанные данные</h2>
        <p className="muted">
          Сделки, договоры, документы, начисления, оплаты и долг клиента появятся здесь по мере
          разработки соответствующих разделов.
        </p>
      </div>
    </>
  );
}