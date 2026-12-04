import { afterNextRender, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../feature/auth/auth.service';
import { TPipe } from '../feature/i18n/t.pipe';

/** Closing call to action shared by the website pages. */
@Component({
	selector: 'app-cta-band',
	imports: [RouterLink, TPipe],
	template: `
		@if (!signedIn()) {
		<section
			class="mb-14 rounded-3xl border border-[var(--c-border)] bg-[var(--c-bg-secondary)] px-6 py-12 text-center sm:mb-20 sm:px-12 sm:py-16"
			aria-labelledby="cta-title"
		>
			<h2
				id="cta-title"
				class="mx-auto max-w-2xl text-3xl font-semibold tracking-[-0.03em] text-[var(--c-text-strong)] sm:text-4xl"
			>
				{{ 'Start your first project today' | t }}
			</h2>
			<p class="mx-auto mt-4 max-w-xl text-base leading-8 text-[var(--c-text)]">
				{{ 'Create a free account and send the agent your first request in under a minute.' | t }}
			</p>
			<div class="mt-8 flex flex-wrap items-center justify-center gap-3">
				<a
					class="theme-interactive theme-focus inline-flex min-h-12 items-center rounded-[var(--radius-btn)] bg-[var(--c-primary)] px-6 py-3 text-sm font-semibold text-[var(--c-on-primary)] hover:bg-[var(--c-primary-hover)]"
					routerLink="/auth"
					[queryParams]="{ mode: 'signup' }"
				>
					{{ 'Create your workspace' | t }}
				</a>
				<a
					class="theme-interactive theme-focus inline-flex min-h-12 items-center rounded-[var(--radius-btn)] border border-[var(--c-border)] px-6 py-3 text-sm font-semibold text-[var(--c-text-strong)] hover:bg-[var(--c-bg-tertiary)]"
					routerLink="/auth"
				>
					{{ 'Sign in' | t }}
				</a>
			</div>
		</section>
		}
	`,
})
export class CtaBandComponent {
	// True only after the first browser render, so the prerendered public pages hydrate cleanly.
	private readonly _rendered = signal(false);
	private readonly _auth = inject(AuthService);
	protected readonly signedIn = computed(() => this._rendered() && this._auth.signedIn());

	constructor() {
		afterNextRender(() => this._rendered.set(true));
	}
}
