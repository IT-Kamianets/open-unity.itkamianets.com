import { app, type BrowserWindow, shell } from 'electron';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import path from 'node:path';

/**
 * Google sign-in for the desktop app.
 *
 * Firebase's Google pop-up needs an http(s) page, and Google does not allow sign-in inside an
 * embedded browser, so the desktop app signs in through the system browser:
 *
 * 1. The web app calls `window.open(DESKTOP_AUTH_START_URL)`; this handler intercepts it.
 * 2. A short-lived server on 127.0.0.1 serves the web app, and the system browser opens its
 *    `/desktop-auth` page on `http://localhost:<port>` (Firebase allows `localhost` by default).
 *    In `electron:dev` the page comes from the dev server instead.
 * 3. That page signs in with the Google pop-up and sends the Google tokens to
 *    `/desktop-auth/callback` on this server.
 * 4. The tokens go to the web app as a `desktop-google-auth` window event; it finishes with
 *    `signInWithCredential`.
 */
export const DESKTOP_AUTH_START_URL = 'https://desktop-auth.invalid/start';

const TIMEOUT_MS = 5 * 60 * 1000;
const CALLBACK_PATH = '/desktop-auth/callback';

const MIME_TYPES: Record<string, string> = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.mjs': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.webp': 'image/webp',
	'.ico': 'image/x-icon',
	'.woff': 'font/woff',
	'.woff2': 'font/woff2',
	'.txt': 'text/plain; charset=utf-8',
	'.webmanifest': 'application/manifest+json',
};

interface AuthResult {
	idToken?: string;
	accessToken?: string;
	error?: string;
}

interface Flow {
	state: string;
	servers: Server[];
	timer: NodeJS.Timeout;
}

let _flow: Flow | undefined;

/** Call from `hooks.onWindowCreated`: replaces the platform's window-open handler. */
export function installDesktopGoogleAuth(window: BrowserWindow, appName: string): void {
	window.webContents.setWindowOpenHandler(({ url }) => {
		if (url === DESKTOP_AUTH_START_URL) {
			void _start(window, appName).catch(error => {
				console.error('[google-auth] Could not start sign-in:', error);
				_deliver(window, { error: 'start-failed' });
			});
		} else if (/^(https?:|mailto:)/.test(url)) {
			void shell.openExternal(url);
		}

		return { action: 'deny' };
	});
}

async function _start(window: BrowserWindow, appName: string): Promise<void> {
	_finish();

	const state = randomBytes(24).toString('hex');
	const devServerUrl = process.env['CAPACITOR_ELECTRON_DEV_SERVER_URL'];
	const webRoot = path.join(app.getAppPath(), 'app');
	const handler = (request: IncomingMessage, response: ServerResponse) =>
		void _handle(request, response, { window, appName, state, webRoot }).catch(() => {
			response.writeHead(500).end();
		});

	// IPv4 always; IPv6 too when available, because browsers may resolve `localhost` to ::1.
	const ipv4 = createServer(handler);
	const port = await new Promise<number>((resolve, reject) => {
		ipv4.once('error', reject);
		ipv4.listen(0, '127.0.0.1', () => resolve((ipv4.address() as { port: number }).port));
	});
	const servers = [ipv4];
	const ipv6 = createServer(handler);

	await new Promise<void>(resolve => {
		ipv6.once('error', () => resolve());
		ipv6.listen(port, '::1', () => {
			servers.push(ipv6);
			resolve();
		});
	});

	_flow = {
		state,
		servers,
		timer: setTimeout(() => {
			_finish();
			_deliver(window, { error: 'timeout' });
		}, TIMEOUT_MS),
	};

	const base = devServerUrl ? devServerUrl.replace(/\/$/, '') : `http://localhost:${port}`;
	const query = new URLSearchParams({
		state,
		callback: `http://127.0.0.1:${port}${CALLBACK_PATH}`,
	});

	await shell.openExternal(`${base}/desktop-auth?${query}`);
}

async function _handle(
	request: IncomingMessage,
	response: ServerResponse,
	context: { window: BrowserWindow; appName: string; state: string; webRoot: string },
): Promise<void> {
	const url = new URL(request.url ?? '/', 'http://localhost');

	if (url.pathname === CALLBACK_PATH) {
		if (url.searchParams.get('state') !== context.state) {
			response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
			response.end('This sign-in link has expired. Start again from the app.');

			return;
		}

		const result: AuthResult = url.searchParams.has('error')
			? { error: url.searchParams.get('error') ?? 'failed' }
			: {
					idToken: url.searchParams.get('id_token') ?? undefined,
					accessToken: url.searchParams.get('access_token') ?? undefined,
				};

		response.writeHead(200, {
			'Content-Type': 'text/html; charset=utf-8',
			'Cache-Control': 'no-store',
		});
		// Close the server only after the page has reached the browser.
		response.end(_donePage(context.appName, !result.error), () => _finish());
		_deliver(context.window, result);

		return;
	}

	if (request.method !== 'GET' && request.method !== 'HEAD') {
		response.writeHead(405).end();

		return;
	}

	const file = await _readWebFile(context.webRoot, url.pathname);

	if (!file) {
		response.writeHead(404).end();

		return;
	}

	response.writeHead(200, { 'Content-Type': file.type, 'Cache-Control': 'no-store' });
	response.end(request.method === 'HEAD' ? undefined : file.content);
}

/** Static files of the built web app, with the SPA fallback to index.html. */
async function _readWebFile(
	root: string,
	pathname: string,
): Promise<{ content: Buffer; type: string } | null> {
	let decoded: string;

	try {
		decoded = decodeURIComponent(pathname);
	} catch {
		return null;
	}

	const target = path.normalize(path.join(root, decoded));
	const relative = path.relative(root, target);

	if (relative.startsWith('..') || path.isAbsolute(relative) || decoded.includes('\0')) {
		return null;
	}

	const candidates = path.extname(target)
		? [target]
		: [path.join(target, 'index.html'), path.join(root, 'index.csr.html'), path.join(root, 'index.html')];

	for (const candidate of candidates) {
		try {
			const content = await readFile(candidate);

			return {
				content,
				type: MIME_TYPES[path.extname(candidate).toLowerCase()] ?? 'application/octet-stream',
			};
		} catch {
			// Try the next candidate.
		}
	}

	return null;
}

function _deliver(window: BrowserWindow, result: AuthResult): void {
	if (window.isDestroyed()) {
		return;
	}

	if (window.isMinimized()) {
		window.restore();
	}

	window.show();
	window.focus();
	void window.webContents
		.executeJavaScript(
			`window.dispatchEvent(new CustomEvent('desktop-google-auth', { detail: ${JSON.stringify(result)} }))`,
		)
		.catch(() => undefined);
}

function _finish(): void {
	if (!_flow) {
		return;
	}

	clearTimeout(_flow.timer);

	for (const server of _flow.servers) {
		server.close();
		server.closeAllConnections();
	}

	_flow = undefined;
}

function _donePage(appName: string, ok: boolean): string {
	const name = appName.replace(/[<>&"]/g, '');
	const message = ok
		? `You are signed in. Return to ${name}; you can close this tab.`
		: `Sign-in did not finish. Return to ${name} and try again.`;

	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${name}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;background:#f6f7f9;color:#1f2328}@media(prefers-color-scheme:dark){body{background:#111317;color:#e6e8eb}}main{max-width:28rem;padding:2rem;text-align:center}</style></head><body><main><h1 style="font-size:1.25rem">${name}</h1><p>${message}</p></main></body></html>`;
}
