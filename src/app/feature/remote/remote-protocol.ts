/**
 * What the site and a host computer say to each other through Firestore (project vroom-8ef42,
 * collections that start with `openunity_`). The host is the computer with the Unity project and the
 * agent; the client is any other device of the same user. Only the owner can read or write any of it
 * (see firebase/firestore.rules), and the agent still asks before every change.
 *
 *   openunity_hosts/{hostId}                 the host: name, project, last heartbeat, last scene
 *   openunity_hosts/{hostId}/turns/{id}      a message of the user for the agent
 *   openunity_hosts/{hostId}/events/{id}     what the agent answers, step by step
 *   openunity_hosts/{hostId}/approvals/{id}  the user's answer to an approval question
 *
 * This file has no framework imports so that it can be tested with plain Node.
 */

export const HOSTS_COLLECTION = 'openunity_hosts';
export const TURNS = 'turns';
export const EVENTS = 'events';
export const APPROVALS = 'approvals';

/** The host writes a heartbeat this often; a host that missed three of them is offline. */
export const HEARTBEAT_MS = 30_000;
export const OFFLINE_AFTER_MS = HEARTBEAT_MS * 3;
/** How long a client waits for the host to pick up its message before it says so. */
export const PICKUP_TIMEOUT_MS = 20_000;
/** The scene text kept on the host document (Firestore documents are limited to 1 MB). */
export const SCENE_MAX_CHARS = 30_000;

export interface HostDoc {
	ownerId: string;
	name: string;
	/** The Unity project folder the agent works in, for display. */
	project: string;
	/** Name and model of the agent on the host. */
	agent: string;
	/** Milliseconds since epoch of the last heartbeat; 0 when the host went offline on purpose. */
	lastSeen: number;
	/** The last scene the agent read (`unity.scene.read`) and when. */
	scene: string;
	sceneAt: number;
}

export type TurnStatus = 'pending' | 'running' | 'done';

export interface TurnDoc {
	ownerId: string;
	text: string;
	/** Groups the turns of one conversation: the host keeps one agent session per key. */
	conversation: string;
	status: TurnStatus;
	/** The client asks the host to stop the turn. */
	cancel: boolean;
	createdAt: number;
}

export type EventKind = 'text' | 'tool-start' | 'tool-done' | 'approval' | 'error' | 'end';

export interface EventDoc {
	ownerId: string;
	turnId: string;
	/** Order inside the turn: Firestore does not keep the order of writes. */
	seq: number;
	kind: EventKind;
	/** `text`, `error`, `end`: the words. */
	text?: string;
	/** `tool-start`, `tool-done`, `approval`: the call. */
	callId?: string;
	tool?: string;
	target?: string;
	lines?: string[];
	/** `approval`: what will happen if the user allows it. */
	summary?: string;
	createdAt: number;
}

export interface ApprovalDoc {
	ownerId: string;
	approved: boolean;
	createdAt: number;
}

/** The chat's own event shape (the same as `AgentEvent` in chat.interface.ts, plus approvals). */
export type RelayEvent =
	| { type: 'tool-start'; id: string; tool: string; target: string }
	| { type: 'tool-done'; id: string; lines: string[] }
	| { type: 'text'; chunk: string }
	| { type: 'approval'; callId: string; tool: string; summary: string }
	| { type: 'error'; message: string }
	| { type: 'end' };

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

/** The Firestore document for one event of a turn. Strings are clipped to what the rules allow. */
export function toEventDoc(ownerId: string, turnId: string, seq: number, event: RelayEvent, now: number): EventDoc {
	const base = { ownerId, turnId, seq, createdAt: now };

	switch (event.type) {
		case 'text':
			return { ...base, kind: 'text', text: clip(event.chunk, 8000) };
		case 'tool-start':
			return { ...base, kind: 'tool-start', callId: event.id, tool: clip(event.tool, 120), target: clip(event.target, 300) };
		case 'tool-done':
			return { ...base, kind: 'tool-done', callId: event.id, lines: event.lines.slice(0, 20).map((line) => clip(line, 400)) };
		case 'approval':
			return { ...base, kind: 'approval', callId: event.callId, tool: clip(event.tool, 120), summary: clip(event.summary, 400) };
		case 'error':
			return { ...base, kind: 'error', text: clip(event.message, 2000) };
		case 'end':
			return { ...base, kind: 'end' };
	}
}

/** The chat event of a stored document, or `null` for a document that is not valid. */
export function fromEventDoc(doc: Partial<EventDoc>): RelayEvent | null {
	switch (doc.kind) {
		case 'text':
			return typeof doc.text === 'string' ? { type: 'text', chunk: doc.text } : null;
		case 'tool-start':
			return doc.callId && doc.tool ? { type: 'tool-start', id: doc.callId, tool: doc.tool, target: doc.target ?? '' } : null;
		case 'tool-done':
			return doc.callId ? { type: 'tool-done', id: doc.callId, lines: Array.isArray(doc.lines) ? doc.lines.map(String) : [] } : null;
		case 'approval':
			return doc.callId ? { type: 'approval', callId: doc.callId, tool: doc.tool ?? '', summary: doc.summary ?? '' } : null;
		case 'error':
			return { type: 'error', message: doc.text ?? '' };
		case 'end':
			return { type: 'end' };
		default:
			return null;
	}
}

/** Events in the order the agent produced them. Equal numbers keep their given order. */
export function sortEvents<T extends { seq?: number }>(docs: T[]): T[] {
	return docs.map((doc, index) => ({ doc, index })).sort((a, b) => (a.doc.seq ?? 0) - (b.doc.seq ?? 0) || a.index - b.index).map(({ doc }) => doc);
}

/** True when the host has written a heartbeat recently. */
export function isHostOnline(lastSeen: number | undefined, now: number): boolean {
	return !!lastSeen && now - lastSeen <= OFFLINE_AFTER_MS;
}

/** The next turn to run: the oldest pending one. */
export function nextPending<T extends { status?: string; createdAt?: number }>(turns: T[]): T | undefined {
	return turns.filter((turn) => turn.status === 'pending').sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))[0];
}

/** The scene text for the host document: what `unity.scene.read` answered, cut to the limit. */
export function sceneText(output: string): string {
	return clip(output, SCENE_MAX_CHARS);
}
