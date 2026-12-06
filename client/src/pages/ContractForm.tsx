import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import type { Contract } from "../contractTypes";
import { billingNames } from "../dealTypes";
import { formatMoney } from "../format";

export default function ContractForm() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [contract, setContract] = useState<Contract | null>(null);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [billingDay, setBillingDay] = useState("");
  const [paymentTermDays, setPaymentTermDays] = useState("10");
  const [comment, setComment] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ contract: Contract }>(`/contracts/${id}`)
      .then(({ contract: c }) => {
        if (!c.canEdit) {
          setError("Изменять можно только черновик, и только при наличии прав");
          return;
        }
        setContract(c);
        setStartDate(c.startDate);
        setEndDate(c.endDate ?? "");
        setBillingDay(c.billingDay ? String(c.billingDay) : "");
        setPaymentTermDays(String(c.paymentTermDays));
        setComment(c.comment);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Не удалось загрузить договор"))
      .finally(() => setLoading(false));
  }, [id]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setSaving(true);
    try {
      await api(`/contracts/${id}`, {
        method: "PATCH",
        body: {
          startDate,
          endDate,
          billingDay: billingDay === "" ? undefined : Number(billingDay),
          paymentTermDays: Number(paymentTermDays),
          comment,
        },
      });
      navigate(`/contracts/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сохранить договор");
      setSaving(false);
    }
  }

  if (loading) return <p className="muted">Загрузка…</p>;

  if (!contract) {
    return (
      <>
        <Link to={`/contracts/${id}`}>← Назад</Link>
        {error && <div className="error">{error}</div>}
      </>
    );
  }

  const monthly = contract.billingType === "monthly";
  const invalid =
    !startDate || paymentTermDays === "" || (monthly && (!endDate || !billingDay));

  return (
    <>
      <Link to={`/contracts/${id}`}>← Назад</Link>
      <h1>Параметры договора {contract.number}</h1>
      <p className="muted">
        {contract.clientName}: {contract.serviceName} ({billingNames[contract.billingType].toLowerCase()}),{" "}
        {formatMoney(contract.price)} TJS. Услуга и цена берутся из согласованной сделки.
      </p>

      <form className="card form-card" onSubmit={handleSubmit}>
        <div className="form-grid">
          <label className="field">
            <span>Дата начала</span>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>

          <label className="field">
            <span>Дата окончания{monthly ? " (обязательно)" : ""}</span>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </label>

          {monthly && (
            <label className="field">
              <span>День начисления (1–28)</span>
              <input
                type="number"
                min={1}
                max={28}
                value={billingDay}
                onChange={(e) => setBillingDay(e.target.value)}
              />
            </label>
          )}

          <label className="field">
            <span>Срок оплаты, дней после начисления</span>
            <input
              type="number"
              min={0}
              max={365}
              value={paymentTermDays}
              onChange={(e) => setPaymentTermDays(e.target.value)}
            />
          </label>

          <label className="field wide">
            <span>Комментарий</span>
            <textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
          </label>
        </div>

        {error && <div className="error">{error}</div>}

        <div className="modal-actions">
          <Link className="btn-outline btn-link" to={`/contracts/${id}`}>
            Отмена
          </Link>
          <button type="submit" className="btn-primary" disabled={saving || invalid}>
            {saving ? "Сохранение…" : "Сохранить"}
          </button>
        </div>
      </form>
    </>
  );
}