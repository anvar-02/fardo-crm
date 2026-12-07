import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { chargeStateBadge, chargeStateNames, daysWord, type Charge } from "../chargeTypes";
import { formatDate, formatMoney, formatPeriod } from "../format";

export default function ContractCharges({ contractId }: { contractId: number }) {
  const [charges, setCharges] = useState<Charge[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ charges: Charge[] }>(`/charges?contractId=${contractId}&limit=200`)
      .then((data) => setCharges(data.charges))
      .catch((e) => setError(e instanceof Error ? e.message : "Не удалось загрузить начисления"))
      .finally(() => setLoading(false));
  }, [contractId]);

  return (
    <div className="card">
      <h2 className="card-title">Начисления</h2>
      {error && <div className="error">{error}</div>}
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
    </div>
  );
}