import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { chargeStateBadge, chargeStateNames, daysWord, type Charge } from "../chargeTypes";
import { formatDate, formatMoney, formatPeriod } from "../format";
import type { FinanceSummary, Payment } from "../paymentTypes";
import RegisterPaymentDialog from "../RegisterPaymentDialog";

export default function ClientFinance({
  clientId,
  clientName,
  canRegister,
}: {
  clientId: number;
  clientName: string;
  canRegister: boolean;
}) {
  const [summary, setSummary] = useState<FinanceSummary | null>(null);
  const [charges, setCharges] = useState<Charge[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showPayment, setShowPayment] = useState(false);

  const load = useCallback(async () => {
    try {
      const [summaryData, chargesData, paymentsData] = await Promise.all([
        api<{ summary: FinanceSummary }>(`/finance/summary?clientId=${clientId}`),
        api<{ charges: Charge[] }>(`/charges?clientId=${clientId}&limit=30`),
        api<{ payments: Payment[] }>(`/payments?clientId=${clientId}&limit=30`),
      ]);
      setSummary(summaryData.summary);
      setCharges(chargesData.charges);
      setPayments(paymentsData.payments);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить финансовые данные");
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="card">
      <div className="page-header">
        <h2 className="card-title">Финансы клиента</h2>
        {canRegister && (
          <button className="btn-primary" onClick={() => setShowPayment(true)}>
            Принять оплату
          </button>
        )}
      </div>

      {notice && <div className="notice">{notice}</div>}
      {error && <div className="error">{error}</div>}

      {loading ? (
        <p className="muted">Загрузка…</p>
      ) : (
        <>
          {summary && (
            <div className="totals">
              <div className="total-box">
                <div className="label">Начислено</div>
                <div className="value">{formatMoney(summary.charged)} TJS</div>
              </div>
              <div className="total-box">
                <div className="label">Оплачено</div>
                <div className="value">{formatMoney(summary.paid)} TJS</div>
              </div>
              <div className="total-box">
                <div className="label">Остаток</div>
                <div className="value">{formatMoney(summary.balance)} TJS</div>
              </div>
              <div className="total-box">
                <div className="label">
                  Долг{summary.overdueCount > 0 ? ` (до ${summary.maxDays} ${daysWord(summary.maxDays)})` : ""}
                </div>
                <div className="value">{formatMoney(summary.overdue)} TJS</div>
              </div>
              <div className="total-box">
                <div className="label">Аванс</div>
                <div className="value">{formatMoney(summary.advance ?? "0")} TJS</div>
              </div>
            </div>
          )}

          <h3 className="sub-title">Начисления</h3>
          {charges.length === 0 ? (
            <p className="muted">Начислений пока нет.</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>№</th>
                  <th>Договор</th>
                  <th>Период</th>
                  <th>Срок оплаты</th>
                  <th className="num">Остаток, TJS</th>
                  <th>Статус</th>
                </tr>
              </thead>
              <tbody>
                {charges.map((c) => (
                  <tr key={c.id} className={c.state === "cancelled" ? "row-inactive" : ""}>
                    <td>
                      <Link to={`/billing/${c.id}`}>№{c.id}</Link>
                    </td>
                    <td className="nowrap">
                      <Link to={`/contracts/${c.contractId}`}>{c.contractNumber}</Link>
                    </td>
                    <td>{c.kind === "monthly" ? formatPeriod(c.period) : "Разовое"}</td>
                    <td className="nowrap">{formatDate(c.dueDate)}</td>
                    <td className="num">{formatMoney(c.balance)}</td>
                    <td>
                      <span className={`badge ${chargeStateBadge[c.state]}`}>
                        {chargeStateNames[c.state]}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <h3 className="sub-title">Оплаты</h3>
          {payments.length === 0 ? (
            <p className="muted">Оплат пока нет.</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>№</th>
                  <th>Дата</th>
                  <th>Договор</th>
                  <th className="num">Сумма, TJS</th>
                  <th>Статус</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id} className={p.status === "cancelled" ? "row-inactive" : ""}>
                    <td>
                      <Link to={`/payments/${p.id}`}>№{p.id}</Link>
                    </td>
                    <td>{formatDate(p.paidAt)}</td>
                    <td className="nowrap">{p.contractNumber ?? "аванс"}</td>
                    <td className="num">{formatMoney(p.amount)}</td>
                    <td>{p.status === "posted" ? "Проведена" : "Отменена"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}

      {showPayment && (
        <RegisterPaymentDialog
          preset={{ clientId, clientName }}
          onClose={() => setShowPayment(false)}
          onDone={(message) => {
            setShowPayment(false);
            setNotice(message);
            load();
          }}
        />
      )}
    </div>
  );
}