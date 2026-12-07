export function formatMoney(value: string | number): string {
  const number = Number(value);
  if (Number.isNaN(number)) return String(value);
  return number.toLocaleString("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

// Дата без времени вида "2026-12-05" (например, дата выдачи паспорта).
export function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const [year, month, day] = iso.slice(0, 10).split("-");
  return `${day}.${month}.${year}`;
}

// Момент времени (создание записи), показываем по часовому поясу Душанбе.
export function formatTimestamp(iso: string): string {
  return new Date(iso).toLocaleString("ru-RU", {
    timeZone: "Asia/Dushanbe",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}


const MONTHS = [
  "январь",
  "февраль",
  "март",
  "апрель",
  "май",
  "июнь",
  "июль",
  "август",
  "сентябрь",
  "октябрь",
  "ноябрь",
  "декабрь",
];

// "2026-12-01" -> "декабрь 2026"
export function formatPeriod(iso: string): string {
  const [year, month] = iso.split("-");
  return `${MONTHS[Number(month) - 1]} ${year}`;
}

// Сегодняшняя дата по времени Душанбе в виде "2026-12-07".
export function todayDushanbe(): string {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Dushanbe" });
}