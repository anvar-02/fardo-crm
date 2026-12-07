import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError, type User } from "../api";
import {
  clientStatusBadge,
  clientStatusNames,
  clientTypeNames,
  type Client,
  type ClientStatus,
} from "../clientTypes";
import { dealStatusBadge, dealStatusNames, type Deal } from "../dealTypes";
import { formatDate, formatMoney, formatTimestamp } from "../format";
import ClientFinance from "./ClientFinance";

export default function ClientCard({ currentUser }: { currentUser: User }) {
  const { id } = useParams();
  const [client, setClient] = useState<Client | null>(null);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await api<{ client: Client }>(`/clients/${id}`);
      setClient(data.client);
      setError("");
      const dealsData = await api<{ deals: Deal[] }>(`/deals?clientId=${id}&limit=100`);
      setDeals(dealsData.deals);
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
  const canCreateDeal = client.canEdit && client.status !== "archived";
  const canSeeHistory = currentUser.role === "admin" || currentUser.role === "director";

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

      {canSeeHistory && (
        <p>
          <Link to={`/audit?entityType=client&entityId=${client.id}`}>История изменений клиента</Link>
        </p>
      )}

      <div className="card">
        <div className="page-header">
          <h2 className="card-title">Сделки</h2>
          {canCreateDeal && (
            <Link className="btn-primary btn-link" to={`/deals/new?clientId=${client.id}`}>
              Создать сделку
            </Link>
          )}
        </div>
        {deals.length === 0 ? (
          <p className="muted">У клиента пока нет сделок.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>№</th>
                <th>Услуга</th>
                <th className="num">Цена, TJS</th>
                <th>Статус</th>
              </tr>
            </thead>
            <tbody>
              {deals.map((d) => (
                <tr key={d.id}>
                  <td>
                    <Link to={`/deals/${d.id}`}>№{d.id}</Link>
                  </td>
                  <td>{d.serviceName}</td>
                  <td className="num">{formatMoney(d.price)}</td>
                  <td>
                    <span className={`badge ${dealStatusBadge[d.status]}`}>
                      {dealStatusNames[d.status]}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ClientFinance
        clientId={client.id}
        clientName={client.name}
        canRegister={currentUser.role === "admin" || currentUser.role === "accountant"}
      />
    </>
  );
}