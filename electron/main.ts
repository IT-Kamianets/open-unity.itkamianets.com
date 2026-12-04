import { createCapacitorElectronApp } from '@capawesome/capacitor-electron';
import { app } from 'electron';
import { autoUpdater } from 'electron-updater';

import config from './capacitor.electron.config';
import { installDesktopGoogleAuth } from './google-auth';

createCapacitorElectronApp({
	...config,
	hooks: {
		...config.hooks,
		onWindowCreated: async window => {
			installDesktopGoogleAuth(window, app.getName());
			await config.hooks?.onWindowCreated?.(window);
		},
	},
});

// Auto-update from GitHub Releases (see `publish` in electron-builder.config.js).
// Only packaged builds update; `npm run electron:dev` and `electron:run` skip it.
const UPDATE_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;

if (app.isPackaged) {
	void app.whenReady().then(() => {
		const check = () =>
			autoUpdater.checkForUpdatesAndNotify().catch((error: unknown) => {
				console.error('[auto-update] Update check failed:', error);
			});

		void check();
		setInterval(check, UPDATE_CHECK_INTERVAL_MS);
	});
}
