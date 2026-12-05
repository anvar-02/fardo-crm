const { app, BrowserWindow, Menu, ipcMain, protocol, net } = require("electron");
const { pathToFileURL } = require("node:url");
const fs = require("node:fs");
const path = require("node:path");

// В режиме разработки окно показывает интерфейс из Vite.
const DEV_URL = "http://localhost:5173";

// Собственный адрес для готовой программы: app://fardo/
// Регистрировать нужно до запуска приложения.
protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: { standard: true, supportFetchAPI: true, corsEnabled: true },
  },
]);

function configPath() {
  return path.join(app.getPath("userData"), "config.json");
}

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath(), "utf8"));
  } catch {
    return {};
  }
}

function writeConfig(config) {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(config, null, 2));
}

ipcMain.handle("config:get", () => ({
  packaged: app.isPackaged,
  serverUrl: readConfig().serverUrl ?? "",
}));

ipcMain.handle("config:set-server-url", (_event, url) => {
  if (typeof url !== "string") return;
  writeConfig({ ...readConfig(), serverUrl: url.trim().replace(/\/+$/, "") });
});

function registerAppProtocol() {
  const clientDir = path.join(process.resourcesPath, "client");

  protocol.handle("app", (request) => {
    const { pathname } = new URL(request.url);
    let relative = decodeURIComponent(pathname);
    if (relative === "/" || relative === "") relative = "/index.html";

    const filePath = path.normalize(path.join(clientDir, relative));
    // Нельзя выходить за пределы папки с интерфейсом.
    if (!filePath.startsWith(clientDir)) {
      return new Response("Not found", { status: 404 });
    }
    return net.fetch(pathToFileURL(filePath).toString());
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1000,
    minHeight: 650,
    title: "Fardo Consulting",
    backgroundColor: "#f4f6fa",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Ссылки и новые окна из интерфейса открывать нельзя.
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));

  if (app.isPackaged) {
    win.loadURL("app://fardo/index.html");
  } else {
    win.loadURL(DEV_URL);
  }

  // Для поиска проблем: запуск с переменной FARDO_DEBUG=1 открывает инструменты отладки.
  if (process.env.FARDO_DEBUG) {
    win.webContents.openDevTools({ mode: "detach" });
  }
}

if (app.isPackaged) {
  Menu.setApplicationMenu(null);
}

const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    if (app.isPackaged) registerAppProtocol();
    createWindow();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}