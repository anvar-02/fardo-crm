import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError, type User } from "../api";
import { contractStatusBadge, contractStatusNames, type Contract } from "../contractTypes";
import {
  billingNames,
  dealActionButtons,
  dealEventNames,
  dealStatusBadge,
  dealStatusNames,
  type Deal,
  type DealAction,
  type DealEvent,
} from "../dealTypes";
import DecisionDialog from "../DecisionDialog";
import { formatDate, formatMoney, formatTimestamp } from "../format";

const dialogTitles: Partial<Record<DealAction, string>> = {
  approve: "Согласовать сделку",
  return: "Вернуть на доработку",
  reject: "Отклонить сделку",
};

export default function DealCard({ currentUser }: { currentUser: User }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [deal, setDeal] = useState<Deal | null>(null);
  const [events, setEvents] = useState<DealEvent[]>([]);
  const [contract, setContract] = useState<Contract | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<DealAction | null>(null);
  const [creatingContract, setCreatingContract] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api<{ deal: Deal; events: DealEvent[] }>(`/deals/${id}`);
      setDeal(data.deal);
      setEvents(data.events);
      setError("");

      const contracts = await api<{ contracts: Contract[] }>(`/contracts?dealId=${id}&limit=10`);
      setContract(contracts.contracts.find((c) => c.status !== "cancelled") ?? null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setNotFound(true);
      else setError(e instanceof Error ? e.message : "Не удалось загрузить сделку");
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function perform(action: DealAction, comment: string) {
    await api(`/deals/${id}/transition`, { method: "POST", body: { action, comment } });
    await load();
  }

  function onAction(action: DealAction) {
    if (action === "approve" || action === "return" || action === "reject") {
      setDialog(action);
      return;
    }
    const text =
      action === "submit"
        ? "Отправить сделку на согласование?"
        : "Закрыть сделку? Это действие нельзя отменить.";
    if (!window.confirm(text)) return;
    setError("");
    perform(action, "").catch((e) =>
      setError(e instanceof Error ? e.message : "Не удалось выполнить действие")
    );
  }

  async function createContract() {
    setError("");
    setCreatingContract(true);
    try {
      const data = await api<{ contract: Contract }>("/contracts", {
        method: "POST",
        body: { dealId: Number(id) },
      });
      navigate(`/contracts/${data.contract.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось создать договор");
      setCreatingContract(false);
    }
  }

  if (notFound) {
    return (
      <>
        <Link to="/deals">← Сделки</Link>
        <h1>Сделка не найдена</h1>
        <p className="muted">Такой сделки нет, или у вас нет доступа к ней.</p>
      </>
    );
  }

  if (!deal) {
    return error ? <div className="error">{error}</div> : <p className="muted">Загрузка…</p>;
  }

  const custom = deal.price !== deal.standardPrice;
  const canCreateContract = currentUser.role === "admin" || currentUser.role === "manager";
  const actionClass = (action: DealAction) =>
    action === "submit" || action === "approve"
      ? "btn-primary"
      : action === "reject"
        ? "btn-danger"
        : "btn-outline";

  return (
    <>
      <Link to="/deals">← Сделки</Link>

      <div className="page-header card-header">
        <div>
          <h1>Сделка №{deal.id}</h1>
          <span className={`badge ${dealStatusBadge[deal.status]}`}>{dealStatusNames[deal.status]}</span>
          {custom && <span className="badge badge-amber">Индивидуальная цена</span>}
        </div>
        {deal.canEdit && (
          <Link className="btn-outline btn-link" to={`/deals/${deal.id}/edit`}>
            Изменить
          </Link>
        )}
      </div>

      {error && <div className="error">{error}</div>}

      <div className="card">
        <dl className="info-grid">
          <dt>Клиент</dt>
          <dd>
            <Link to={`/clients/${deal.clientId}`}>{deal.clientName}</Link>
          </dd>
          <dt>Услуга</dt>
          <dd>{deal.serviceName}</dd>
          <dt>Тип оплаты</dt>
          <dd>{billingNames[deal.billingType]}</dd>
          <dt>Стандартная цена</dt>
          <dd>{formatMoney(deal.standardPrice)} TJS</dd>
          <dt>Цена сделки</dt>
          <dd>
            <strong>{formatMoney(deal.price)} TJS</strong>
          </dd>
          {custom && (
            <>
              <dt>Комментарий к цене</dt>
              <dd>{deal.priceComment}</dd>
            </>
          )}
          <dt>Дата начала</dt>
          <dd>{formatDate(deal.startDate)}</dd>
          <dt>Дата окончания</dt>
          <dd>{formatDate(deal.endDate)}</dd>
          <dt>Ответственные менеджеры</dt>
          <dd>{deal.managers.map((m) => m.fullName).join(", ") || "Не назначены"}</dd>
          <dt>Комментарий</dt>
          <dd>{deal.comment || "—"}</dd>
          <dt>Создана</dt>
          <dd>{formatTimestamp(deal.createdAt)}</dd>
        </dl>
      </div>

      {deal.allowedActions.length > 0 && (
        <div className="card">
          <h2 className="card-title">Действия</h2>
          {deal.allowedActions.includes("submit") && (
            <p className="muted">
              {custom
                ? "Цена отличается от стандартной: сделка уйдёт на согласование руководителю."
                : "Цена стандартная: согласование руководителя не требуется, сделка станет согласованной сразу."}
            </p>
          )}
          <div className="action-bar">
            {deal.allowedActions.map((action) => (
              <button key={action} className={actionClass(action)} onClick={() => onAction(action)}>
                {dealActionButtons[action]}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        <h2 className="card-title">Договор</h2>
        {contract ? (
          <p>
            <Link to={`/contracts/${contract.id}`}>Договор {contract.number}</Link>{" "}
            <span className={`badge ${contractStatusBadge[contract.status]}`}>
              {contractStatusNames[contract.status]}
            </span>
          </p>
        ) : deal.status === "approved" ? (
          canCreateContract ? (
            <>
              <p className="muted">Сделка согласована. Теперь можно сформировать черновик договора.</p>
              <button className="btn-primary" onClick={createContract} disabled={creatingContract}>
                {creatingContract ? "Создание…" : "Сформировать договор"}
              </button>
            </>
          ) : (
            <p className="muted">Договор по этой сделке ещё не сформирован.</p>
          )
        ) : (
          <p className="muted">Договор можно сформировать после согласования сделки.</p>
        )}
      </div>

      <div className="card">
        <h2 className="card-title">История</h2>
        <ul className="timeline">
          {events.map((e) => (
            <li key={e.id}>
              <strong>{dealEventNames[e.action] ?? e.action}</strong>
              {e.fromStatus && (
                <span className="muted">
                  {" "}
                  ({dealStatusNames[e.fromStatus]} → {dealStatusNames[e.toStatus]})
                </span>
              )}
              <div className="muted small">
                {formatTimestamp(e.createdAt)}, {e.userName}
              </div>
              {e.comment && <div>{e.comment}</div>}
            </li>
          ))}
        </ul>
      </div>

      {dialog && (
        <DecisionDialog
          title={dialogTitles[dialog] ?? dealActionButtons[dialog]}
          confirmLabel={dealActionButtons[dialog]}
          required={dialog === "return" || dialog === "reject"}
          danger={dialog === "reject"}
          onClose={() => setDialog(null)}
          onSubmit={async (comment) => {
            await perform(dialog, comment);
            setDialog(null);
          }}
        />
      )}
    </>
  );
}