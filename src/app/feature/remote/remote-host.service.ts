import { inject, Service, signal } from '@angular/core';
import { AgentApiError, AgentClient, compactInput, describeError } from '@wawjs/ai-client';
import type { Unsubscribe } from 'firebase/firestore';
import { AgentSettingsService } from '../agent/agent-settings.service';
import { AuthService } from '../auth/auth.service';
import { FirebaseService } from '../firebase/firebase.service';
import { createId, readStore, writeStore } from '../storage/local-store';
import {
	APPROVALS,
	EVENTS,
	HEARTBEAT_MS,
	HOSTS_COLLECTION,
	nextPending,
	RelayEvent,
	sceneText,
	toEventDoc,
	TurnDoc,
	TURNS,
} from './remote-protocol';

const HOST_KEY = 'openunity.host';
const HOST_SESSIONS_KEY = 'openunity.host.sessions';

interface HostSaved {
	enabled: boolean;
	id: string;
	name: string;
}

type PendingTurn = Partial<TurnDoc> & { id: string };

/**
 * The host side of the remote control. Runs in the desktop app of the computer that has the Unity
 * project (VRoom) and the agent: it listens (Firestore `onSnapshot`) for messages the user sent from
 * another device, gives each to the local agent through `@wawjs/ai-client`, and writes what the agent
 * does back as events. The agent's approval questions go to the device the user is on, and the
 * answer comes back the same way. The agent stays on this computer; Firestore only carries text.
 */
@Service()
export class RemoteHostService {
	private readonly _firebase = inject(FirebaseService);
	private readonly _auth = inject(AuthService);
	private readonly _settings = inject(AgentSettingsService);
	private readonly _saved = readStore<Partial<HostSaved>>(HOST_KEY, {});

	/** On while this computer serves the user's other devices. */
	readonly enabled = signal(this._saved.enabled === true);
	readonly status = signal<'off' | 'starting' | 'online' | 'error'>('off');
	readonly error = signal('');
	readonly name = signal(this._saved.name || 'My computer');
	readonly id = this._saved.id || createId('host');

	private _stops: Unsubscribe[] = [];
	private _timer: ReturnType<typeof setInterval> | undefined;
	private _pending: PendingTurn[] = [];
	private _busy = false;
	private _client: AgentClient | null = null;
	private _hostPath: ['openunity_hosts', string] | null = null;

	constructor() {
		this._persist();
	}

	/** Starts at app launch when the user turned the host on before. */
	async resume() {
		if (this.enabled() && this.status() === 'off') {
			await this.start();
		}
	}

	setName(name: string) {
		this.name.set(name.trim() || 'My computer');
		this._persist();
	}

	async start() {
		const user = this._auth.user();

		if (!user) {
			this._fail('Sign in first.');

			return;
		}

		this.enabled.set(true);
		this.status.set('starting');
		this.error.set('');
		this._persist();

		try {
			const { agentUrl, agentToken } = this._settings.settings();
			const client = new AgentClient({ url: agentUrl, token: agentToken });
			const info = await client.info();
			const [db, fs] = await Promise.all([this._firebase.db(), import('firebase/firestore')]);
			const hostRef = fs.doc(db, HOSTS_COLLECTION, this.id);
			const agent = `${info.agent.name} · ${info.model}`;

			this._client = client;
			this._hostPath = [HOSTS_COLLECTION, this.id];

			if ((await fs.getDoc(hostRef)).exists()) {
				await fs.updateDoc(hostRef, { name: this.name(), agent, lastSeen: Date.now() });
			} else {
				await fs.setDoc(hostRef, {
					ownerId: user.id,
					name: this.name(),
					project: '',
					agent,
					lastSeen: Date.now(),
					scene: '',
					sceneAt: 0,
				});
			}

			this._timer = setInterval(() => void fs.updateDoc(hostRef, { lastSeen: Date.now() }).catch(() => undefined), HEARTBEAT_MS);
			this._stops.push(
				fs.onSnapshot(
					fs.query(fs.collection(db, HOSTS_COLLECTION, this.id, TURNS), fs.where('status', '==', 'pending')),
					(snapshot) => {
						this._pending = snapshot.docs.map((item) => ({ id: item.id, ...(item.data() as Partial<TurnDoc>) }));
						void this._pump();
					},
					(error) => this._fail(describeError(error)),
				),
			);
			this.status.set('online');
		} catch (error) {
			this._fail(describeError(error));
		}
	}

	/** Leaves the host on in the settings but stops serving for now (the user signed out). */
	async pause() {
		if (this.status() === 'off') {
			return;
		}

		await this._shutdown(true);
		this.status.set('off');
	}

	/** Stops serving: the host shows as offline on the other devices. */
	async stop() {
		this.enabled.set(false);
		this._persist();
		await this._shutdown(true);
		this.status.set('off');
	}

	private async _shutdown(markOffline: boolean) {
		clearInterval(this._timer);
		this._stops.splice(0).forEach((stop) => stop());
		this._pending = [];

		if (markOffline && this._hostPath) {
			try {
				const [db, fs] = await Promise.all([this._firebase.db(), import('firebase/firestore')]);

				await fs.updateDoc(fs.doc(db, ...this._hostPath), { lastSeen: 0 });
			} catch {
				// The heartbeat stops anyway, so the host turns offline by itself after a minute and a half.
			}
		}
	}

	private _fail(message: string) {
		this.error.set(message);
		this.status.set('error');
		void this._shutdown(false);
	}

	private _persist() {
		writeStore(HOST_KEY, { enabled: this.enabled(), id: this.id, name: this.name() } satisfies HostSaved);
	}

	/** Runs the waiting messages one after another: the agent works on one turn at a time. */
	private async _pump() {
		if (this._busy) {
			return;
		}

		this._busy = true;

		try {
			for (let turn = nextPending(this._pending); turn && this.status() === 'online'; turn = nextPending(this._pending)) {
				this._pending = this._pending.filter((item) => item.id !== turn!.id);
				await this._run(turn);
			}
		} finally {
			this._busy = false;
		}
	}

	private async _run(turn: PendingTurn) {
		const client = this._client;
		const user = this._auth.user();

		if (!client || !user) {
			return;
		}

		const [db, fs] = await Promise.all([this._firebase.db(), import('firebase/firestore')]);
		const turnRef = fs.doc(db, HOSTS_COLLECTION, this.id, TURNS, turn.id);
		const events = fs.collection(db, HOSTS_COLLECTION, this.id, EVENTS);
		const waiting: Unsubscribe[] = [];
		let seq = 0;

		const emit = (event: RelayEvent) => fs.addDoc(events, toEventDoc(user.id, turn.id, seq++, event, Date.now()));

		try {
			await fs.updateDoc(turnRef, { status: 'running' });

			const sessionId = await this._session(client, turn.conversation || turn.id);

			// The user pressed Stop on the other device.
			waiting.push(
				fs.onSnapshot(turnRef, (snapshot) => {
					if (snapshot.data()?.['cancel'] === true) {
						void client.cancel(sessionId).catch(() => undefined);
					}
				}),
			);

			for await (const event of client.sendMessage(sessionId, turn.text ?? '')) {
				switch (event.type) {
					case 'text':
						await emit({ type: 'text', chunk: event.delta });
						break;
					case 'tool_call':
						await emit({ type: 'tool-start', id: event.callId, tool: event.tool, target: compactInput(event.input, 80) });
						break;
					case 'approval_request': {
						await emit({ type: 'approval', callId: event.callId, tool: event.tool, summary: event.summary });

						const callId = event.callId;
						let stop: Unsubscribe = () => undefined;

						stop = fs.onSnapshot(fs.doc(db, HOSTS_COLLECTION, this.id, APPROVALS, callId), (snapshot) => {
							if (snapshot.exists()) {
								stop();
								void client
									.approve(sessionId, {
										callId,
										approved: snapshot.data()['approved'] === true,
										...(snapshot.data()['approved'] === true ? {} : { reason: 'Refused by the user.' }),
									})
									.catch(() => undefined);
							}
						});
						waiting.push(() => stop());
						break;
					}
					case 'tool_result':
						await emit({ type: 'tool-done', id: event.callId, lines: [...(event.isError ? ['Error:'] : []), ...event.output.split('\n').slice(0, 14)] });

						if (event.tool === 'unity.scene.read' && !event.isError && this._hostPath) {
							await fs
								.updateDoc(fs.doc(db, ...this._hostPath), { scene: sceneText(event.output), sceneAt: Date.now() })
								.catch(() => undefined);
						}

						break;
					case 'error':
						await emit({ type: 'error', message: event.message });
						break;
					default:
						break;
				}
			}
		} catch (error) {
			if (error instanceof AgentApiError && error.status === 404) {
				// The agent lost this conversation (a new data folder): the next message starts a fresh one.
				const sessions = readStore<Record<string, string>>(HOST_SESSIONS_KEY, {});

				delete sessions[turn.conversation || turn.id];
				writeStore(HOST_SESSIONS_KEY, sessions);
			}

			await emit({ type: 'error', message: describeError(error) }).catch(() => undefined);
		} finally {
			waiting.forEach((stop) => stop());
			await emit({ type: 'end' }).catch(() => undefined);
			await fs.updateDoc(turnRef, { status: 'done' }).catch(() => undefined);
		}
	}

	/** One agent session per conversation of the other device; remembered on this computer. */
	private async _session(client: AgentClient, conversation: string): Promise<string> {
		const sessions = readStore<Record<string, string>>(HOST_SESSIONS_KEY, {});

		if (sessions[conversation]) {
			return sessions[conversation];
		}

		const session = await client.createSession({ title: 'Remote' });

		writeStore(HOST_SESSIONS_KEY, { ...sessions, [conversation]: session.id });

		return session.id;
	}
}
