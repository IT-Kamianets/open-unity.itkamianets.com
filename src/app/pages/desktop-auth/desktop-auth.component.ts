import { isPlatformBrowser } from '@angular/common';
import { Component, inject, PLATFORM_ID, signal } from '@angular/core';
import { desktopAuthRequest, returnToDesktopApp } from '../../feature/auth/desktop-google-auth';
import { companyProfile } from '../../feature/company/company.data';
import { FirebaseService } from '../../feature/firebase/firebase.service';
import { LanguageSwitchComponent } from '../../feature/i18n/language-switch.component';
import { TPipe } from '../../feature/i18n/t.pipe';

/**
 * Opened in the system browser by the desktop app: signs in with the Google pop-up (which does not
 * work inside the desktop app) and sends the Google tokens back to it.
 */
@Component({
	imports: [LanguageSwitchComponent, TPipe],
	template: `
		<main class="relative flex min-h-screen items-center justify-center px-4 py-10 sm:px-8">
			<div class="absolute right-4 top-4 sm:right-8"><app-language-switch /></div>
			<div class="w-full max-w-sm text-center">
				<img class="mx-auto h-12 w-12" src="logo.svg" alt="" width="48" height="48" />
				<h1 class="mt-5 text-3xl font-semibold tracking-[-0.03em] text-[var(--c-text-strong)]">
					{{ 'Sign in to the desktop app' | t }}
				</h1>

				@if (request) {
					<p class="mt-2 text-sm text-[var(--c-text)]">
						{{ 'Continue with Google here, then return to the desktop app.' | t }}
					</p>

					@if (error(); as message) {
						<p
							class="mt-5 rounded-lg border border-[var(--c-secondary)]/40 bg-[var(--c-secondary)]/10 px-3 py-2 text-sm text-[var(--c-secondary)]"
							role="alert"
						>
							{{ message | t }}
						</p>
					}

					<button
						class="theme-interactive theme-focus mt-6 flex min-h-12 w-full items-center justify-center gap-3 rounded-[var(--radius-btn)] border border-[var(--c-border)] bg-[var(--c-bg-secondary)] px-6 text-sm font-semibold text-[var(--c-text-strong)] hover:bg-[var(--c-bg-tertiary)] disabled:opacity-60"
						[disabled]="busy()"
						(click)="signIn()"
						type="button"
					>
						<svg class="h-5 w-5" viewBox="0 0 48 48" aria-hidden="true">
							<path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
							<path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
							<path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
							<path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
						</svg>
						{{ 'Continue with Google' | t }}
					</button>
					<button
						class="theme-focus mt-3 min-h-10 w-full rounded-full text-sm font-medium text-[var(--c-text-muted)] hover:text-[var(--c-text-strong)]"
						(click)="cancel()"
						type="button"
					>
						{{ 'Cancel' | t }}
					</button>
				} @else {
					<p class="mt-2 text-sm text-[var(--c-text)]">
						{{ 'This link has expired. Start the sign-in again from the desktop app.' | t }}
					</p>
				}

				<p class="mt-8 text-xs text-[var(--c-text-muted)]">&copy; {{ company.name }}</p>
			</div>
		</main>
	`,
})
export class DesktopAuthComponent {
	private readonly _firebase = inject(FirebaseService);

	protected readonly company = companyProfile;
	protected readonly request = isPlatformBrowser(inject(PLATFORM_ID))
		? desktopAuthRequest(new URLSearchParams(window.location.search))
		: null;
	protected readonly busy = signal(false);
	protected readonly error = signal('');

	protected async signIn() {
		if (!this.request || this.busy()) {
			return;
		}

		this.error.set('');
		this.busy.set(true);

		try {
			const [auth, { GoogleAuthProvider, signInWithPopup }] = await Promise.all([
				this._firebase.auth(),
				import('firebase/auth'),
			]);
			const result = await signInWithPopup(auth, new GoogleAuthProvider());
			const credential = GoogleAuthProvider.credentialFromResult(result);

			if (!credential?.idToken && !credential?.accessToken) {
				throw new Error('No Google credential');
			}

			returnToDesktopApp(this.request, { idToken: credential.idToken, accessToken: credential.accessToken });
		} catch (error) {
			const code = (error as { code?: string }).code;

			if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
				this.error.set(
					code === 'auth/popup-blocked'
						? 'The sign-in window was blocked. Allow pop-ups for this site and try again.'
						: 'Something went wrong. Try again.',
				);
			}
		} finally {
			this.busy.set(false);
		}
	}

	protected cancel() {
		if (this.request) {
			returnToDesktopApp(this.request, { error: 'cancelled' });
		}
	}
}
