import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError, type User } from "../api";
import {
  contractActionButtons,
  contractEventNames,
  contractStatusBadge,
  contractStatusNames,
  expiryInfo,
  type Contract,
  type ContractAction,
  type ContractEvent,
} from "../contractTypes";
import { billingNames } from "../dealTypes";
import DecisionDialog from "../DecisionDialog";
import { formatDate, formatMoney, formatTimestamp } from "../format";
import ContractDocuments from "./ContractDocuments";
import ContractCharges from "./ContractCharges";

const dialogTitles: Partial<Record<ContractAction, string>> = {
  approve: "Утвердить договор",
  return: "Вернуть на доработку",
  cancel: "Отменить договор",
};

export default function ContractCard({ currentUser }: { currentUser: User }) {
  const { id } = useParams();
  const [contract, setContract] = useState<Contract | null>(null);
  const [events, setEvents] = useState<ContractEvent[]>([]);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<ContractAction | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api<{ contract: Contract; events: ContractEvent[] }>(`/contracts/${id}`);
      setContract(data.contract);
      setEvents(data.events);
      setError("");
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setNotFound(true);
      else setError(e instanceof Error ? e.message : "Не удалось загрузить договор");
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function perform(action: ContractAction, comment: string) {
    await api(`/contracts/${id}/transition`, { method: "POST", body: { action, comment } });
    await load();
  }

  function onAction(action: ContractAction) {
    if (action === "approve" || action === "return" || action === "cancel") {
      setDialog(action);
      return;
    }
    const text: Record<string, string> = {
      submit: "Отправить договор руководителю на согласование?",
      complete: "Завершить договор? Будущие начисления по нему прекратятся.",
      archive: "Перенести договор в архив?",
    };
    if (!window.confirm(text[action])) return;
    setError("");
    perform(action, "").catch((e) =>
      setError(e instanceof Error ? e.message : "Не удалось выполнить действие")
    );
  }

  if (notFound) {
    return (
      <>
        <Link to="/contracts">← Договоры</Link>
        <h1>Договор не найден</h1>
        <p className="muted">Такого договора нет, или у вас нет доступа к нему.</p>
      </>
    );
  }

  if (!contract) {
    return error ? <div className="error">{error}</div> : <p className="muted">Загрузка…</p>;
  }

  const expiry = expiryInfo(contract);
  const monthly = contract.billingType === "monthly";
  const actionClass = (action: ContractAction) =>
    action === "submit" || action === "approve"
      ? "btn-primary"
      : action === "cancel"
        ? "btn-danger"
        : "btn-outline";

  return (
    <>
      <Link to="/contracts">← Договоры</Link>

      <div className="page-header card-header">
        <div>
          <h1>Договор {contract.number}</h1>
          <span className={`badge ${contractStatusBadge[contract.status]}`}>
            {contractStatusNames[contract.status]}
          </span>
          {expiry && <span className={`badge ${expiry.badge}`}>{expiry.text}</span>}
        </div>
        {contract.canEdit && (
          <Link className="btn-outline btn-link" to={`/contracts/${contract.id}/edit`}>
            Изменить параметры
          </Link>
        )}
      </div>

      {error && <div className="error">{error}</div>}

      <div className="card">
        <dl className="info-grid">
          <dt>Клиент</dt>
          <dd>
            <Link to={`/clients/${contract.clientId}`}>{contract.clientName}</Link>
          </dd>
          <dt>Сделка</dt>
          <dd>
            <Link to={`/deals/${contract.dealId}`}>№{contract.dealId}</Link>
          </dd>
          <dt>Услуга</dt>
          <dd>
            {contract.serviceName} ({billingNames[contract.billingType].toLowerCase()})
          </dd>
          <dt>Цена</dt>
          <dd>
            <strong>{formatMoney(contract.price)} TJS</strong>
            {monthly && " в месяц"}
          </dd>
          <dt>Дата начала</dt>
          <dd>{formatDate(contract.startDate)}</dd>
          <dt>Дата окончания</dt>
          <dd>{formatDate(contract.endDate)}</dd>
          {monthly && (
            <>
              <dt>День начисления</dt>
              <dd>{contract.billingDay} число каждого месяца</dd>
            </>
          )}
          <dt>Срок оплаты</dt>
          <dd>{contract.paymentTermDays} дн. после начисления</dd>
          <dt>Ответственные менеджеры</dt>
          <dd>{contract.managers.map((m) => m.fullName).join(", ") || "Не назначены"}</dd>
          <dt>Комментарий</dt>
          <dd>{contract.comment || "—"}</dd>
          {contract.approvedAt && (
            <>
              <dt>Утверждён</dt>
              <dd>
                {formatTimestamp(contract.approvedAt)}
                {contract.approvedByName && `, ${contract.approvedByName}`}
              </dd>
            </>
          )}
          <dt>Создан</dt>
          <dd>{formatTimestamp(contract.createdAt)}</dd>
        </dl>
      </div>

      {contract.allowedActions.length > 0 && (
        <div className="card">
          <h2 className="card-title">Действия</h2>
          {contract.allowedActions.includes("submit") && (
            <p className="muted">
              После отправки изменить параметры нельзя. Руководитель утвердит договор или вернёт его
              на доработку с комментарием.
            </p>
          )}
          <div className="action-bar">
            {contract.allowedActions.map((action) => (
              <button key={action} className={actionClass(action)} onClick={() => onAction(action)}>
                {contractActionButtons[action]}
              </button>
            ))}
          </div>
        </div>
      )}

      <ContractDocuments contract={contract} currentUser={currentUser} />

      <ContractCharges contract={contract} currentUser={currentUser} />

      <div className="card">
        <h2 className="card-title">Подписанный скан</h2>
        <p className="muted">Загрузка подписанного скана появится на следующем этапе.</p>
      </div>

      <div className="card">
        <h2 className="card-title">История</h2>
        <ul className="timeline">
          {events.map((e) => (
            <li key={e.id}>
              <strong>{contractEventNames[e.action] ?? e.action}</strong>
              {e.fromStatus && (
                <span className="muted">
                  {" "}
                  ({contractStatusNames[e.fromStatus]} → {contractStatusNames[e.toStatus]})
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
          title={dialogTitles[dialog] ?? contractActionButtons[dialog]}
          confirmLabel={contractActionButtons[dialog]}
          required={dialog === "return" || dialog === "cancel"}
          danger={dialog === "cancel"}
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