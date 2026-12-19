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
	untracked,
	viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { LanguageService, TranslateService } from '@wawjs/ngx-translate';
import { AgentLinkService } from '../../feature/agent/agent-link.service';
import { AgentSettingsService } from '../../feature/agent/agent-settings.service';
import { RemoteClientService } from '../../feature/remote/remote-client.service';
import { ChatMode, ToolBlock } from '../../feature/chat/chat.interface';
import { parseRich } from '../../feature/chat/chat-format';
import { ChatService } from '../../feature/chat/chat.service';
import { ProjectsService } from '../../feature/projects/projects.service';
import { TPipe } from '../../feature/i18n/t.pipe';
import { VoiceInput, VoiceProblem } from '../../feature/chat/voice-input';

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
	protected readonly link = inject(AgentLinkService);
	private readonly _settings = inject(AgentSettingsService);
	private readonly _remote = inject(RemoteClientService);
	/** The scene of the host computer, as the agent last read it (remote mode only). */
	protected readonly scene = computed(() => {
		const settings = this._settings.settings();
		const host = settings.mode === 'remote' ? this._remote.hostList().find((item) => item.id === settings.hostId) : undefined;

		return host?.scene ? { name: host.name, text: host.scene, at: new Date(host.sceneAt).toLocaleTimeString() } : null;
	});
	protected readonly draft = signal('');
	private readonly _language = inject(LanguageService);
	private readonly _voice = new VoiceInput();
	/** Dictation: true while the microphone listens. */
	protected readonly listening = signal(false);
	/** Why the last dictation could not be used; empty when all is fine. */
	protected readonly voiceProblem = signal<VoiceProblem | ''>('');
	protected readonly voiceSupported = this._isBrowser && VoiceInput.supported;
	protected readonly mode = signal<ChatMode>('edit');
	protected readonly copied = signal('');
	protected readonly project = computed(() => {
		const id = this._params()?.get('id') ?? '';

		return this._projects.projects().find((project) => project.id === id);
	});
	protected readonly suggestions = [
		'Place an armchair in the room',
		'Show the furniture in the room',
		'Place a dining table',
		'Remove the armchair',
	];

	protected readonly parse = parseRich;

	/** Ticks every second so the elapsed time and the "Done" badge stay current. */
	private readonly _now = signal(Date.now());
	private readonly _ticker = this._isBrowser ? setInterval(() => this._now.set(Date.now()), 1000) : undefined;

	/** Seconds the running reply has taken so far. */
	protected readonly elapsed = computed(() =>
		this.chat.busy() ? Math.max(0, Math.floor((this._now() - this.chat.startedAt()) / 1000)) : 0,
	);
	/** What the agent is doing right now: the running tool, or just thinking. */
	protected readonly activity = computed(() => {
		const last = [...this.chat.messages()].reverse().find((message) => message.role === 'assistant');
		const tool = [...(last?.blocks ?? [])].reverse().find((block) => block.kind === 'tool' && block.status === 'running');

		return tool?.kind === 'tool' ? tool.tool : '';
	});
	/** The last reply of the agent ends with a question: the person can answer with the Yes / No buttons instead of typing. */
	protected readonly asking = computed(() => {
		if (this.chat.busy()) {
			return false;
		}

		const last = this.chat.messages().at(-1);

		if (!last || last.role !== 'assistant' || last.streaming) {
			return false;
		}

		const block = [...last.blocks].reverse().find((item) => item.kind === 'text');

		return block?.kind === 'text' && /[?？]\s*[*_`»"”)]*\s*$/.test(block.text.trim());
	});
	/** True for a few seconds after a reply has finished, to show the "Done" badge. */
	protected readonly justDone = computed(
		() => !this.chat.busy() && this.chat.finishedAt() > 0 && this._now() - this.chat.finishedAt() < 5000,
	);

	constructor() {
		let openedId = '';

		effect(() => {
			const id = this._params()?.get('id') ?? '';

			// Until Firestore has answered, the list is just empty and the project may still exist.
			if (!id || !this._projects.loaded()) {
				return;
			}

			const exists = this._projects.get(id) !== undefined;

			untracked(() => {
				if (!exists) {
					void this._router.navigateByUrl('/app/projects');
				} else if (id !== openedId) {
					openedId = id;
					this.chat.open(id);
					this.draft.set('');
				}
			});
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
		clearInterval(this._ticker);
		this._voice.stop();
		this.chat.stop();
	}

	/** Asks the agent to read the scene again; the new text appears in the panel through Firestore. */
	protected refreshScene() {
		void this.chat.send('Read the current scene with unity.scene.read and list the objects.', 'plan');
	}

	protected async send() {
		const text = this.draft();

		if (!text.trim() || this.chat.busy()) {
			return;
		}

		this._voice.stop();
		this.draft.set('');
		this._resize();
		await this.chat.send(text, this.mode());
		this._input()?.nativeElement.focus();
	}

	/** The Yes / No buttons under a question of the agent: the answer is sent as a normal message, in the language of the site. */
	protected async answer(yes: boolean) {
		if (this.chat.busy()) {
			return;
		}

		await this.chat.send(this._translate.translate(yes ? 'Yes' : 'No')(), this.mode());
	}

	protected useSuggestion(text: string) {
		this.draft.set(this._translate.translate(text)());
		this._input()?.nativeElement.focus();
		setTimeout(() => this._resize());
	}

	/** The microphone button: speaks into the message box; what was typed before stays and the words are added after it. */
	protected toggleVoice() {
		if (this.listening()) {
			this._voice.stop();

			return;
		}

		const typed = this.draft().trimEnd();
		const prefix = typed ? ` ` : '';

		this.voiceProblem.set('');
		this.listening.set(true);
		this._voice.start(
			this._language.language(),
			(spoken) => {
				this.draft.set(prefix + spoken);
				this._resize();
			},
			(problem) => {
				this.listening.set(false);
				this.voiceProblem.set(problem ?? '');
				this._input()?.nativeElement.focus();
			},
		);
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

	/** The actions on the VRoom apartment are shown as one short phrase instead of the raw call. */
	protected isVroom(block: ToolBlock): boolean {
		return block.tool.startsWith('vroom.');
	}

	/** What the agent is doing, in plain words (a translation key; the piece of furniture is added after it). */
	protected verb(block: ToolBlock): string {
		switch (block.tool) {
			case 'vroom.furniture.place':
				return 'Looking for and placing';
			case 'vroom.furniture.move':
				return 'Moving';
			case 'vroom.furniture.remove':
				return 'Removing';
			case 'vroom.furniture.list':
				return 'Checking the furniture in the room';
			case 'vroom.projects.list':
				return 'Checking the projects';
			case 'vroom.project.open':
				return 'Opening the project';
			default:
				return 'Working in VRoom';
		}
	}

	/** The piece of furniture from the call ("стіл|table" → "стіл"), or an empty string. */
	protected item(block: ToolBlock): string {
		const match = /query: ([^,|)]+)/.exec(block.target);

		return match ? `«${match[1].trim()}»` : '';
	}

	/** The one-line outcome of a finished VRoom action. */
	protected outcome(block: ToolBlock): { failed: boolean; text: string } {
		const lines = block.lines.filter((line) => line.trim());
		const failed = lines[0] === 'Error:' || lines[0] === 'Помилка:';
		// The furniture list is for the agent: the person only needs its first line.
		const shown = failed ? lines.slice(1) : block.tool === 'vroom.furniture.list' ? lines.slice(0, 1) : lines;
		// The instructions for the agent ("NOTHING WAS PLACED. … Запитайте користувача …") are not for the person.
		const text = shown
			.join(' ')
			.replace(/^NOTHING WAS (PLACED|MOVED)\.\s*/, '')
			.replace(/\s*Запитайте користувача.*$/, '')
			.replace(/\s+/g, ' ')
			.trim();

		return { failed, text: text.length > 220 ? `${text.slice(0, 217)}…` : text };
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
