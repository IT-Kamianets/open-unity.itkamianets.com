import { effect, inject, Service, signal, untracked } from '@angular/core';
import { LanguageService, TranslateService } from '@wawjs/ngx-translate';
import { AuthService } from '../auth/auth.service';
import { createId, readStore, removeStore, writeStore } from '../storage/local-store';
import { ProjectsService } from '../projects/projects.service';
import { ChatBlock, ChatMessage, ChatMode, ToolBlock } from './chat.interface';
import { runMockAgent } from './mock-agent';

const storageKey = (projectId: string) => `openunity.chat.${projectId}`;

/** The conversation of the project that is currently open in the chat page. */
@Service()
export class ChatService {
	private readonly _auth = inject(AuthService);
	private readonly _projects = inject(ProjectsService);
	private readonly _language = inject(LanguageService);
	private readonly _translate = inject(TranslateService);
	private _projectId = '';
	private _abort: AbortController | null = null;

	readonly messages = signal<ChatMessage[]>([]);
	readonly busy = signal(false);

	constructor() {
		// Signing out (or switching account) leaves no conversation behind in memory.
		effect(() => {
			if (!this._auth.user()) {
				untracked(() => {
					this.stop();
					this._projectId = '';
					this.messages.set([]);
				});
			}
		});
	}

	/** Opens a project's conversation, stopping whatever the previous one was doing. */
	open(projectId: string) {
		if (projectId === this._projectId) {
			return;
		}

		this.stop();
		this._projectId = projectId;
		// A reply that was cut off by a reload is shown as finished.
		this.messages.set(
			readStore<ChatMessage[]>(storageKey(projectId), []).map((message) => ({
				...message,
				streaming: false,
			})),
		);
	}

	async send(text: string, mode: ChatMode) {
		const prompt = text.trim();
		const project = this._projects.get(this._projectId);

		if (!prompt || this.busy() || !project) {
			return;
		}

		const reply: ChatMessage = {
			id: createId('msg'),
			role: 'assistant',
			blocks: [],
			createdAt: Date.now(),
			streaming: true,
		};

		this.messages.update((list) => [
			...list,
			{
				id: createId('msg'),
				role: 'user',
				blocks: [{ kind: 'text', text: prompt }],
				createdAt: Date.now(),
			},
			reply,
		]);
		this.busy.set(true);
		this._projects.touch(project.id);

		const abort = new AbortController();

		this._abort = abort;

		try {
			for await (const event of runMockAgent(prompt, {
				projectName: project.name,
				mode,
				language: this._language.language(),
				signal: abort.signal,
			})) {
				switch (event.type) {
					case 'tool-start':
						this._patch(reply.id, (blocks) => [
							...blocks,
							{
								kind: 'tool',
								id: event.id,
								tool: event.tool,
								target: event.target,
								status: 'running',
								lines: [],
							},
						]);
						break;
					case 'tool-done':
						this._patch(reply.id, (blocks) =>
							blocks.map((block) =>
								block.kind === 'tool' && block.id === event.id
									? ({ ...block, status: 'done', lines: event.lines } satisfies ToolBlock)
									: block,
							),
						);
						break;
					case 'text':
						this._patch(reply.id, (blocks) => {
							const last = blocks[blocks.length - 1];

							return last?.kind === 'text'
								? [...blocks.slice(0, -1), { kind: 'text', text: last.text + event.chunk }]
								: [...blocks, { kind: 'text', text: event.chunk }];
						});
						break;
					default:
						event satisfies never;
				}
			}
		} catch (error) {
			if (!(error instanceof DOMException && error.name === 'AbortError')) {
				throw error;
			}

			this._patch(reply.id, (blocks) => [
				...blocks.map((block) =>
					block.kind === 'tool' && block.status === 'running'
						? ({ ...block, status: 'done', lines: [this._translate.translate('Interrupted')()] } satisfies ToolBlock)
						: block,
				),
				{ kind: 'text', text: `_${this._translate.translate('Interrupted by you.')()}_` },
			]);
		} finally {
			this.messages.update((list) =>
				list.map((message) => (message.id === reply.id ? { ...message, streaming: false } : message)),
			);
			this.busy.set(false);
			this._abort = null;
			this._save();
		}
	}

	/** Interrupts the running reply (the Escape key in the composer). */
	stop() {
		this._abort?.abort();
	}

	clear() {
		this.stop();
		this.messages.set([]);
		removeStore(storageKey(this._projectId));
	}

	private _patch(id: string, update: (blocks: ChatBlock[]) => ChatBlock[]) {
		this.messages.update((list) =>
			list.map((message) =>
				message.id === id ? { ...message, blocks: update(message.blocks) } : message,
			),
		);
	}

	private _save() {
		if (this._projectId) {
			writeStore(storageKey(this._projectId), this.messages());
		}
	}
}
