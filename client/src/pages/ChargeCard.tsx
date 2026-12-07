import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../api";
import {
  chargeStateBadge,
  chargeStateNames,
  daysWord,
  type Charge,
  type ChargeAllocation,
} from "../chargeTypes";
import DecisionDialog from "../DecisionDialog";
import { formatDate, formatMoney, formatPeriod, formatTimestamp } from "../format";

export default function ChargeCard() {
  const { id } = useParams();
  const [charge, setCharge] = useState<Charge | null>(null);
  const [allocations, setAllocations] = useState<ChargeAllocation[]>([]);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState("");
  const [showCancel, setShowCancel] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api<{ charge: Charge; allocations: ChargeAllocation[] }>(`/charges/${id}`);
      setCharge(data.charge);
      setAllocations(data.allocations);
      setError("");
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setNotFound(true);
      else setError(e instanceof Error ? e.message : "Не удалось загрузить начисление");
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (notFound) {
    return (
      <>
        <Link to="/billing">← Начисления</Link>
        <h1>Начисление не найдено</h1>
      </>
    );
  }

  if (!charge) {
    return error ? <div className="error">{error}</div> : <p className="muted">Загрузка…</p>;
  }

  const monthly = charge.kind === "monthly";

  return (
    <>
      <Link to="/billing">← Начисления</Link>

      <div className="page-header card-header">
        <div>
          <h1>Начисление №{charge.id}</h1>
          <span className={`badge ${chargeStateBadge[charge.state]}`}>
            {chargeStateNames[charge.state]}
          </span>
          {charge.state === "overdue" && (
            <span className="badge badge-red">
              просрочка {charge.daysOverdue} {daysWord(charge.daysOverdue)}
            </span>
          )}
          <span className="badge badge-gray">
            {charge.source === "auto" ? "Создано автоматически" : "Создано вручную"}
          </span>
        </div>
      </div>

      {error && <div className="error">{error}</div>}

      <div className="card">
        <dl className="info-grid">
          <dt>Клиент</dt>
          <dd>
            <Link to={`/clients/${charge.clientId}`}>{charge.clientName}</Link>
          </dd>
          <dt>Договор</dt>
          <dd>
            <Link to={`/contracts/${charge.contractId}`}>{charge.contractNumber}</Link>,{" "}
            {charge.serviceName}
          </dd>
          <dt>Расчётный период</dt>
          <dd>{monthly ? formatPeriod(charge.period) : "Разовое начисление"}</dd>
          <dt>Дата начисления</dt>
          <dd>{formatDate(charge.chargeDate)}</dd>
          <dt>Срок оплаты</dt>
          <dd>{formatDate(charge.dueDate)}</dd>
          <dt>Сумма</dt>
          <dd>
            <strong>{formatMoney(charge.amount)} TJS</strong>
          </dd>
          <dt>Оплачено</dt>
          <dd>{formatMoney(charge.paid)} TJS</dd>
          <dt>Остаток</dt>
          <dd>
            <strong>{formatMoney(charge.balance)} TJS</strong>
          </dd>
          <dt>Создано</dt>
          <dd>{formatTimestamp(charge.createdAt)}</dd>
          {charge.state === "cancelled" && (
            <>
              <dt>Причина отмены</dt>
              <dd>{charge.cancelReason}</dd>
            </>
          )}
        </dl>
      </div>

      {charge.canCancel && (
        <div className="card">
          <h2 className="card-title">Действия</h2>
          <p className="muted">
            Начисление нельзя изменить: если оно создано ошибочно, отмените его и при
            необходимости создайте новое.
          </p>
          <div className="action-bar">
            <button className="btn-danger" onClick={() => setShowCancel(true)}>
              Отменить начисление
            </button>
          </div>
        </div>
      )}

      <div className="card">
        <h2 className="card-title">Оплаты по начислению</h2>
        {allocations.length === 0 ? (
          <p className="muted">Оплат пока нет. Регистрация оплат появится на следующем этапе.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Дата</th>
                <th className="num">Сумма, TJS</th>
                <th>Способ</th>
                <th>Статус</th>
              </tr>
            </thead>
            <tbody>
              {allocations.map((a) => (
                <tr key={a.id} className={a.status === "cancelled" ? "row-inactive" : ""}>
                  <td>{formatDate(a.paidAt)}</td>
                  <td className="num">{formatMoney(a.amount)}</td>
                  <td>{a.methodName || "—"}</td>
                  <td>{a.status === "cancelled" ? "Оплата отменена" : "Проведена"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h2 className="card-title">Счёт</h2>
        <p className="muted">Формирование счёта по начислению появится на следующих этапах.</p>
      </div>

      {showCancel && (
        <DecisionDialog
          title="Отменить начисление"
          confirmLabel="Отменить начисление"
          required
          danger
          onClose={() => setShowCancel(false)}
          onSubmit={async (reason) => {
            await api(`/charges/${id}/cancel`, { method: "POST", body: { reason } });
            setShowCancel(false);
            await load();
          }}
        />
      )}
    </>
  );
}