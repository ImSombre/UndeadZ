const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 520,
    height: 720,
    resizable: true,
    frame: true,
    backgroundColor: '#0e0e13',
    title: 'UndeadZ ESP',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile('renderer.html');
}

// Resout le chemin de l'injecteur selon qu'on est en dev ou packaged
function resolveInjector() {
  const packaged = app.isPackaged
    ? path.join(process.resourcesPath, 'bin', 'undeadz-esp.exe')
    : null;
  const dev = path.join(__dirname, '..', 'target', 'release', 'undeadz-esp.exe');
  for (const p of [packaged, dev].filter(Boolean)) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

ipcMain.handle('launch-injector', async () => {
  const exe = resolveInjector();
  if (!exe) {
    return { ok: false, error: 'undeadz-esp.exe introuvable' };
  }
  return new Promise((resolve) => {
    const child = spawn(exe, [], { cwd: path.dirname(exe), detached: false });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => out += d.toString());
    child.stderr.on('data', (d) => err += d.toString());
    child.on('close', (code) => {
      resolve({ ok: code === 0, code, out, err });
    });
    child.on('error', (e) => {
      resolve({ ok: false, error: e.message });
    });
  });
});

ipcMain.handle('choose-mc-dir', async () => {
  const r = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: 'Dossier Minecraft (optionnel)',
  });
  if (r.canceled) return null;
  return r.filePaths[0];
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
