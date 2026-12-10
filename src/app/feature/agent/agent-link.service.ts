import { Service, signal } from '@angular/core';
import { AgentApiError, AgentClient, compactInput, describeError } from '@wawjs/ai-client';
import { AgentContext, AgentEvent } from '../chat/chat.interface';
import { readStore, writeStore } from '../storage/local-store';
import { projectNote } from '../vroom/vroom-sync';
import { AgentSettings } from './agent-settings';

const SESSIONS_KEY = 'openunity.agent.sessions';

/** A tool the agent wants to run and the user must allow first (it changes something). */
export interface PendingApproval {
	callId: string;
	tool: string;
	summary: string;
}

/**
 * The link to the openUnity agent (`open-unity --serve`): one agent session per project, the stream
 * of its events turned into the chat's own events, and the approvals the agent asks for. The agent
 * keeps the real work (Unity, Assetra, Firebase); this app only talks to it through `@wawjs/ai-client`.
 */
@Service()
export class AgentLinkService {
	/** Set while the agent waits for the user to allow or refuse a change. */
	readonly pendingApproval = signal<PendingApproval | null>(null);

	private _client: AgentClient | null = null;
	private _clientKey = '';
	private _sessionId = '';
	private _answer: ((approved: boolean) => void) | null = null;

	/** Answers the question the agent is waiting on. */
	answer(approved: boolean) {
		this._answer?.(approved);
	}

	/** The next message of this project starts a fresh agent session (the chat was cleared). */
	forget(projectId: string) {
		const sessions = readStore<Record<string, string>>(SESSIONS_KEY, {});

		delete sessions[projectId];
		writeStore(SESSIONS_KEY, sessions);
	}

	/** Asks the agent who it is; throws when it cannot be reached or the token is wrong. */
	async check(settings: AgentSettings): Promise<{ name: string; model: string; tools: number }> {
		const info = await this._connect(settings).info();

		return { name: info.agent.name, model: info.model, tools: info.tools.length };
	}

	async *run(prompt: string, projectId: string, context: AgentContext, settings: AgentSettings): AsyncGenerator<AgentEvent> {
		const uk = context.language === 'uk';
		const tr = (en: string, ua: string) => (uk ? ua : en);
		const client = this._connect(settings);

		try {
			const sessionId = await this._session(client, projectId, context.projectName);
			const abort = () => void client.cancel(sessionId).catch(() => undefined);

			context.signal.addEventListener('abort', abort, { once: true });
			this._sessionId = sessionId;

			try {
				for await (const event of client.sendMessage(sessionId, projectNote(context.projectName, prompt), context.signal)) {
					switch (event.type) {
						case 'text':
							yield { type: 'text', chunk: event.delta };
							break;
						case 'tool_call':
							yield { type: 'tool-start', id: event.callId, tool: event.tool, target: compactInput(event.input, 80) };
							break;
						case 'approval_request':
							this._ask(client, sessionId, { callId: event.callId, tool: event.tool, summary: event.summary });
							break;
						case 'tool_result':
							yield {
								type: 'tool-done',
								id: event.callId,
								lines: [...(event.isError ? [tr('Error:', 'Помилка:')] : []), ...event.output.split('\n').slice(0, 14)],
							};
							break;
						case 'error':
							yield { type: 'text', chunk: event.message };
							break;
						case 'done':
							if (event.stopReason === 'max_steps') {
								yield {
									type: 'text',
									chunk: tr(
										'\n\nI stopped after many steps. Tell me how to continue.',
										'\n\nЯ зупинився після багатьох кроків. Підкажіть, як продовжити.',
									),
								};
							}
							break;
						default:
							break;
					}
				}
			} finally {
				context.signal.removeEventListener('abort', abort);
				this.clearApproval();
			}

			if (context.signal.aborted) {
				throw new DOMException('Aborted', 'AbortError');
			}
		} catch (error) {
			if (context.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
				throw new DOMException('Aborted', 'AbortError');
			}

			if (error instanceof AgentApiError && error.status === 404 && this._sessionId) {
				// The agent lost this session (new data folder): the next try starts a fresh one.
				this.forget(projectId);
			}

			yield {
				type: 'text',
				chunk: tr(
					`Could not talk to the openUnity agent at ${settings.agentUrl}: ${describeError(error)}. Start it with \`open-unity --serve\` and check the address and token in Settings → Agent.`,
					`Не вдалося зв'язатися з агентом openUnity за адресою ${settings.agentUrl}: ${describeError(error)}. Запустіть його командою \`open-unity --serve\` і перевірте адресу та токен в Налаштування → Агент.`,
				),
			};
		}
	}

	private _connect(settings: AgentSettings): AgentClient {
		const key = `${settings.agentUrl}\n${settings.agentToken}`;

		if (!this._client || key !== this._clientKey) {
			this._client = new AgentClient({ url: settings.agentUrl, token: settings.agentToken });
			this._clientKey = key;
		}

		return this._client;
	}

	/** The agent session of a project; created the first time and remembered in this browser. */
	private async _session(client: AgentClient, projectId: string, title: string): Promise<string> {
		const sessions = readStore<Record<string, string>>(SESSIONS_KEY, {});

		if (sessions[projectId]) {
			return sessions[projectId];
		}

		const session = await client.createSession({ title });

		writeStore(SESSIONS_KEY, { ...sessions, [projectId]: session.id });

		return session.id;
	}

	/** Shows the question and sends the answer to the agent without blocking the event stream. */
	private _ask(client: AgentClient, sessionId: string, request: PendingApproval) {
		this.askApproval(request, (approved) => {
			void client.approve(sessionId, { callId: request.callId, approved, ...(approved ? {} : { reason: 'Refused by the user.' }) }).catch(() => undefined);
		});
	}

	/** Shows the question in the chat; `answer` runs once with what the user chose. Used by the local and the remote agent. */
	askApproval(request: PendingApproval, answer: (approved: boolean) => void) {
		this.pendingApproval.set(request);
		this._answer = (approved) => {
			this.clearApproval();
			answer(approved);
		};
	}

	/** Takes the question away (the turn ended or was stopped). */
	clearApproval() {
		this._answer = null;
		this.pendingApproval.set(null);
	}
}
