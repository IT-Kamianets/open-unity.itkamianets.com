import { Component, effect, ElementRef, inject, viewChild } from '@angular/core';
import { TPipe } from '../feature/i18n/t.pipe';
import { SignOutService } from './sign-out.service';

/** Modal confirmation shown before leaving the account. Uses the native dialog: focus trap and Esc come free. */
@Component({
	selector: 'app-sign-out-dialog',
	imports: [TPipe],
	template: `
		<dialog
			#dialog
			class="m-auto w-[min(92vw,26rem)] rounded-2xl border border-[var(--c-border)] bg-[var(--c-bg-secondary)] p-6 text-[var(--c-text)] shadow-[var(--shadow-md)] backdrop:bg-black/50"
			aria-labelledby="sign-out-title"
			(close)="service.cancel()"
			(click)="onBackdrop($event)"
		>
			<h2 id="sign-out-title" class="text-xl font-semibold text-[var(--c-text-strong)]">
				{{ 'Sign out of your account?' | t }}
			</h2>
			<p class="mt-2 text-sm leading-6">
				{{
					'You can sign out completely or switch to another account. Your projects stay saved in this browser.'
						| t
				}}
			</p>
			<div class="mt-6 flex flex-col gap-2">
				<button
					class="theme-interactive theme-focus min-h-11 rounded-[var(--radius-btn)] bg-[var(--c-primary)] px-5 text-sm font-semibold text-[var(--c-on-primary)] hover:bg-[var(--c-primary-hover)]"
					(click)="service.confirm('out')"
					type="button"
				>
					{{ 'Sign out' | t }}
				</button>
				<button
					class="theme-interactive theme-focus min-h-11 rounded-[var(--radius-btn)] border border-[var(--c-border)] px-5 text-sm font-semibold text-[var(--c-text-strong)] hover:bg-[var(--c-bg-tertiary)]"
					(click)="service.confirm('switch')"
					type="button"
				>
					{{ 'Switch account' | t }}
				</button>
				<button
					class="theme-interactive theme-focus min-h-11 rounded-[var(--radius-btn)] px-5 text-sm font-medium text-[var(--c-text)] hover:bg-[var(--c-bg-tertiary)]"
					(click)="service.cancel()"
					type="button"
				>
					{{ 'Cancel' | t }}
				</button>
			</div>
		</dialog>
	`,
})
export class SignOutDialogComponent {
	protected readonly service = inject(SignOutService);
	private readonly _dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

	constructor() {
		effect(() => {
			const dialog = this._dialog().nativeElement;
			const open = this.service.open();

			if (open && !dialog.open) {
				dialog.showModal();
			} else if (!open && dialog.open) {
				dialog.close();
			}
		});
	}

	/** A click on the dimmed area (the dialog element itself) closes it. */
	protected onBackdrop(event: MouseEvent) {
		if (event.target === this._dialog().nativeElement) {
			this.service.cancel();
		}
	}
}
