import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { LanguageService } from '@wawjs/ngx-translate';
import { ThemeService } from '@wawjs/ngx-ui';
import { AuthService } from '../../feature/auth/auth.service';
import { ProjectsService } from '../../feature/projects/projects.service';
import { LanguageSwitchComponent } from '../../feature/i18n/language-switch.component';
import { TPipe } from '../../feature/i18n/t.pipe';
import { SignOutService } from '../../shared/sign-out.service';

type Tab = 'profile' | 'appearance' | 'account';

@Component({
	imports: [LanguageSwitchComponent, TPipe],
	templateUrl: './settings.component.html',
})
export class SettingsComponent {
	private readonly _router = inject(Router);
	private readonly _theme = inject(ThemeService);
	private readonly _projects = inject(ProjectsService);
	private readonly _signOut = inject(SignOutService);
	private readonly _language = inject(LanguageService);

	protected readonly auth = inject(AuthService);
	protected readonly tabs: { id: Tab; label: string; icon: string }[] = [
		{ id: 'profile', label: 'Profile', icon: 'person' },
		{ id: 'appearance', label: 'Appearance', icon: 'palette' },
		{ id: 'account', label: 'Account', icon: 'manage_accounts' },
	];
	protected readonly tab = signal<Tab>('profile');
	protected readonly name = signal(this.auth.user()?.name ?? '');
	protected readonly role = signal(this.auth.user()?.role ?? '');
	protected readonly bio = signal(this.auth.user()?.bio ?? '');
	protected readonly saved = signal(false);
	/** Account deletion: idle -> confirm (are you sure?) -> code (enter the emailed code). */
	protected readonly deleteStep = signal<'idle' | 'confirm' | 'code'>('idle');
	protected readonly deleteCode = signal('');
	protected readonly deleteError = signal('');
	protected readonly deleteBusy = signal(false);
	/** Demo only: the code is shown on the page because no email can be sent yet. */
	protected readonly demoCode = signal('');
	protected readonly mode = computed(() => this._theme.mode() ?? 'dark');
	protected readonly joined = computed(() => {
		const createdAt = this.auth.user()?.createdAt;

		return createdAt
			? new Date(createdAt).toLocaleDateString(this._language.language() === 'uk' ? 'uk' : 'en', {
					year: 'numeric',
					month: 'long',
					day: 'numeric',
				})
			: '';
	});

	protected saveProfile(event: Event) {
		event.preventDefault();
		this.auth.updateProfile({ name: this.name(), role: this.role(), bio: this.bio() });
		this.saved.set(true);
		setTimeout(() => this.saved.set(false), 2000);
	}

	protected setMode(mode: 'light' | 'dark') {
		this._theme.setMode(mode);
	}

	protected signOut() {
		this._signOut.ask();
	}

	protected startDelete() {
		this.deleteStep.set('confirm');
		this.deleteError.set('');
	}

	protected cancelDelete() {
		this.deleteStep.set('idle');
		this.deleteCode.set('');
		this.deleteError.set('');
		this.demoCode.set('');
	}

	/** Sends (or re-sends) the confirmation code. */
	protected async sendCode() {
		this.deleteBusy.set(true);
		this.deleteError.set('');

		try {
			this.demoCode.set(await this.auth.requestDeletionCode());
			this.deleteCode.set('');
			this.deleteStep.set('code');
		} finally {
			this.deleteBusy.set(false);
		}
	}

	protected async deleteAccount(event: Event) {
		event.preventDefault();

		if (!/^\d{6}$/.test(this.deleteCode().trim())) {
			this.deleteError.set('Enter the 6-digit code.');

			return;
		}

		try {
			this.auth.verifyDeletionCode(this.deleteCode());
		} catch (error) {
			this.deleteError.set(error instanceof Error ? error.message : 'Wrong code. Try again.');

			return;
		}

		this._projects.load();
		this._projects.removeAll();
		this.auth.deleteAccount();
		await this._router.navigateByUrl('/');
	}
}
