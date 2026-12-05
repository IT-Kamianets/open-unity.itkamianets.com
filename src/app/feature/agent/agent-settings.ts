/** Which brain answers in the chat: the scripted demo or a model served by Ollama. */
export type AgentProvider = 'demo' | 'ollama';

/** How the model is chosen: by the request, or always the same one. */
export type ModelRouting = 'auto' | 'strong' | 'fast';

export interface AgentSettings {
	provider: AgentProvider;
	/** Address of the Ollama server, for example `http://localhost:11434`. */
	host: string;
	/** Bigger model: writes C# and handles harder questions. */
	strongModel: string;
	/** Smaller model: answers short requests about the scene quickly. */
	fastModel: string;
	routing: ModelRouting;
	/** Lets the model think before it answers (slower, better for hard questions). */
	thinking: boolean;
	/** Context window in tokens; a smaller one keeps the model fully on the graphics card. */
	contextSize: number;
}

export const CONTEXT_SIZES = [4096, 8192, 16384];

/** Hints that a request is about code or needs real reasoning, so the strong model should answer. */
const CODE_HINTS = /(\b(script|class|function|method|code|c#|csharp|monobehaviour|shader|prefab|component|bug|error|exception|fix|refactor|implement|write|debug)\b|```)/i;
const CODE_HINTS_UK = ['скрипт', 'клас', 'функці', 'метод', 'код', 'помилк', 'баг', 'виправ', 'реаліз', 'шейдер', 'напиши', 'поясни'];

/**
 * Picks the model for a request. Short commands about the scene go to the fast model, which called
 * tools just as reliably in the tests; code and anything long or explanatory goes to the strong one.
 */
export function chooseModel(prompt: string, settings: AgentSettings): { model: string; reason: 'always' | 'code' | 'simple' } {
	if (settings.routing === 'strong') {
		return { model: settings.strongModel, reason: 'always' };
	}

	if (settings.routing === 'fast') {
		return { model: settings.fastModel, reason: 'always' };
	}

	const text = prompt.toLowerCase();
	const needsStrong = prompt.length > 400 || CODE_HINTS.test(prompt) || CODE_HINTS_UK.some((hint) => text.includes(hint));

	return needsStrong ? { model: settings.strongModel, reason: 'code' } : { model: settings.fastModel, reason: 'simple' };
}

/** A developer on localhost gets Ollama by default; visitors of the public site get the demo. */
export function defaultSettings(hostname: string): AgentSettings {
	const local = hostname === 'localhost' || hostname === '127.0.0.1';

	return {
		provider: local ? 'ollama' : 'demo',
		host: 'http://localhost:11434',
		// One model for now: in the tests the 4b was as good as the 9b for tool calls, faster, and it
		// stays fully on an 8 GB graphics card. Put a bigger model here when a stronger server exists.
		strongModel: 'qwen3.5:4b',
		fastModel: 'qwen3.5:4b',
		routing: 'auto',
		thinking: false,
		contextSize: 8192,
	};
}
