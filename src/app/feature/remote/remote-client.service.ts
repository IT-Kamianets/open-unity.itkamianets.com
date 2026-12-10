import { computed, inject, Service, signal } from '@angular/core';
import type { Unsubscribe } from 'firebase/firestore';
import { AgentLinkService } from '../agent/agent-link.service';
import { AuthService } from '../auth/auth.service';
import { FirebaseService } from '../firebase/firebase.service';
import { readStore, writeStore } from '../storage/local-store';
import { AgentContext, AgentEvent } from '../chat/chat.interface';
import { projectNote } from '../vroom/vroom-sync';
import {
	APPROVALS,
	EVENTS,
	EventDoc,
	fromEventDoc,
	HostDoc,
	HOSTS_COLLECTION,
	isHostOnline,
	PICKUP_TIMEOUT_MS,
	sortEvents,
	TURNS,
} from './remote-protocol';

const GENERATIONS_KEY = 'openunity.remote.generations';

export interface HostInfo {
	id: string;
	name: string;
	agent: string;
	project: string;
	lastSeen: number;
	scene: string;
	sceneAt: number;
}

/**
 * The client side of the remote control, for any device of the user: the list of the user's host
 * computers (live, `onSnapshot`) and a chat turn that is written to Firestore, picked up by the host,
 * and answered with events that arrive the same way.
 */
@Service()
export class RemoteClientService {
	private readonly _firebase = inject(FirebaseService);
	private readonly _auth = inject(AuthService);
	private readonly _link = inject(AgentLinkService);
	private _stopHosts: Unsubscribe | null = null;
	private _followed = '';

	/** The user's hosts with their last scene; empty until `follow()` has run. */
	readonly hosts = signal<HostInfo[]>([]);
	private readonly _now = signal(Date.now());
	private _tick: ReturnType<typeof setInterval> | undefined;
	/** The hosts with `online` kept fresh: a host that stops its heartbeat turns offline by itself. */
	readonly hostList = computed(() => this.hosts().map((host) => ({ ...host, online: isHostOnline(host.lastSeen, this._now()) })));
	/** False until the first answer of Firestore. */
	readonly loaded = signal(false);

	/** Starts listening to the user's hosts; safe to call again. */
	async follow() {
		const user = this._auth.user();

		if (!user || this._followed === user.id) {
			return;
		}

		this._stopHosts?.();
		this._followed = user.id;
		clearInterval(this._tick);
		this._tick = setInterval(() => this._now.set(Date.now()), 15_000);

		try {
			const [db, fs] = await Promise.all([this._firebase.db(), import('firebase/firestore')]);

			if (this._followed !== user.id) {
				return;
			}

			this._stopHosts = fs.onSnapshot(
				fs.query(fs.collection(db, HOSTS_COLLECTION), fs.where('ownerId', '==', user.id)),
				(snapshot) => {
					this.hosts.set(
						snapshot.docs.map((item) => {
							const value = item.data() as Partial<HostDoc>;

							return {
								id: item.id,
								name: value.name ?? '',
								agent: value.agent ?? '',
								project: value.project ?? '',
								lastSeen: value.lastSeen ?? 0,
								scene: value.scene ?? '',
								sceneAt: value.sceneAt ?? 0,
							};
						}),
					);
					this.loaded.set(true);
				},
				() => this.loaded.set(true),
			);
		} catch {
			this.loaded.set(true);
		}
	}

	/** The next message of this project starts a fresh conversation on the host (the chat was cleared). */
	forget(projectId: string) {
		const generations = readStore<Record<string, number>>(GENERATIONS_KEY, {});

		writeStore(GENERATIONS_KEY, { ...generations, [projectId]: (generations[projectId] ?? 0) + 1 });
	}

	/** The next `follow()` listens again (another account signed in). */
	unfollow() {
		this._stopHosts?.();
		this._stopHosts = null;
		clearInterval(this._tick);
		this._followed = '';
		this.hosts.set([]);
		this.loaded.set(false);
	}

	private _conversation(projectId: string): string {
		return `${projectId}:${readStore<Record<string, number>>(GENERATIONS_KEY, {})[projectId] ?? 0}`;
	}

	/** Sends one message to the agent on a host computer and yields what comes back. */
	async *run(prompt: string, projectId: string, context: AgentContext, hostId: string): AsyncGenerator<AgentEvent> {
		const uk = context.language === 'uk';
		const tr = (en: string, ua: string) => (uk ? ua : en);
		const user = this._auth.user();
		const conversation = this._conversation(projectId);

		if (!user || !hostId) {
			yield {
				type: 'text',
				chunk: tr('Choose a host computer in Settings → Agent.', 'Оберіть комп’ютер-хост в Налаштування → Агент.'),
			};

			return;
		}

		const [db, fs] = await Promise.all([this._firebase.db(), import('firebase/firestore')]);
		const hostRef = fs.doc(db, HOSTS_COLLECTION, hostId);
		const host = await fs.getDoc(hostRef).catch(() => null);

		if (!host?.exists() || !isHostOnline((host.data() as Partial<HostDoc>).lastSeen, Date.now())) {
			yield {
				type: 'text',
				chunk: tr(
					'The host computer is offline. Open OpenUnity there, turn on “Use this computer as a host” and start the agent (`open-unity --serve`).',
					'Комп’ютер-хост не в мережі. Відкрийте там OpenUnity, увімкніть «Використовувати цей комп’ютер як хост» і запустіть агента (`open-unity --serve`).',
				),
			};

			return;
		}

		const turnRef = await fs.addDoc(fs.collection(db, HOSTS_COLLECTION, hostId, TURNS), {
			ownerId: user.id,
			text: projectNote(context.projectName, prompt),
			conversation,
			status: 'pending',
			cancel: false,
			createdAt: Date.now(),
		});

		// Events arrive in any order; they are shown in the order of `seq`, without gaps.
		const buffer = new Map<number, EventDoc>();
		let wake: (() => void) | undefined;
		let status = 'pending';
		const notify = () => wake?.();
		const stops: Unsubscribe[] = [
			fs.onSnapshot(
				fs.query(fs.collection(db, HOSTS_COLLECTION, hostId, EVENTS), fs.where('turnId', '==', turnRef.id)),
				(snapshot) => {
					for (const item of sortEvents(snapshot.docs.map((d) => d.data() as EventDoc))) {
						buffer.set(item.seq, item);
					}

					notify();
				},
				notify,
			),
			fs.onSnapshot(turnRef, (snapshot) => {
				status = String(snapshot.data()?.['status'] ?? status);
				notify();
			}),
		];
		const abort = () => {
			void fs.updateDoc(turnRef, { cancel: true }).catch(() => undefined);
			notify();
		};
		const startedAt = Date.now();
		let next = 0;
		let finished = false;

		context.signal.addEventListener('abort', abort, { once: true });

		try {
			while (!finished) {
				const doc = buffer.get(next);

				if (!doc) {
					if (context.signal.aborted) {
						throw new DOMException('Aborted', 'AbortError');
					}

					if (status === 'pending' && Date.now() - startedAt > PICKUP_TIMEOUT_MS) {
						yield {
							type: 'text',
							chunk: tr(
								'The host computer did not pick up the message. Check that OpenUnity is open there and the host is turned on.',
								'Комп’ютер-хост не підхопив повідомлення. Перевірте, що там відкрито OpenUnity і хост увімкнено.',
							),
						};
						await fs.updateDoc(turnRef, { cancel: true, status: 'done' }).catch(() => undefined);

						return;
					}

					await new Promise<void>((resolve) => {
						wake = resolve;
						setTimeout(resolve, 1000);
					});
					continue;
				}

				buffer.delete(next++);

				const event = fromEventDoc(doc);

				switch (event?.type) {
					case 'text':
					case 'tool-start':
					case 'tool-done':
						yield event;
						break;
					case 'approval': {
						const callId = event.callId;

						this._link.askApproval({ callId, tool: event.tool, summary: event.summary }, (approved) => {
							void fs
								.setDoc(fs.doc(db, HOSTS_COLLECTION, hostId, APPROVALS, callId), {
									ownerId: user.id,
									approved,
									createdAt: Date.now(),
								})
								.catch(() => undefined);
						});
						break;
					}
					case 'error':
						yield { type: 'text', chunk: event.message };
						break;
					case 'end':
						finished = true;
						break;
					default:
						break;
				}
			}
		} finally {
			context.signal.removeEventListener('abort', abort);
			stops.forEach((stop) => stop());
			this._link.clearApproval();
		}

		if (context.signal.aborted) {
			throw new DOMException('Aborted', 'AbortError');
		}
	}
}
