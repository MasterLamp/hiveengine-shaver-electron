const { app, BrowserWindow, ipcMain, screen } = require('electron');
const { spawn } = require('child_process');
const path = require('path');

let win;
const processes = new Map();
const DEFAULT_CWD = path.join(__dirname, '../hiveengine-tracker'); // relative to Electron app

function createWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    x: 0,  // start at middle of screen
    y: 0,                        // top
    width: Math.floor(width / 2), // fill right half
    height: height,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
    },
  });
  win.loadFile('index.html');
}

app.whenReady().then(createWindow);

ipcMain.on('start-python', (event, { name, path: scriptPath, args }) => {
  if (processes.has(name)) return;

  const argList = args ? args.split(' ').filter(Boolean) : [];
  const process = spawn('python', [scriptPath, ...argList], { cwd: DEFAULT_CWD, env: {
    PYTHONIOENCODING: 'utf-8',  // ensure UTF-8 encoding
  } });

  process.stdout.on('data', data => {
    win.webContents.send('python-log', { name, data: Buffer.from(data).toString('utf8'), type: 'stdout' });
  });

  process.stderr.on('data', data => {
    win.webContents.send('python-log', { name, data: 'ERROR: ' + Buffer.from(data).toString('utf8'), type: 'stderr' });
  });

  process.on('close', code => {
    win.webContents.send('python-log', { name, data: `Exited with code ${code}` });
    processes.delete(name);
  });

  processes.set(name, process);
});

ipcMain.on('stop-python', (event, name) => {
  const process = processes.get(name);
  if (process) {
    process.kill();
    processes.delete(name);
  }
});

app.on('will-quit', () => {
  processes.forEach(p => p.kill());
});
