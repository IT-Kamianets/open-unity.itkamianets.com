import { isPlatformBrowser } from '@angular/common';
import {
	Component,
	computed,
	effect,
	ElementRef,
	inject,
	OnDestroy,
	PLATFORM_ID,
	signal,
	viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslateService } from '@wawjs/ngx-translate';
import { ChatMode, ToolBlock } from '../../feature/chat/chat.interface';
import { parseRich } from '../../feature/chat/chat-format';
import { ChatService } from '../../feature/chat/chat.service';
import { ProjectsService } from '../../feature/projects/projects.service';
import { TPipe } from '../../feature/i18n/t.pipe';

@Component({
	imports: [RouterLink, TPipe],
	templateUrl: './chat.component.html',
})
export class ChatComponent implements OnDestroy {
	private readonly _router = inject(Router);
	private readonly _translate = inject(TranslateService);
	private readonly _projects = inject(ProjectsService);
	private readonly _isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
	private readonly _scroller = viewChild<ElementRef<HTMLElement>>('scroller');
	private readonly _input = viewChild<ElementRef<HTMLTextAreaElement>>('input');
	private readonly _params = toSignal(inject(ActivatedRoute).paramMap);

	protected readonly chat = inject(ChatService);
	protected readonly draft = signal('');
	protected readonly mode = signal<ChatMode>('edit');
	protected readonly copied = signal('');
	protected readonly project = computed(() => {
		const id = this._params()?.get('id') ?? '';

		return this._projects.projects().find((project) => project.id === id);
	});
	protected readonly suggestions = [
		'Explain the project structure',
		'Fix the crash on an empty list',
		'Add a settings page',
		'Run the tests',
	];

	protected readonly parse = parseRich;

	constructor() {
		this._projects.load();

		effect(() => {
			const id = this._params()?.get('id') ?? '';

			if (!id) {
				return;
			}

			if (this._projects.get(id)) {
				this.chat.open(id);
				this.draft.set('');
			} else {
				void this._router.navigateByUrl('/app/projects');
			}
		});

		// Keep the newest output in view while the agent is working.
		effect(() => {
			this.chat.messages();

			if (this._isBrowser) {
				setTimeout(() => {
					const element = this._scroller()?.nativeElement;

					element?.scrollTo({ top: element.scrollHeight });
				});
			}
		});
	}

	ngOnDestroy() {
		this.chat.stop();
	}

	protected async send() {
		const text = this.draft();

		if (!text.trim() || this.chat.busy()) {
			return;
		}

		this.draft.set('');
		this._resize();
		await this.chat.send(text, this.mode());
		this._input()?.nativeElement.focus();
	}

	protected useSuggestion(text: string) {
		this.draft.set(this._translate.translate(text)());
		this._input()?.nativeElement.focus();
		setTimeout(() => this._resize());
	}

	protected onInput(event: Event) {
		this.draft.set((event.target as HTMLTextAreaElement).value);
		this._resize();
	}

	protected onKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			void this.send();
		} else if (event.key === 'Tab' && event.shiftKey) {
			event.preventDefault();
			this.toggleMode();
		} else if (event.key === 'Escape') {
			this.chat.stop();
		}
	}

	protected toggleMode() {
		this.mode.update((mode) => (mode === 'edit' ? 'plan' : 'edit'));
	}

	protected async copy(code: string) {
		try {
			await navigator.clipboard.writeText(code);
			this.copied.set(code);
			setTimeout(() => this.copied.set(''), 1500);
		} catch {
			// Clipboard access can be denied; the code stays selectable.
		}
	}

	protected lineKind(line: string): 'add' | 'del' | 'plain' {
		return line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : 'plain';
	}

	protected details(block: ToolBlock): string[] {
		return block.lines.slice(1);
	}

	private _resize() {
		const element = this._input()?.nativeElement;

		if (element) {
			element.style.height = 'auto';
			element.style.height = `${Math.min(element.scrollHeight, 200)}px`;
		}
	}
}
