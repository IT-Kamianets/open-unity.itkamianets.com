import { Component, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../feature/auth/auth.service';
import { companyProfile } from '../../feature/company/company.data';
import { LanguageSwitchComponent } from '../../feature/i18n/language-switch.component';
import { TPipe } from '../../feature/i18n/t.pipe';
import { RoomSceneComponent } from '../../shared/room-scene.component';

type AuthMode = 'signin' | 'signup';

@Component({
	imports: [LanguageSwitchComponent, RoomSceneComponent, TPipe],
	templateUrl: './auth.component.html',
})
export class AuthComponent {
	private readonly _auth = inject(AuthService);
	private readonly _router = inject(Router);
	private readonly _route = inject(ActivatedRoute);

	protected readonly company = companyProfile;
	protected readonly mode = signal<AuthMode>(
		this._route.snapshot.queryParamMap.get('mode') === 'signup' ? 'signup' : 'signin',
	);
	protected readonly name = signal('');
	protected readonly email = signal('');
	protected readonly password = signal('');
	protected readonly confirm = signal('');
	protected readonly showPassword = signal(false);
	protected readonly error = signal('');
	protected readonly busy = signal(false);

	constructor() {
		// Someone who is already signed in (Firebase restores the session after the page opens) has no
		// business on this page.
		effect(() => {
			if (this._auth.ready() && this._auth.signedIn()) {
				untracked(() => void this._router.navigateByUrl(this._target()));
			}
		});
	}

	/** The page leaves by itself once the session shows up (see the effect in the constructor). */
	protected async google() {
		if (this.busy()) {
			return;
		}

		this.error.set('');
		this.busy.set(true);

		try {
			await this._auth.signInWithGoogle();
		} catch (error) {
			this.error.set(error instanceof Error ? error.message : 'Something went wrong. Try again.');
		} finally {
			this.busy.set(false);
		}
	}

	protected setMode(mode: AuthMode) {
		this.mode.set(mode);
		this.confirm.set('');
		this.error.set('');
	}

	protected async submit(event: Event) {
		event.preventDefault();

		if (this.busy()) {
			return;
		}

		this.error.set('');

		if (this.mode() === 'signup' && this.confirm() !== this.password()) {
			this.error.set('Passwords do not match.');

			return;
		}

		this.busy.set(true);

		try {
			if (this.mode() === 'signup') {
				await this._auth.signUp(this.name(), this.email(), this.password());
			} else {
				await this._auth.signIn(this.email(), this.password());
			}

			await this._router.navigateByUrl(this._target());
		} catch (error) {
			this.error.set(error instanceof Error ? error.message : 'Something went wrong. Try again.');
		} finally {
			this.busy.set(false);
		}
	}

	/** Only same-site paths are accepted as a redirect target. */
	private _target(): string {
		const redirect = this._route.snapshot.queryParamMap.get('redirect') ?? '';

		return redirect.startsWith('/') && !redirect.startsWith('//') ? redirect : '/app/projects';
	}
}
