import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ThemeService } from '@wawjs/ngx-ui';
import { AgentSettingsService } from '../../feature/agent/agent-settings.service';
import { AuthService } from '../../feature/auth/auth.service';
import { isDesktopApp } from '../../feature/auth/desktop-google-auth';
import { RemoteClientService } from '../../feature/remote/remote-client.service';
import { RemoteHostService } from '../../feature/remote/remote-host.service';
import { companyProfile } from '../../feature/company/company.data';
import { ProjectsService } from '../../feature/projects/projects.service';
import { VRoomSyncService } from '../../feature/vroom/vroom-sync.service';
import { LanguageSwitchComponent } from '../../feature/i18n/language-switch.component';
import { TPipe } from '../../feature/i18n/t.pipe';
import { SignOutDialogComponent } from '../../shared/sign-out-dialog.component';
import { SignOutService } from '../../shared/sign-out.service';

/** Signed-in shell: sidebar with navigation, recent projects and the account menu. */
@Component({
	selector: 'app-workspace-layout',
	imports: [RouterOutlet, RouterLink, RouterLinkActive, LanguageSwitchComponent, SignOutDialogComponent, TPipe],
	templateUrl: './workspace-layout.component.html',
})
export class WorkspaceLayoutComponent {
	private readonly _theme = inject(ThemeService);
	private readonly _agent = inject(AgentSettingsService);
	private readonly _remote = inject(RemoteClientService);
	private readonly _host = inject(RemoteHostService);

	protected readonly auth = inject(AuthService);
	protected readonly signOutDialog = inject(SignOutService);
	protected readonly company = companyProfile;
	/** The app pages first, then the information pages that used to live in the website header. */
	protected readonly links = [
		{ path: '/app/projects', label: 'Projects', icon: 'folder', exact: true },
		{ path: '/app/features', label: 'Features', icon: 'auto_awesome', exact: false },
		{ path: '/app/how-it-works', label: 'How it works', icon: 'route', exact: false },
		{ path: '/app/open-source', label: 'Open source', icon: 'code', exact: false },
	];
	protected readonly navOpen = signal(false);
	protected readonly dark = computed(() => this._theme.mode() === 'dark');
	protected readonly query = signal('');
	/** The latest projects; while searching, every project that matches. */
	protected readonly recent = computed(() => {
		const query = this.query().trim().toLowerCase();
		const all = this._projects.projects();

		return query
			? all.filter(
					(project) =>
						project.name.toLowerCase().includes(query) ||
						project.description.toLowerCase().includes(query),
				)
			: all.slice(0, 6);
	});

	private readonly _projects = inject(ProjectsService);
	/** Starts the sync of the user's projects with their VRoom projects. */
	private readonly _vroomSync = inject(VRoomSyncService);

	constructor() {
		// The desktop app serves as a host again when the user left it on; every device follows its hosts.
		effect(() => {
			const signedIn = !!this.auth.user();
			const remote = this._agent.settings().mode === 'remote';

			untracked(() => {
				if (!signedIn) {
					this._remote.unfollow();
					void this._host.pause();

					return;
				}

				if (isDesktopApp()) {
					void this._host.resume();
				}

				if (remote) {
					void this._remote.follow();
				}
			});
		});
	}


	protected toggleTheme() {
		this._theme.setMode(this.dark() ? 'light' : 'dark');
	}

}
