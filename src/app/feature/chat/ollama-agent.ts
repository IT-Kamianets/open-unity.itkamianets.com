import { AgentSettings, chooseModel } from '../agent/agent-settings';
import { AgentContext, AgentEvent } from './chat.interface';

/**
 * The real agent: streams the answer of a model served by Ollama into the chat. It has the same
 * shape as the scripted demo (`AsyncGenerator<AgentEvent>`), so the chat does not care which one runs.
 *
 * It cannot touch files or the Unity Editor yet: that is the job of the future `ai-core` and
 * `ai-unity` packages on the agent host. Until then the system prompt tells the model to be honest
 * about it and to give steps or C# code instead of pretending that it changed the scene.
 */
export async function* runOllamaAgent(
	prompt: string,
	context: AgentContext,
	settings: AgentSettings,
): AsyncGenerator<AgentEvent> {
	const uk = context.language === 'uk';
	const tr = (en: string, ua: string) => (uk ? ua : en);
	const host = settings.host.replace(/\/+$/, '');
	const origin = typeof location === 'undefined' ? '' : location.origin;
	const choice = chooseModel(prompt, settings);

	// Which model answers, shown like a tool step so the person can see why the answer takes a while.
	yield { type: 'tool-start', id: 'model', tool: 'Model', target: choice.model };
	yield {
		type: 'tool-done',
		id: 'model',
		lines: [
			choice.reason === 'always'
				? tr('Chosen in Settings', 'Обрано в налаштуваннях')
				: choice.reason === 'code'
					? tr('Code or a longer request: the strong model', 'Код або довший запит: сильна модель')
					: tr('A short request: the fast model', 'Короткий запит: швидка модель'),
		],
	};

	let response: Response;

	try {
		response = await fetch(`${host}/api/chat`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			signal: context.signal,
			body: JSON.stringify({
				model: choice.model,
				stream: true,
				think: settings.thinking,
				messages: [
					{ role: 'system', content: systemPrompt(context) },
					...(context.history ?? []),
					{ role: 'user', content: prompt },
				],
				options: { num_ctx: settings.contextSize, temperature: 0.4 },
			}),
		});
	} catch (error) {
		if (error instanceof DOMException && error.name === 'AbortError') {
			throw error;
		}

		yield {
			type: 'text',
			chunk: tr(
				`Could not reach Ollama at ${host}. Check that it is running and that \`OLLAMA_ORIGINS\` allows ${origin || 'this site'}, or switch to the demo agent in Settings → Agent.`,
				`Не вдалося з'єднатися з Ollama за адресою ${host}. Перевірте, що він запущений і що \`OLLAMA_ORIGINS\` дозволяє ${origin || 'цей сайт'}, або перемкніться на демо-агента в Налаштування → Агент.`,
			),
		};

		return;
	}

	if (!response.ok || !response.body) {
		const detail = await response.text().catch(() => '');
		const missing = response.status === 404 || /not found/i.test(detail);

		yield {
			type: 'text',
			chunk: missing
				? tr(
						`The model ${choice.model} is not installed on the server. Install it with: \`ollama pull ${choice.model}\``,
						`Модель ${choice.model} не встановлено на сервері. Встановіть її командою: \`ollama pull ${choice.model}\``,
					)
				: tr(`Ollama answered with an error (${response.status}). ${detail}`, `Ollama відповів помилкою (${response.status}). ${detail}`),
		};

		return;
	}

	// The answer arrives as lines of JSON; the model's own "thinking" comes first when it is on.
	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let buffer = '';
	let thinkingStartedAt = 0;
	let thinkingOpen = false;
	let produced = false;

	const closeThinking = function* (): Generator<AgentEvent> {
		if (thinkingOpen) {
			thinkingOpen = false;

			const seconds = Math.max(1, Math.round((Date.now() - thinkingStartedAt) / 1000));

			yield {
				type: 'tool-done',
				id: 'thinking',
				lines: [tr(`Thought for ${seconds} s`, `Роздуми тривали ${seconds} с`)],
			};
		}
	};

	try {
		while (true) {
			const { done, value } = await reader.read();

			if (done) {
				break;
			}

			buffer += decoder.decode(value, { stream: true });

			let newline = buffer.indexOf('\n');

			while (newline >= 0) {
				const line = buffer.slice(0, newline).trim();

				buffer = buffer.slice(newline + 1);
				newline = buffer.indexOf('\n');

				if (!line) {
					continue;
				}

				const part = JSON.parse(line) as { message?: { content?: string; thinking?: string }; error?: string };

				if (part.error) {
					yield* closeThinking();
					yield { type: 'text', chunk: part.error };

					return;
				}

				if (part.message?.thinking) {
					if (!thinkingOpen) {
						thinkingOpen = true;
						thinkingStartedAt = Date.now();

						yield { type: 'tool-start', id: 'thinking', tool: 'Thinking', target: '' };
					}
				}

				if (part.message?.content) {
					yield* closeThinking();
					produced = true;

					yield { type: 'text', chunk: part.message.content };
				}
			}
		}
	} finally {
		reader.cancel().catch(() => undefined);
	}

	yield* closeThinking();

	if (!produced) {
		yield { type: 'text', chunk: tr('The model returned an empty answer. Try asking again.', 'Модель повернула порожню відповідь. Спробуйте запитати ще раз.') };
	}
}

function systemPrompt(context: AgentContext): string {
	const language = context.language === 'uk' ? 'Ukrainian' : 'English';

	return [
		`You are OpenUnity, an assistant for Unity game developers. You are working in the project "${context.projectName}".`,
		`Always answer in ${language}, unless the user writes in another language.`,
		'Be concise and practical. Use Markdown: short paragraphs, lists, and fenced code blocks with a language tag. Write correct C# for Unity (use Time.deltaTime for time-based movement, cache component references).',
		'You cannot open project files or control the Unity Editor yet. Never claim that you changed a scene, created an object or ran a command. Instead explain the steps in the editor or give the C# code the user can paste.',
		context.mode === 'plan'
			? 'Plan mode: do not write final code. Reply with a short numbered plan and mention the files or objects it touches.'
			: 'Edit mode: when the request needs code, give the complete script.',
	].join('\n');
}
