import { inject, Pipe, PipeTransform } from '@angular/core';
import { TranslateService } from '@wawjs/ngx-translate';

/**
 * `{{ 'Source text' | t }}` translates a source string (the English text in `src/i18n/en.json`).
 * Variables use `{{name}}` placeholders: `{{ '{{count}} min ago' | t: { count: 5 } }}`.
 * It is impure on purpose: it reads the translation signal, so the view updates when the language
 * changes. Prerendered HTML contains the source text; translations load in the browser.
 */
@Pipe({ name: 't', pure: false })
export class TPipe implements PipeTransform {
	private readonly _translate = inject(TranslateService);

	transform(source: string | null | undefined, vars?: Record<string, string | number>): string {
		if (!source) {
			return '';
		}

		const text = this._translate.translate(source)();

		return vars ? this._translate.interpolate(text, vars) : text;
	}
}
