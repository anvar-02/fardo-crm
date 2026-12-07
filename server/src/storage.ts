import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export type StorageFolder = "templates" | "documents";

export function storageRoot(): string {
  return path.resolve(process.env.STORAGE_DIR ?? "storage");
}

// Имена файлов задаёт только сервер (случайный UUID), но путь всё равно очищаем.
export function storagePath(folder: StorageFolder, name: string): string {
  return path.join(storageRoot(), folder, path.basename(name));
}

export async function saveFile(
  folder: StorageFolder,
  extension: string,
  data: Buffer
): Promise<string> {
  const name = `${randomUUID()}.${extension}`;
  const dir = path.join(storageRoot(), folder);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), data);
  return name;
}

export async function removeFile(folder: StorageFolder, name: string): Promise<void> {
  await fs.rm(storagePath(folder, name), { force: true });
}