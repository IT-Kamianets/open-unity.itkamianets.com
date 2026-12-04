/** `edit` lets the agent change files; `plan` only reads and proposes a plan. */
export type ChatMode = 'edit' | 'plan';

export interface TextBlock {
	kind: 'text';
	text: string;
}

/** One tool call, rendered like a Claude Code step: `● Read(src/app.ts)` with indented output. */
export interface ToolBlock {
	kind: 'tool';
	id: string;
	tool: string;
	target: string;
	status: 'running' | 'done';
	/** Output lines; lines starting with `+` / `-` are shown as a diff. */
	lines: string[];
}

export type ChatBlock = TextBlock | ToolBlock;

export interface ChatMessage {
	id: string;
	role: 'user' | 'assistant';
	blocks: ChatBlock[];
	createdAt: number;
	streaming?: boolean;
}

/** What the agent emits while it works on a prompt. */
export type AgentEvent =
	| { type: 'tool-start'; id: string; tool: string; target: string }
	| { type: 'tool-done'; id: string; lines: string[] }
	| { type: 'text'; chunk: string };

export interface AgentContext {
	projectName: string;
	mode: ChatMode;
	/** Interface language code (`uk` or `en`); replies are written in it. */
	language: string;
	signal: AbortSignal;
	/** The conversation so far (plain text of earlier questions and answers), oldest first. */
	history?: { role: 'user' | 'assistant'; content: string }[];
}
