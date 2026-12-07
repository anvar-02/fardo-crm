import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { storageRoot } from "./storage.js";

const run = promisify(execFile);

function sofficePath(): string {
  if (process.env.LIBREOFFICE_PATH) return process.env.LIBREOFFICE_PATH;
  return process.platform === "win32"
    ? "C:\\Program Files\\LibreOffice\\program\\soffice.exe"
    : "soffice";
}

// Конвертации выполняются строго по очереди: параллельный запуск LibreOffice
// с общим профилем даёт сбои.
let queue: Promise<unknown> = Promise.resolve();

export function convertDocxToPdf(docxPath: string): Promise<string> {
  const task = queue.then(() => convert(docxPath));
  queue = task.catch(() => undefined);
  return task;
}

async function convert(docxPath: string): Promise<string> {
  const outDir = path.dirname(docxPath);
  const profile = pathToFileURL(path.join(storageRoot(), "lo-profile")).href;

  await run(
    sofficePath(),
    [
      `-env:UserInstallation=${profile}`,
      "--headless",
      "--norestore",
      "--convert-to",
      "pdf",
      "--outdir",
      outDir,
      docxPath,
    ],
    { timeout: 120000, windowsHide: true }
  );

  const pdfPath = path.join(outDir, `${path.basename(docxPath, ".docx")}.pdf`);
  await fs.access(pdfPath);
  return pdfPath;
}