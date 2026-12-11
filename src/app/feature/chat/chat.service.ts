import { effect, inject, Service, signal, untracked } from '@angular/core';
import { LanguageService, TranslateService } from '@wawjs/ngx-translate';
import { AuthService } from '../auth/auth.service';
import { FirebaseService } from '../firebase/firebase.service';
import { MESSAGES_COLLECTION, PROJECTS_COLLECTION, ProjectsService } from '../projects/projects.service';
import { createId } from '../storage/local-store';
import { AgentLinkService } from '../agent/agent-link.service';
import { RemoteClientService } from '../remote/remote-client.service';
import { AgentSettingsService } from '../agent/agent-settings.service';
import { AgentContext, ChatBlock, ChatMessage, ChatMode, ToolBlock } from './chat.interface';

/** A reply that gets no event from the agent for this long is stopped automatically. */
const IDLE_LIMIT_MS = 120_000;

/**
 * The conversation of the project that is open in the chat page. Messages are read from Firestore
 * when a project opens and a finished question and answer are written back as two documents in the
 * project's `messages` sub-collection; the reply itself streams in memory only.
 */
@Service()
export class ChatService {
	private readonly _auth = inject(AuthService);
	private readonly _firebase = inject(FirebaseService);
	private readonly _projects = inject(ProjectsService);
	private readonly _language = inject(LanguageService);
	private readonly _translate = inject(TranslateService);
	private readonly _agent = inject(AgentSettingsService);
	private readonly _link = inject(AgentLinkService);
	private readonly _remote = inject(RemoteClientService);
	private _projectId = '';
	private _abort: AbortController | null = null;
	private _timedOut = false;

	readonly messages = signal<ChatMessage[]>([]);
	readonly busy = signal(false);
	/** When the running reply started (ms), 0 while idle. */
	readonly startedAt = signal(0);
	/** How long the last finished reply took, in seconds. */
	readonly lastSeconds = signal(0);
	/** The moment the last reply finished (ms), so the screen can show "Done" for a few seconds. */
	readonly finishedAt = signal(0);
	/** False while the saved messages of the opened project are being loaded. */
	readonly ready = signal(false);

	constructor() {
		// Signing out (or switching account) leaves no conversation behind in memory.
		effect(() => {
			if (!this._auth.user()) {
				untracked(() => {
					this.stop();
					this._projectId = '';
					this.messages.set([]);
					this.ready.set(false);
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
		this.messages.set([]);
		this.ready.set(false);
		void this._load(projectId);
	}

	async send(text: string, mode: ChatMode) {
		const prompt = text.trim();
		const project = this._projects.get(this._projectId);

		if (!prompt || this.busy() || !this.ready() || !project) {
			return;
		}

		const projectId = project.id;
		const now = Date.now();
		const question: ChatMessage = {
			id: createId('msg'),
			role: 'user',
			blocks: [{ kind: 'text', text: prompt }],
			createdAt: now,
		};
		const reply: ChatMessage = {
			id: createId('msg'),
			role: 'assistant',
			blocks: [],
			// One millisecond later, so the stored order is always question first.
			createdAt: now + 1,
			streaming: true,
		};

		// What was said so far, as plain text: the last few turns are enough context for the model.
		const history: NonNullable<AgentContext['history']> = this.messages()
			.map((message) => ({
				role: message.role,
				content: message.blocks.map((block) => (block.kind === 'text' ? block.text : '')).join('').trim(),
			}))
			.filter((message) => message.content)
			.slice(-12);

		this.messages.update((list) => [...list, question, reply]);
		this.busy.set(true);
		this.startedAt.set(Date.now());
		this.finishedAt.set(0);
		this._projects.touch(projectId);

		const abort = new AbortController();

		this._abort = abort;
		this._timedOut = false;

		// If the agent says nothing for too long, the reply ends by itself and the chat never stays busy.
		let lastEvent = Date.now();
		const watchdog = setInterval(() => {
			if (Date.now() - lastEvent > IDLE_LIMIT_MS) {
				this._timedOut = true;
				abort.abort();
			}
		}, 5000);

		try {
			const context: AgentContext = {
				projectName: project.name,
				mode,
				language: this._language.language(),
				signal: abort.signal,
				history,
			};
			const settings = this._agent.settings();
			const events =
				settings.mode === 'remote'
					? this._remote.run(prompt, projectId, context, settings.hostId)
					: this._link.run(prompt, projectId, context, settings);

			for await (const event of events) {
				lastEvent = Date.now();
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
				{
					kind: 'text',
					text: `_${this._translate.translate(this._timedOut ? 'The agent did not answer for 2 minutes, so the reply was stopped.' : 'Interrupted by you.')()}_`,
				},
			]);
		} finally {
			this.messages.update((list) =>
				list.map((message) => (message.id === reply.id ? { ...message, streaming: false } : message)),
			);
			clearInterval(watchdog);
			this.lastSeconds.set(Math.max(1, Math.round((Date.now() - this.startedAt()) / 1000)));
			this.finishedAt.set(Date.now());
			this.startedAt.set(0);
			this.busy.set(false);
			this._abort = null;

			const finished = this.messages().filter((message) => message.id === question.id || message.id === reply.id);

			await this._persist(projectId, finished);
		}
	}

	/** Interrupts the running reply (the Escape key in the composer). */
	stop() {
		this._abort?.abort();
	}

	async clear() {
		const projectId = this._projectId;

		this.stop();
		this.messages.set([]);

		if (!projectId) {
			return;
		}

		// The agent forgets the conversation too: the next message opens a fresh session.
		this._link.forget(projectId);
		this._remote.forget(projectId);

		try {
			const [db, { collection, getDocs, writeBatch }] = await Promise.all([
				this._firebase.db(),
				import('firebase/firestore'),
			]);
			const stored = await getDocs(collection(db, PROJECTS_COLLECTION, projectId, MESSAGES_COLLECTION));
			const batch = writeBatch(db);

			stored.forEach((message) => batch.delete(message.ref));
			await batch.commit();
		} catch {
			// The chat is already empty on screen; a failed cleanup is retried the next time.
		}
	}

	private _patch(id: string, update: (blocks: ChatBlock[]) => ChatBlock[]) {
		this.messages.update((list) =>
			list.map((message) =>
				message.id === id ? { ...message, blocks: update(message.blocks) } : message,
			),
		);
	}

	private async _load(projectId: string) {
		let loaded: ChatMessage[] = [];

		try {
			const [db, { collection, getDocs, orderBy, query }] = await Promise.all([
				this._firebase.db(),
				import('firebase/firestore'),
			]);
			const snapshot = await getDocs(
				query(collection(db, PROJECTS_COLLECTION, projectId, MESSAGES_COLLECTION), orderBy('createdAt')),
			);

			loaded = snapshot.docs.map((item) => {
				const value = item.data();

				return {
					id: item.id,
					role: value['role'] === 'user' ? 'user' : 'assistant',
					blocks: (value['blocks'] as ChatBlock[] | undefined) ?? [],
					createdAt: Number(value['createdAt'] ?? 0),
					streaming: false,
				};
			});
		} catch {
			// Rules not published yet, or offline: the chat starts empty.
		}

		// The person may have opened another project while this one was loading.
		if (this._projectId === projectId) {
			this.messages.set(loaded);
			this.ready.set(true);
		}
	}

	private async _persist(projectId: string, messages: ChatMessage[]) {
		try {
			const [db, { doc, writeBatch }] = await Promise.all([this._firebase.db(), import('firebase/firestore')]);
			const batch = writeBatch(db);

			for (const message of messages) {
				batch.set(doc(db, PROJECTS_COLLECTION, projectId, MESSAGES_COLLECTION, message.id), {
					role: message.role,
					blocks: message.blocks,
					createdAt: message.createdAt,
				});
			}

			await batch.commit();
		} catch {
			// The conversation stays on screen; it is saved again with the next message.
		}
	}
}
