const { app, BrowserWindow, Menu } = require("electron");

// В режиме разработки окно показывает интерфейс из Vite.
const DEV_URL = "http://localhost:5173";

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
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Ссылки и новые окна из интерфейса открывать нельзя.
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));

  win.loadURL(DEV_URL);
}

// В готовой программе меню (Файл, Правка, Вид) не нужно,
// в разработке оставляем его ради инструментов отладки.
if (app.isPackaged) {
  Menu.setApplicationMenu(null);
}

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});