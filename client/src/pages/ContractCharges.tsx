import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type User } from "../api";
import { chargeStateBadge, chargeStateNames, daysWord, type Charge } from "../chargeTypes";
import type { Contract } from "../contractTypes";
import { formatDate, formatMoney, formatPeriod } from "../format";
import type { FinanceSummary, Payment } from "../paymentTypes";
import RegisterPaymentDialog from "../RegisterPaymentDialog";

export default function ContractCharges({
  contract,
  currentUser,
}: {
  contract: Contract;
  currentUser: User;
}) {
  const [charges, setCharges] = useState<Charge[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [summary, setSummary] = useState<FinanceSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showPayment, setShowPayment] = useState(false);

  const load = useCallback(async () => {
    try {
      const [chargesData, paymentsData, summaryData] = await Promise.all([
        api<{ charges: Charge[] }>(`/charges?contractId=${contract.id}&limit=200`),
        api<{ payments: Payment[] }>(`/payments?contractId=${contract.id}&limit=50`),
        api<{ summary: FinanceSummary }>(`/finance/summary?contractId=${contract.id}`),
      ]);
      setCharges(chargesData.charges);
      setPayments(paymentsData.payments);
      setSummary(summaryData.summary);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить данные");
    } finally {
      setLoading(false);
    }
  }, [contract.id]);

  useEffect(() => {
    load();
  }, [load]);

  const canRegister =
    (currentUser.role === "admin" || currentUser.role === "accountant") &&
    contract.status !== "draft" &&
    contract.status !== "pending";

  return (
    <div className="card">
      <div className="page-header">
        <h2 className="card-title">Начисления и оплаты</h2>
        {canRegister && (
          <button className="btn-primary" onClick={() => setShowPayment(true)}>
            Принять оплату
          </button>
        )}
      </div>

      {notice && <div className="notice">{notice}</div>}
      {error && <div className="error">{error}</div>}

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
            <div className="label">Просрочено</div>
            <div className="value">{formatMoney(summary.overdue)} TJS</div>
          </div>
        </div>
      )}

      {loading ? (
        <p className="muted">Загрузка…</p>
      ) : charges.length === 0 ? (
        <p className="muted">
          Начислений пока нет. Они появятся после утверждения договора руководителем.
        </p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>№</th>
              <th>Период</th>
              <th>Срок оплаты</th>
              <th className="num">Сумма, TJS</th>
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
                <td>{c.kind === "monthly" ? formatPeriod(c.period) : "Разовое"}</td>
                <td className="nowrap">{formatDate(c.dueDate)}</td>
                <td className="num">{formatMoney(c.amount)}</td>
                <td className="num">{formatMoney(c.balance)}</td>
                <td>
                  <span className={`badge ${chargeStateBadge[c.state]}`}>
                    {chargeStateNames[c.state]}
                  </span>
                  {c.state === "overdue" && (
                    <span className="muted small">
                      {" "}
                      {c.daysOverdue} {daysWord(c.daysOverdue)}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {payments.length > 0 && (
        <>
          <h3 className="sub-title">Оплаты по договору</h3>
          <table className="table">
            <thead>
              <tr>
                <th>№</th>
                <th>Дата</th>
                <th className="num">Сумма, TJS</th>
                <th>Способ</th>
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
                  <td className="num">{formatMoney(p.amount)}</td>
                  <td>{p.methodName || "—"}</td>
                  <td>{p.status === "posted" ? "Проведена" : "Отменена"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {showPayment && (
        <RegisterPaymentDialog
          preset={{
            contractId: contract.id,
            contractLabel: `${contract.number} · ${contract.clientName}`,
            clientId: contract.clientId,
            clientName: contract.clientName,
          }}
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