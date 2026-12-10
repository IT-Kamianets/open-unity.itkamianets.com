import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { LanguageService } from '@wawjs/ngx-translate';
import { ThemeService } from '@wawjs/ngx-ui';
import { describeError } from '@wawjs/ai-client';
import { AgentLinkService } from '../../feature/agent/agent-link.service';
import { AgentMode, AgentSettings } from '../../feature/agent/agent-settings';
import { isDesktopApp } from '../../feature/auth/desktop-google-auth';
import { RemoteClientService } from '../../feature/remote/remote-client.service';
import { RemoteHostService } from '../../feature/remote/remote-host.service';
import { AgentSettingsService } from '../../feature/agent/agent-settings.service';
import { AuthService } from '../../feature/auth/auth.service';
import { ProjectsService } from '../../feature/projects/projects.service';
import { LanguageSwitchComponent } from '../../feature/i18n/language-switch.component';
import { TPipe } from '../../feature/i18n/t.pipe';
import { SignOutService } from '../../shared/sign-out.service';

type Tab = 'profile' | 'appearance' | 'agent' | 'account';

interface AgentCheckResult {
	state: 'idle' | 'checking' | 'ok' | 'unreachable';
	summary: string;
}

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
	private readonly _link = inject(AgentLinkService);
	protected readonly remote = inject(RemoteClientService);
	protected readonly host = inject(RemoteHostService);
	/** Only the desktop app can serve as a host: it runs next to the agent and the Unity project. */
	protected readonly desktop = isDesktopApp();
	protected readonly modes: { id: AgentMode; label: string; icon: string }[] = [
		{ id: 'local', label: 'Agent on this computer', icon: 'smart_toy' },
		{ id: 'remote', label: 'Agent on another device', icon: 'devices' },
	];

	protected readonly auth = inject(AuthService);
	protected readonly tabs: { id: Tab; label: string; icon: string }[] = [
		{ id: 'profile', label: 'Profile', icon: 'person' },
		{ id: 'appearance', label: 'Appearance', icon: 'palette' },
		{ id: 'agent', label: 'Agent', icon: 'smart_toy' },
		{ id: 'account', label: 'Account', icon: 'manage_accounts' },
	];
	protected readonly tab = signal<Tab>('profile');
	protected readonly agent = inject(AgentSettingsService);
	protected readonly agentCheck = signal<AgentCheckResult>({ state: 'idle', summary: '' });
	protected readonly name = signal(this.auth.user()?.name ?? '');
	protected readonly role = signal(this.auth.user()?.role ?? '');
	protected readonly bio = signal(this.auth.user()?.bio ?? '');
	protected readonly saved = signal(false);
	protected readonly saveError = signal(false);
	/** Account deletion: idle -> confirm (are you sure?) -> password (prove it is you). */
	protected readonly deleteStep = signal<'idle' | 'confirm' | 'password'>('idle');
	protected readonly deletePassword = signal('');
	protected readonly deleteError = signal('');
	protected readonly deleteBusy = signal(false);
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

	protected async saveProfile(event: Event) {
		event.preventDefault();
		this.saveError.set(false);

		try {
			await this.auth.updateProfile({ name: this.name(), role: this.role(), bio: this.bio() });
			this.saved.set(true);
			setTimeout(() => this.saved.set(false), 2000);
		} catch {
			this.saveError.set(true);
		}
	}

	protected chooseMode(mode: AgentMode) {
		this.setAgent({ mode });

		if (mode === 'remote') {
			void this.remote.follow();
		}
	}

	protected toggleHost() {
		void (this.host.enabled() ? this.host.stop() : this.host.start());
	}

	protected setAgent(patch: Partial<AgentSettings>) {
		this.agent.update(patch);
		this.agentCheck.set({ state: 'idle', summary: '' });
	}

	protected async testAgent() {
		this.agentCheck.set({ state: 'checking', summary: '' });

		try {
			const info = await this._link.check(this.agent.settings());

			this.agentCheck.set({ state: 'ok', summary: `${info.name} · ${info.model} · ${info.tools} tools` });
		} catch (error) {
			this.agentCheck.set({ state: 'unreachable', summary: describeError(error) });
		}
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

	protected askPassword() {
		this.deleteStep.set('password');
		this.deletePassword.set('');
		this.deleteError.set('');
	}

	protected cancelDelete() {
		this.deleteStep.set('idle');
		this.deletePassword.set('');
		this.deleteError.set('');
	}

	/**
	 * Re-checks the password (Firebase requires a fresh sign-in for this), removes the projects and
	 * chats while the person is still signed in, and only then deletes the account itself.
	 */
	protected async deleteAccount(event: Event) {
		event.preventDefault();

		if (!this.deletePassword()) {
			return;
		}

		await this._delete(() => this.auth.confirmPassword(this.deletePassword()));
	}

	protected async deleteWithGoogle() {
		await this._delete(() => this.auth.confirmWithGoogle());
	}

	private async _delete(confirm: () => Promise<void>) {
		if (this.deleteBusy()) {
			return;
		}

		this.deleteBusy.set(true);
		this.deleteError.set('');

		try {
			await confirm();
			await this._projects.removeAll();
			await this.auth.deleteAccount();
			await this._router.navigateByUrl('/');
		} catch (error) {
			this.deleteError.set(error instanceof Error ? error.message : 'Something went wrong. Try again.');
		} finally {
			this.deleteBusy.set(false);
		}
	}
}
