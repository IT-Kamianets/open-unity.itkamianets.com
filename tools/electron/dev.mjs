// Runs the Angular dev server and opens it in Electron with live reload.
// Usage: npm run electron:dev
import { spawn } from 'node:child_process';

const PORT = 4200;
const URL = `http://localhost:${PORT}`;
const ELECTRON = '@capawesome/capacitor-electron';

const run = (command, env = {}) =>
	spawn(command, { shell: true, stdio: 'inherit', env: { ...process.env, ...env } });

const ng = run(`npx ng serve --port ${PORT}`);

const stop = (code = 0) => {
	if (!ng.killed) {
		if (process.platform === 'win32') {
			spawn('taskkill', ['/pid', String(ng.pid), '/T', '/F']);
		} else {
			ng.kill('SIGTERM');
		}
	}
	process.exit(code);
};

ng.on('exit', code => process.exit(code ?? 1));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

const waitForServer = async () => {
	for (let attempt = 0; attempt < 300; attempt++) {
		try {
			await fetch(URL, { signal: AbortSignal.timeout(2000) });
			return;
		} catch {
			await new Promise(resolve => setTimeout(resolve, 1000));
		}
	}
	console.error(`[electron:dev] ${URL} did not start in time.`);
	stop(1);
};

await waitForServer();

const electron = run(`npx cap run ${ELECTRON}`, { CAP_DEV_SERVER_URL: URL });
electron.on('exit', code => stop(code ?? 0));
