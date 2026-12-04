import { inject, Service, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../feature/auth/auth.service';

/** Drives the "sign out or switch account" confirmation; the dialog itself lives in the workspace layout. */
@Service()
export class SignOutService {
	private readonly _auth = inject(AuthService);
	private readonly _router = inject(Router);

	readonly open = signal(false);

	ask() {
		this.open.set(true);
	}

	cancel() {
		this.open.set(false);
	}

	/** `out` returns to the website, `switch` goes straight to the sign-in form. */
	async confirm(action: 'out' | 'switch') {
		this.open.set(false);
		await this._auth.signOut();
		await this._router.navigateByUrl(action === 'out' ? '/' : '/auth');
	}
}
