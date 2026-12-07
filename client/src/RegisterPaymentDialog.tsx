import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api } from "./api";
import type { Charge } from "./chargeTypes";
import type { Contract } from "./contractTypes";
import { formatDate, formatMoney, formatPeriod, todayDushanbe } from "./format";
import { fromCents, toCents } from "./money";
import type { Payment } from "./paymentTypes";

export interface PaymentPreset {
  clientId?: number;
  clientName?: string;
  contractId?: number;
  contractLabel?: string;
  chargeId?: number;
}

interface PickedClient {
  id: number;
  name: string;
}

interface PaymentMethod {
  id: number;
  name: string;
}

function SearchPicker<T extends { id: number }>({
  load,
  render,
  onPick,
  placeholder,
}: {
  load: (query: string) => Promise<T[]>;
  render: (item: T) => ReactNode;
  onPick: (item: T) => void;
  placeholder: string;
}) {
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<T[]>([]);

  useEffect(() => {
    const timer = setTimeout(() => {
      load(query)
        .then(setItems)
        .catch(() => setItems([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [query, load]);

  return (
    <div>
      <input
        className="search"
        style={{ width: "100%" }}
        placeholder={placeholder}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="picker-list">
        {items.map((item) => (
          <button key={item.id} type="button" className="picker-item" onClick={() => onPick(item)}>
            {render(item)}
          </button>
        ))}
        {items.length === 0 && <div className="picker-item muted">Ничего не найдено</div>}
      </div>
    </div>
  );
}

const AMOUNT_PATTERN = /^\d{1,12}(\.\d{1,2})?$/;

export default function RegisterPaymentDialog({
  preset = {},
  onClose,
  onDone,
}: {
  preset?: PaymentPreset;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [mode, setMode] = useState<"contract" | "advance">("contract");
  const [contract, setContract] = useState<{ id: number; label: string } | null>(
    preset.contractId ? { id: preset.contractId, label: preset.contractLabel ?? "" } : null
  );
  const [advanceClient, setAdvanceClient] = useState<PickedClient | null>(
    preset.clientId ? { id: preset.clientId, name: preset.clientName ?? "" } : null
  );
  const [charges, setCharges] = useState<Charge[]>([]);
  const [chargeChoice, setChargeChoice] = useState(preset.chargeId ? String(preset.chargeId) : "");
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [methodId, setMethodId] = useState("");
  const [amount, setAmount] = useState("");
  const [paidAt, setPaidAt] = useState(todayDushanbe());
  const [recipient, setRecipient] = useState("");
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ items: PaymentMethod[] }>("/payment-methods?active=1")
      .then((data) => {
        setMethods(data.items);
        if (data.items.length > 0) setMethodId(String(data.items[0].id));
      })
      .catch(() => {});
  }, []);

  // Неоплаченные начисления: нужны для выбора и для подсказки «что будет погашено».
  useEffect(() => {
    if (preset.chargeId) {
      api<{ charge: Charge }>(`/charges/${preset.chargeId}`)
        .then((data) => setCharges([data.charge]))
        .catch(() => setCharges([]));
    } else if (contract) {
      api<{ charges: Charge[] }>(`/charges?contractId=${contract.id}&limit=200`)
        .then((data) =>
          setCharges(
            data.charges
              .filter((c) => c.state === "unpaid" || c.state === "partial" || c.state === "overdue")
              .sort((a, b) => (a.dueDate === b.dueDate ? a.id - b.id : a.dueDate < b.dueDate ? -1 : 1))
          )
        )
        .catch(() => setCharges([]));
    } else {
      setCharges([]);
    }
  }, [preset.chargeId, contract]);

  const loadContracts = useCallback(
    async (query: string) => {
      const clientFilter = preset.clientId ? `&clientId=${preset.clientId}` : "";
      const data = await api<{ contracts: Contract[] }>(
        `/contracts?limit=8&q=${encodeURIComponent(query)}${clientFilter}`
      );
      return data.contracts.filter((c) => c.status !== "draft" && c.status !== "pending");
    },
    [preset.clientId]
  );

  const loadClients = useCallback(async (query: string) => {
    const data = await api<{ clients: PickedClient[] }>(
      `/clients?limit=8&q=${encodeURIComponent(query)}`
    );
    return data.clients;
  }, []);

  // Подсказка: сколько погасится и сколько уйдёт в аванс.
  const normalizedAmount = amount.trim().replace(",", ".");
  const amountValid = AMOUNT_PATTERN.test(normalizedAmount) && Number(normalizedAmount) > 0;

  let allocated = 0n;
  let advance = 0n;
  if (amountValid) {
    let left = toCents(normalizedAmount);
    const targets = chargeChoice ? charges.filter((c) => String(c.id) === chargeChoice) : charges;
    const useCharges = mode === "contract" || preset.chargeId ? targets : [];
    for (const c of useCharges) {
      if (left <= 0n) break;
      const balance = toCents(c.balance);
      const take = balance < left ? balance : left;
      allocated += take;
      left -= take;
    }
    advance = left;
  }

  const hasTarget = preset.chargeId
    ? true
    : mode === "contract"
      ? contract !== null
      : advanceClient !== null;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setSaving(true);

    const body: Record<string, unknown> = {
      amount: normalizedAmount,
      paidAt,
      methodId: Number(methodId),
      recipient,
      comment,
    };
    if (preset.chargeId) body.chargeId = preset.chargeId;
    else if (mode === "contract" && contract) {
      body.contractId = contract.id;
      if (chargeChoice) body.chargeId = Number(chargeChoice);
    } else if (advanceClient) body.clientId = advanceClient.id;

    try {
      const data = await api<{ payment: Payment }>("/payments", { method: "POST", body });
      const p = data.payment;
      const parts = [`Оплата ${formatMoney(p.amount)} TJS принята.`];
      if (toCents(p.allocated) > 0n) parts.push(`Погашено: ${formatMoney(p.allocated)} TJS.`);
      if (toCents(p.advance) > 0n) parts.push(`В аванс клиента: ${formatMoney(p.advance)} TJS.`);
      onDone(parts.join(" "));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось зарегистрировать оплату");
      setSaving(false);
    }
  }

  const fixedTarget = Boolean(preset.chargeId);

  return (
    <div className="modal-backdrop">
      <form className="modal modal-wide" onSubmit={handleSubmit}>
        <h2>Регистрация оплаты</h2>

        {!fixedTarget && (
          <div className="choice-row">
            <button
              type="button"
              className={"choice" + (mode === "contract" ? " active" : "")}
              onClick={() => setMode("contract")}
            >
              По договору
            </button>
            <button
              type="button"
              className={"choice" + (mode === "advance" ? " active" : "")}
              onClick={() => setMode("advance")}
            >
              Аванс клиента
            </button>
          </div>
        )}

        {fixedTarget && charges[0] && (
          <p className="muted">
            Начисление №{charges[0].id}, договор {charges[0].contractNumber},{" "}
            {charges[0].clientName}. Остаток: {formatMoney(charges[0].balance)} TJS.
          </p>
        )}

        {!fixedTarget && mode === "contract" && (
          <div className="field">
            <span>Договор</span>
            {contract ? (
              <div className="picker-chip">
                <strong>{contract.label}</strong>
                {!preset.contractId && (
                  <button type="button" className="link-button" onClick={() => setContract(null)}>
                    Изменить
                  </button>
                )}
              </div>
            ) : (
              <SearchPicker<Contract>
                load={loadContracts}
                placeholder="Номер договора или клиент"
                render={(c) => (
                  <>
                    <span>
                      {c.number} · {c.clientName}
                    </span>
                    <span className="muted">{c.serviceName}</span>
                  </>
                )}
                onPick={(c) => setContract({ id: c.id, label: `${c.number} · ${c.clientName}` })}
              />
            )}
          </div>
        )}

        {!fixedTarget && mode === "contract" && contract && (
          <label className="field">
            <span>Какое начисление погашать</span>
            <select
              className="select"
              value={chargeChoice}
              onChange={(e) => setChargeChoice(e.target.value)}
            >
              <option value="">Автоматически: старые начисления по порядку</option>
              {charges.map((c) => (
                <option key={c.id} value={c.id}>
                  №{c.id}, {c.kind === "monthly" ? formatPeriod(c.period) : "разовое"}, срок{" "}
                  {formatDate(c.dueDate)}, остаток {formatMoney(c.balance)}
                </option>
              ))}
            </select>
          </label>
        )}

        {!fixedTarget && mode === "advance" && (
          <div className="field">
            <span>Клиент</span>
            {advanceClient ? (
              <div className="picker-chip">
                <strong>{advanceClient.name}</strong>
                {!preset.clientId && (
                  <button type="button" className="link-button" onClick={() => setAdvanceClient(null)}>
                    Изменить
                  </button>
                )}
              </div>
            ) : (
              <SearchPicker<PickedClient>
                load={loadClients}
                placeholder="Название, ФИО или ИНН клиента"
                render={(c) => <span>{c.name}</span>}
                onPick={setAdvanceClient}
              />
            )}
            <p className="hint">
              Деньги без привязки к договору станут авансом клиента и автоматически погасят его
              следующее начисление.
            </p>
          </div>
        )}

        <div className="form-grid">
          <label className="field">
            <span>Сумма, TJS</span>
            <input
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              inputMode="decimal"
              placeholder="1500.00"
            />
          </label>

          <label className="field">
            <span>Дата оплаты</span>
            <input
              type="date"
              value={paidAt}
              max={todayDushanbe()}
              onChange={(e) => setPaidAt(e.target.value)}
            />
          </label>

          <label className="field">
            <span>Способ оплаты</span>
            <select className="select" value={methodId} onChange={(e) => setMethodId(e.target.value)}>
              <option value="">Выберите…</option>
              {methods.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Получатель</span>
            <input
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="Касса, счёт или сотрудник"
            />
          </label>

          <label className="field wide">
            <span>Комментарий</span>
            <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
          </label>
        </div>

        {amountValid && hasTarget && (
          <div className="notice">
            Будет погашено: <strong>{formatMoney(fromCents(allocated))} TJS</strong>
            {advance > 0n && (
              <>
                , в аванс клиента: <strong>{formatMoney(fromCents(advance))} TJS</strong>
              </>
            )}
            .
          </div>
        )}

        {error && <div className="error">{error}</div>}

        <div className="modal-actions">
          <button type="button" className="btn-outline" onClick={onClose}>
            Отмена
          </button>
          <button
            type="submit"
            className="btn-primary"
            disabled={saving || !hasTarget || !amountValid || !methodId || !paidAt}
          >
            {saving ? "Сохранение…" : "Принять оплату"}
          </button>
        </div>
      </form>
    </div>
  );
}