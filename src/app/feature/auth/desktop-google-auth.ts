/**
 * Google sign-in for the Electron desktop app (see `electron/google-auth.ts`).
 *
 * Firebase's Google pop-up does not work inside Electron, so the desktop app asks the system
 * browser to sign in on the `/desktop-auth` page and gets the Google tokens back.
 */

/** Opening this address asks the desktop app to start a sign-in in the system browser. */
const DESKTOP_AUTH_START_URL = 'https://desktop-auth.invalid/start';
const RESULT_EVENT = 'desktop-google-auth';
/** Where `/desktop-auth` may send the tokens: only the desktop app's server on this computer. */
const CALLBACK_PATTERN = /^http:\/\/(127\.0\.0\.1|localhost):\d{1,5}\/desktop-auth\/callback$/;

export interface GoogleTokens {
	idToken?: string;
	accessToken?: string;
}

let _cancelPending: (() => void) | undefined;

/** True inside the Electron desktop app. */
export function isDesktopApp(): boolean {
	return typeof navigator !== 'undefined' && /\bElectron\//.test(navigator.userAgent);
}

/**
 * Desktop app only: signs in to Google in the system browser and resolves with the tokens. Fails
 * with the Firebase code `auth/popup-closed-by-user` when the person gives up or it times out.
 */
export function desktopGoogleTokens(): Promise<GoogleTokens> {
	_cancelPending?.();

	return new Promise((resolve, reject) => {
		const fail = (code: string) =>
			reject(Object.assign(new Error('Google sign-in did not finish.'), { code }));
		const done = () => {
			window.removeEventListener(RESULT_EVENT, onResult);
			_cancelPending = undefined;
		};
		const onResult = (event: Event) => {
			done();
			const detail = (event as CustomEvent<GoogleTokens & { error?: string }>).detail ?? {};

			if (detail.error === 'cancelled' || detail.error === 'timeout') {
				fail('auth/popup-closed-by-user');
			} else if (detail.error || (!detail.idToken && !detail.accessToken)) {
				fail('auth/internal-error');
			} else {
				resolve({ idToken: detail.idToken, accessToken: detail.accessToken });
			}
		};

		_cancelPending = () => {
			done();
			fail('auth/cancelled-popup-request');
		};
		window.addEventListener(RESULT_EVENT, onResult);
		window.open(DESKTOP_AUTH_START_URL);
	});
}

/** On `/desktop-auth`: the desktop app's callback and state, or null when the link is not valid. */
export function desktopAuthRequest(query: URLSearchParams): { callback: string; state: string } | null {
	const callback = query.get('callback') ?? '';
	const state = query.get('state') ?? '';

	return CALLBACK_PATTERN.test(callback) && /^[a-f0-9]{16,128}$/.test(state)
		? { callback, state }
		: null;
}

/** On `/desktop-auth`: hands the result to the desktop app (a page on this computer). */
export function returnToDesktopApp(
	request: { callback: string; state: string },
	result: GoogleTokens | { error: string },
): void {
	const query = new URLSearchParams({ state: request.state });

	if ('error' in result) {
		query.set('error', result.error);
	} else {
		if (result.idToken) {
			query.set('id_token', result.idToken);
		}

		if (result.accessToken) {
			query.set('access_token', result.accessToken);
		}
	}

	window.location.replace(`${request.callback}?${query}`);
}
