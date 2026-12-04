import { afterNextRender, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LanguageService, TranslateService } from '@wawjs/ngx-translate';
import { ThemeService } from '@wawjs/ngx-ui';
import { AuthService } from '../../feature/auth/auth.service';
import { companyProfile } from '../../feature/company/company.data';
import { LanguageSwitchComponent } from '../../feature/i18n/language-switch.component';
import { TPipe } from '../../feature/i18n/t.pipe';

@Component({
	selector: 'app-topbar',
	imports: [RouterLink, LanguageSwitchComponent, TPipe],
	templateUrl: './topbar.component.html',
	styleUrl: './topbar.component.scss',
})
export class TopbarComponent {
	private readonly _translateService = inject(TranslateService);
	private readonly _themeService = inject(ThemeService);
	private readonly _languageService = inject(LanguageService);
	private readonly _auth = inject(AuthService);

	protected readonly mode = computed(() => this._themeService.mode() ?? 'light');
	protected readonly company = companyProfile;
	// True only after the first browser render, so the prerendered HTML (always signed out) hydrates cleanly.
	private readonly _rendered = signal(false);
	protected readonly signedIn = computed(() => this._rendered() && this._auth.signedIn());
	protected readonly toggleLabel = computed(() => {
		this._languageService.language();

		return this.mode() === 'dark'
			? this._translateService.translate('Switch to light mode')()
			: this._translateService.translate('Switch to dark mode')();
	});

	constructor() {
		afterNextRender(() => this._rendered.set(true));
	}

	protected toggleMode() {
		this._themeService.setMode(this.mode() === 'dark' ? 'light' : 'dark');
	}
}
