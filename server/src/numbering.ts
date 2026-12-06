import type { Db } from "./audit.js";

// Следующий номер документа. Вызывать только внутри транзакции:
// строка счётчика блокируется до её конца, поэтому одновременные запросы
// выстраиваются в очередь и номера не повторяются.
export async function nextNumber(db: Db, docType: string): Promise<string> {
  const result = await db.query(
    `UPDATE number_sequences SET last_number = last_number + 1
     WHERE doc_type = $1
     RETURNING prefix, padding, last_number`,
    [docType]
  );
  const row = result.rows[0];
  if (!row) throw new Error(`Не настроена нумерация для документа: ${docType}`);
  return `${row.prefix}${String(row.last_number).padStart(row.padding, "0")}`;
}