import express, { Router } from "express";
import { pool, withTransaction } from "../db.js";
import { diffFields, writeAudit } from "../audit.js";
import { requireAuth, requirePasswordChanged, requireRole } from "../auth.js";
import { asyncHandler } from "../http.js";
import { ALL_FIELDS, inspectTemplate, TEMPLATE_KINDS, type TemplateKind } from "../documentFields.js";
import { removeFile, saveFile, storagePath } from "../storage.js";

export const templatesRouter = Router();
templatesRouter.use(requireAuth, requirePasswordChanged, requireRole("admin"));

function readFileName(header: unknown): string {
  try {
    return decodeURIComponent(String(header ?? "")).trim();
  } catch {
    return "";
  }
}

templatesRouter.get("/fields", (_req, res) => {
  res.json({ kinds: TEMPLATE_KINDS, fields: ALL_FIELDS });
});

templatesRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const result = await pool.query(
      `SELECT t.id, t.kind, t.version, t.file_name, t.is_active, t.note, t.created_at,
              u.full_name AS uploaded_by_name
       FROM document_templates t
       LEFT JOIN users u ON u.id = t.uploaded_by
       ORDER BY t.kind, t.version DESC`
    );
    res.json({
      templates: result.rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        version: r.version,
        fileName: r.file_name,
        isActive: r.is_active,
        note: r.note,
        createdAt: r.created_at,
        uploadedByName: r.uploaded_by_name,
      })),
    });
  })
);

// Загрузка новой версии. Файл приходит «как есть» в теле запроса.
templatesRouter.post(
  "/:kind",
  express.raw({ type: () => true, limit: "10mb" }),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const kind = String(req.params.kind);
    if (!TEMPLATE_KINDS.some((k) => k.kind === kind)) {
      res.status(400).json({ message: "Неизвестный вид шаблона" });
      return;
    }

    const fileName = readFileName(req.headers["x-file-name"]);
    if (!fileName.toLowerCase().endsWith(".docx") || fileName.length > 200) {
      res.status(400).json({ message: "Нужен файл Word с расширением .docx" });
      return;
    }

    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) {
      res.status(400).json({ message: "Файл пустой или не получен" });
      return;
    }

    const errors = inspectTemplate(body, kind as TemplateKind);
    if (errors.length > 0) {
      res.status(400).json({ message: errors.join("\n") });
      return;
    }

    const note = typeof req.query.note === "string" ? req.query.note.trim().slice(0, 500) : "";
    const storageName = await saveFile("templates", "docx", body);
    const title = TEMPLATE_KINDS.find((k) => k.kind === kind)!.title;

    try {
      const saved = await withTransaction(async (db) => {
        // Две одновременные загрузки одного вида шаблона выстроятся в очередь.
        await db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`template:${kind}`]);

        const next = await db.query(
          "SELECT COALESCE(MAX(version), 0) + 1 AS version FROM document_templates WHERE kind = $1",
          [kind]
        );
        const version: number = next.rows[0].version;

        await db.query(
          "UPDATE document_templates SET is_active = FALSE WHERE kind = $1 AND is_active",
          [kind]
        );
        const inserted = await db.query(
          `INSERT INTO document_templates (kind, version, file_name, storage_name, note, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [kind, version, fileName, storageName, note, user.id]
        );
        const id: number = inserted.rows[0].id;

        await writeAudit(db, {
          user,
          action: "upload",
          entityType: "template",
          entityId: id,
          entityLabel: `${title}, версия ${version}`,
          changes: diffFields({}, { version, fileName, note }, ["version", "fileName", "note"]),
        });
        return { id, version };
      });

      res.status(201).json({ template: saved });
    } catch (error) {
      await removeFile("templates", storageName);
      throw error;
    }
  })
);

templatesRouter.get(
  "/:id/download",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }
    const result = await pool.query(
      "SELECT file_name, storage_name FROM document_templates WHERE id = $1",
      [id]
    );
    const row = result.rows[0];
    if (!row) {
      res.status(404).json({ message: "Шаблон не найден" });
      return;
    }
    res.download(storagePath("templates", row.storage_name), row.file_name, (error) => {
      if (error && !res.headersSent) {
        res.status(404).json({ message: "Файл шаблона не найден на сервере" });
      }
    });
  })
);