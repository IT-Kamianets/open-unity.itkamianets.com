import { NgOptimizedImage } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { LanguageService, TranslateService } from '@wawjs/ngx-translate';
import type { AppLanguage } from '../../../environments/environment.prod';
import { environment } from '../../../environments/environment';

/** Ukrainian / English switch. Translations are signals, so the page updates in place. */
@Component({
	selector: 'app-language-switch',
	imports: [NgOptimizedImage],
	template: `
		<div
			class="inline-flex items-center rounded-full border border-[var(--c-border)] bg-[var(--c-bg-primary)]"
			[class]="compact() ? 'gap-0.5 p-0.5' : 'gap-1 p-1'"
			role="group"
			aria-label="Language"
		>
			@for (language of languages; track language.code) {
				<button
					class="theme-interactive theme-focus inline-flex items-center rounded-full font-semibold"
					[class]="
						(compact() ? 'h-7 gap-1 px-2.5 text-[11px] ' : 'h-9 gap-2 px-3 text-xs ') +
						(active() === language.code
							? 'bg-[var(--c-primary)] text-[var(--c-on-primary)]'
							: 'text-[var(--c-text)] hover:bg-[var(--c-bg-tertiary)]')
					"
					[attr.aria-pressed]="active() === language.code"
					[attr.lang]="language.htmlLang"
					[attr.title]="language.nativeName"
					(click)="select(language)"
					type="button"
				>
					@if (!compact()) {
						<img
							class="h-3.5 w-5 rounded-[3px] object-cover"
							alt=""
							[ngSrc]="language.flagSrc"
							width="20"
							height="14"
						/>
					}
					{{ language.code === 'uk' ? 'UA' : 'EN' }}
				</button>
			}
		</div>
	`,
})
export class LanguageSwitchComponent {
	private readonly _translate = inject(TranslateService);
	private readonly _language = inject(LanguageService);

	/** A smaller switch without flags, for tight places such as the sidebar. */
	readonly compact = input(false);

	protected readonly languages: AppLanguage[] = environment.languages;
	protected readonly active = computed(() => this._language.language());

	protected select(language: AppLanguage) {
		void this._translate.setLanguage(language.code);
	}
}
