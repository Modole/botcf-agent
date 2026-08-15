import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  app,
  BrowserWindow,
  WebContentsView,
  dialog,
  ipcMain,
  safeStorage,
  session,
  shell,
} from "electron";
import { startDshRuntime } from "./dsh-runtime.mjs";
import { bundledPluginMode } from "./local-plugins.mjs";
import { migratePiOnFirstRun } from "../migrations/auto-pi.mjs";
import { registerDesktopDomains } from "./register-desktop-domains.mjs";
import {
  resolveLaobosDshHome,
  resolveLaobosSessionDataPath,
  resolveLaobosUserDataPath,
} from "./user-data.mjs";

app.setName("4Router");

const isolatedUserData = resolveLaobosUserDataPath(
  app.getPath("appData"),
  process.env.LAOBOS_USER_DATA,
);
const isolatedSessionData = resolveLaobosSessionDataPath(isolatedUserData);
mkdirSync(isolatedSessionData, { recursive: true });
app.setPath("userData", isolatedUserData);
app.setPath("sessionData", isolatedSessionData);

let mainWindow;
let runtime;
let runtimeUrl;
let isQuitting = false;
let disposeDesktopDomains;
let dshHome;
let workspace;
let loginUrl;

function newApiRoutes() {
  const configured = process.env.LAOBOS_NEWAPI_ROUTES || "";
  return configured
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

function resolveRuntimeFiles() {
  const appRoot = app.getAppPath();
  const dshBin = path.join(
    appRoot,
    "node_modules",
    "@deepseek-ai",
    "dsh",
    "lib",
    "bin.js",
  );
  const patchFile = path.join(appRoot, "config", "laobos.cordis.patch.yml");

  if (!existsSync(dshBin) || !existsSync(patchFile)) {
    throw new Error("应用缺少 DSH 运行时或4Router配置。请重新安装依赖。");
  }

  return { dshBin, patchFile };
}

function resolveWorkspace() {
  const requested = process.env.LAOBOS_WORKSPACE;
  if (requested && existsSync(requested)) return path.resolve(requested);
  return app.getPath("documents");
}

async function bootRuntime() {
  const { dshBin, patchFile } = resolveRuntimeFiles();
  dshHome = resolveLaobosDshHome(
    app.getPath("userData"),
    process.env.LAOBOS_DSH_HOME,
  );
  workspace = resolveWorkspace();

  try {
    await migratePiOnFirstRun({
      dshHome,
      logger: {
        log(message) {
          console.log(`[migration] ${message}`);
        },
      },
    });
  } catch (error) {
    console.warn(
      "Pi 数据自动迁移失败，DSH 将继续启动：",
      error instanceof Error ? error.message : String(error),
    );
  }

  runtime = startDshRuntime({
    nodeExecutable: process.execPath,
    dshBin,
    patchFile,
    workspace,
    dshHome,
    electronRunAsNode: true,
    pluginMode: bundledPluginMode({ packaged: app.isPackaged }),
  });
  runtimeUrl = await runtime.ready;

  if (runtime.child.exitCode !== null || runtime.child.signalCode !== null) {
    throw new Error("DSH 本地运行时在桌面窗口创建前退出。");
  }

  runtime.child.once("exit", (code, signal) => {
    if (isQuitting) return;
    dialog.showErrorBox(
      "4Router运行时已停止",
      `DSH 运行时意外退出（code=${String(code)}, signal=${String(signal)}）。`,
    );
    app.quit();
  });
}

function installPermissionPolicy() {
  session.defaultSession.setPermissionRequestHandler(
    (_webContents, _permission, callback) => callback(false),
  );
}

function createWindow() {
  const preload = path.join(app.getAppPath(), "desktop", "preload.cjs");
  loginUrl = pathToFileURL(
    path.join(app.getAppPath(), "desktop", "login", "index.html"),
  ).href;
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 940,
    minHeight: 640,
    show: false,
    title: "4Router",
    icon: path.join(app.getAppPath(), "public", "4router-logo.png"),
    backgroundColor: "#f5f5f3",
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.on("page-title-updated", (event) => {
    event.preventDefault();
    mainWindow?.setTitle("4Router");
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    const runtimeOrigin = runtimeUrl ? new URL(runtimeUrl).origin : "";
    let trusted = url === loginUrl;
    try {
      trusted ||= Boolean(runtimeOrigin) && new URL(url).origin === runtimeOrigin;
    } catch {
      trusted = false;
    }
    if (!trusted) {
      event.preventDefault();
    }
  });
  void mainWindow.loadURL(loginUrl);
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    try {
      await bootRuntime();
      installPermissionPolicy();
      disposeDesktopDomains = registerDesktopDomains({
        ipcMain,
        BrowserWindow,
        WebContentsView,
        dialog,
        shell,
        safeStorage,
        app,
        dshHome,
        workspace,
        getMainWindow: () => mainWindow,
        getRuntimeUrl: () => runtimeUrl,
        getLoginUrl: () => loginUrl,
        newApiRoutes: newApiRoutes(),
        openMainApp: () => {
          if (mainWindow && runtimeUrl) void mainWindow.loadURL(runtimeUrl);
        },
        openLogin: () => {
          if (mainWindow && loginUrl) void mainWindow.loadURL(loginUrl);
        },
      });
      createWindow();
    } catch (error) {
      console.error("4Router启动失败：", error);
      dialog.showErrorBox(
        "4Router启动失败",
        error instanceof Error ? error.message : String(error),
      );
      app.quit();
    }

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0 && runtimeUrl) {
        createWindow();
      }
    });
  });
}

app.on("before-quit", () => {
  isQuitting = true;
  disposeDesktopDomains?.();
  disposeDesktopDomains = undefined;
  void runtime?.close();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
