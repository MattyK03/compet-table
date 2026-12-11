import { app, BrowserWindow, net, protocol, shell } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const scheme = 'app';
const host = 'drift-bracket';

// Keep the renderer origin stable when the portable executable extracts to a new path.
protocol.registerSchemesAsPrivileged([{ scheme, privileges: { standard: true, secure: true } }]);

async function serveApp(request: Request): Promise<Response> {
  const { host: requestHost, pathname } = new URL(request.url);
  if (requestHost !== host || !/^\/(index\.html|assets\/[\w-][\w.-]*)$/.test(pathname)) {
    return new Response(null, { status: 404 });
  }

  const file = pathToFileURL(join(app.getAppPath(), 'dist', pathname.slice(1)));
  const response = await net.fetch(file.href);
  if (pathname !== '/index.html') return response;

  const headers = new Headers(response.headers);
  headers.set('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'");
  return new Response(response.body, { status: response.status, headers });
}

function openWindow() {
  const window = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 360,
    minHeight: 420,
    backgroundColor: '#100e17',
    autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });

  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (new URL(url).origin === 'https://rdsgp.com') {
      void shell.openExternal(url).catch((error: unknown) => console.error(error));
    }
    return { action: 'deny' };
  });
  void window.loadURL(`${scheme}://${host}/index.html`).catch((error: unknown) => {
    console.error(error);
    app.exit(1);
  });
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    const window = BrowserWindow.getAllWindows()[0];
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  void app.whenReady().then(() => {
    protocol.handle(scheme, serveApp);
    openWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) openWindow();
    });
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
} else {
  app.quit();
}
