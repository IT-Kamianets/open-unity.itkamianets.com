import { afterNextRender, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../feature/auth/auth.service';

/**
 * The address `/` is the door of the app, like opening Claude: signed-in people go straight to their
 * projects, everyone else must sign up or sign in first. The marketing site lives at `/welcome`.
 * The redirect runs in the browser (accounts live there), so the prerendered HTML is only a logo.
 */
@Component({
	template: `
		<div class="grid min-h-screen place-items-center bg-[var(--c-bg-primary)]">
			<img class="h-14 w-14" src="logo.svg" alt="OpenUnity" width="56" height="56" />
		</div>
	`,
})
export class EntryComponent {
	constructor() {
		const router = inject(Router);
		const auth = inject(AuthService);

		afterNextRender(() => {
			void router.navigate(
				auth.signedIn() ? ['/app/projects'] : ['/auth'],
				auth.signedIn() || auth.hasAccounts()
					? { replaceUrl: true }
					: { replaceUrl: true, queryParams: { mode: 'signup' } },
			);
		});
	}
}
