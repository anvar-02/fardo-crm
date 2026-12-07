import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../api";
import DecisionDialog from "../DecisionDialog";
import { formatDate, formatMoney, formatPeriod, formatTimestamp } from "../format";
import type { Payment, PaymentAllocation } from "../paymentTypes";

export default function PaymentCard() {
  const { id } = useParams();
  const [payment, setPayment] = useState<Payment | null>(null);
  const [allocations, setAllocations] = useState<PaymentAllocation[]>([]);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState("");
  const [showCancel, setShowCancel] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api<{ payment: Payment; allocations: PaymentAllocation[] }>(
        `/payments/${id}`
      );
      setPayment(data.payment);
      setAllocations(data.allocations);
      setError("");
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setNotFound(true);
      else setError(e instanceof Error ? e.message : "Не удалось загрузить оплату");
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (notFound) {
    return (
      <>
        <Link to="/payments">← Оплаты</Link>
        <h1>Оплата не найдена</h1>
      </>
    );
  }

  if (!payment) {
    return error ? <div className="error">{error}</div> : <p className="muted">Загрузка…</p>;
  }

  const cancelled = payment.status === "cancelled";

  return (
    <>
      <Link to="/payments">← Оплаты</Link>

      <div className="page-header card-header">
        <div>
          <h1>Оплата №{payment.id}</h1>
          <span className={cancelled ? "badge badge-gray" : "badge badge-green"}>
            {cancelled ? "Отменена" : "Проведена"}
          </span>
        </div>
      </div>

      {error && <div className="error">{error}</div>}

      <div className="card">
        <dl className="info-grid">
          <dt>Клиент</dt>
          <dd>
            <Link to={`/clients/${payment.clientId}`}>{payment.clientName}</Link>
          </dd>
          <dt>Договор</dt>
          <dd>
            {payment.contractId ? (
              <Link to={`/contracts/${payment.contractId}`}>{payment.contractNumber}</Link>
            ) : (
              "Без привязки (аванс клиента)"
            )}
          </dd>
          <dt>Сумма</dt>
          <dd>
            <strong>{formatMoney(payment.amount)} TJS</strong>
          </dd>
          <dt>Погашено начислений</dt>
          <dd>{formatMoney(payment.allocated)} TJS</dd>
          {!cancelled && (
            <>
              <dt>Свободно (аванс)</dt>
              <dd>{formatMoney(payment.advance)} TJS</dd>
            </>
          )}
          <dt>Дата оплаты</dt>
          <dd>{formatDate(payment.paidAt)}</dd>
          <dt>Способ оплаты</dt>
          <dd>{payment.methodName || "—"}</dd>
          <dt>Получатель</dt>
          <dd>{payment.recipient || "—"}</dd>
          <dt>Комментарий</dt>
          <dd>{payment.comment || "—"}</dd>
          <dt>Зарегистрирована</dt>
          <dd>
            {formatTimestamp(payment.createdAt)}
            {payment.createdByName && `, ${payment.createdByName}`}
          </dd>
          {cancelled && (
            <>
              <dt>Отменена</dt>
              <dd>
                {payment.cancelledAt && formatTimestamp(payment.cancelledAt)}
                {payment.cancelledByName && `, ${payment.cancelledByName}`}
              </dd>
              <dt>Причина отмены</dt>
              <dd>{payment.cancelReason}</dd>
            </>
          )}
        </dl>
      </div>

      {payment.canCancel && (
        <div className="card">
          <h2 className="card-title">Действия</h2>
          <p className="muted">
            Проведённую оплату нельзя изменить. Если она внесена ошибочно, отмените её и
            зарегистрируйте заново правильно. Остатки начислений пересчитаются автоматически.
          </p>
          <div className="action-bar">
            <button className="btn-danger" onClick={() => setShowCancel(true)}>
              Отменить оплату
            </button>
          </div>
        </div>
      )}

      <div className="card">
        <h2 className="card-title">На какие начисления пошла оплата</h2>
        {allocations.length === 0 ? (
          <p className="muted">
            Оплата не привязана к начислениям: вся сумма числится авансом клиента.
          </p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Начисление</th>
                <th>Договор</th>
                <th>Период</th>
                <th className="num">Сумма, TJS</th>
              </tr>
            </thead>
            <tbody>
              {allocations.map((a) => (
                <tr key={a.id} className={cancelled ? "row-inactive" : ""}>
                  <td>
                    <Link to={`/billing/${a.chargeId}`}>№{a.chargeId}</Link>
                  </td>
                  <td className="nowrap">
                    <Link to={`/contracts/${a.contractId}`}>{a.contractNumber}</Link>
                  </td>
                  <td>{a.kind === "monthly" ? formatPeriod(a.period) : "Разовое"}</td>
                  <td className="num">{formatMoney(a.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h2 className="card-title">Подтверждающий файл</h2>
        <p className="muted">Прикрепление файла к оплате появится на этапе работы с файлами.</p>
      </div>

      {showCancel && (
        <DecisionDialog
          title="Отменить оплату"
          confirmLabel="Отменить оплату"
          required
          danger
          onClose={() => setShowCancel(false)}
          onSubmit={async (reason) => {
            await api(`/payments/${id}/cancel`, { method: "POST", body: { reason } });
            setShowCancel(false);
            await load();
          }}
        />
      )}
    </>
  );
}