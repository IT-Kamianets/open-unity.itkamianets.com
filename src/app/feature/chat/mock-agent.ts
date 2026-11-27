import { AgentContext, AgentEvent } from './chat.interface';

/**
 * A scripted stand-in for the real coding agent. It only produces believable tool steps and a
 * streamed answer so the chat interface can be built and tested without a backend. Replies follow
 * the interface language (`context.language`). To connect a real agent, write another
 * `AsyncGenerator<AgentEvent>` with the same signature and use it in `ChatService`.
 */
export async function* runMockAgent(
	prompt: string,
	context: AgentContext,
): AsyncGenerator<AgentEvent> {
	const text = prompt.toLowerCase();
	const uk = context.language === 'uk';
	const tr = (en: string, ua: string) => (uk ? ua : en);
	const slug = context.projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'project';
	let step = 0;
	const nextId = () => `step-${++step}`;

	async function* tool(name: string, target: string, lines: string[], ms = 650) {
		const id = nextId();

		yield { type: 'tool-start', id, tool: name, target } satisfies AgentEvent;
		await wait(ms, context.signal);
		yield { type: 'tool-done', id, lines } satisfies AgentEvent;
	}

	async function* say(message: string) {
		for (const chunk of message.match(/\S+\s*|\n+/g) ?? []) {
			await wait(22, context.signal);
			yield { type: 'text', chunk } satisfies AgentEvent;
		}
	}

	if (/^(hi|hello|hey|привіт|вітаю|добрий)/.test(text.trim())) {
		yield* say(
			tr(
				`Hi! I am the OpenUnity agent, working in **${context.projectName}**. I can read the code, explain it, fix bugs, add features and run commands.\n\nTry: "explain the project structure", "fix the failing test" or "add a settings page".`,
				`Привіт! Я агент OpenUnity і працюю в проєкті **${context.projectName}**. Я можу читати код, пояснювати його, виправляти помилки, додавати функції та виконувати команди.\n\nСпробуйте: «поясни структуру проєкту», «виправ тест, що падає» або «додай сторінку налаштувань».`,
			),
		);

		return;
	}

	yield* tool('Glob', 'src/**/*.ts', [tr(`Found 24 files in ${slug}`, `Знайдено 24 файли в ${slug}`)], 500);

	if (context.mode === 'plan') {
		yield* tool('Read', `src/app/${slug}.service.ts`, [tr('Read 86 lines', 'Прочитано 86 рядків')]);
		yield* say(
			tr(
				`Here is the plan for "${prompt.trim()}":\n\n1. Review the current structure and the files that will change.\n2. Add or update the data model first, so the UI has a stable contract.\n3. Build the UI on top of it with small, reviewable commits.\n4. Cover the new behaviour with tests and run the build.\n\nNothing was changed. Switch to **edit mode** (Shift+Tab) and send the request again to apply it.`,
				`Ось план для «${prompt.trim()}»:\n\n1. Переглянути поточну структуру та файли, які зміняться.\n2. Спочатку додати або оновити модель даних, щоб інтерфейс мав стабільний контракт.\n3. Побудувати інтерфейс поверх неї невеликими комітами, які легко перевірити.\n4. Покрити нову поведінку тестами та запустити збірку.\n\nНічого не змінено. Перемкніться на **режим редагування** (Shift+Tab) і надішліть запит ще раз, щоб застосувати його.`,
			),
		);

		return;
	}

	if (/\b(test|tests|spec)\b/.test(text) || text.includes('тест')) {
		yield* tool(
			'Bash',
			'npm test',
			[
				'PASS  src/app/app.spec.ts',
				'PASS  src/app/services/data.spec.ts',
				'Tests: 12 passed, 12 total',
			],
			1400,
		);
		yield* say(
			tr(
				'All 12 tests pass. I did not need to change any files.',
				'Усі 12 тестів проходять. Мені не довелося змінювати жодних файлів.',
			),
		);

		return;
	}

	if (/\b(fix|bug|error|broken|crash)\b/.test(text) || /(виправ|помилк|баг|збій|краш|не працю)/.test(text)) {
		yield* tool('Grep', 'TODO|FIXME|throw new Error', [
			`src/app/${slug}.service.ts:41:  // FIXME: handle empty list`,
			tr('1 match in 1 file', '1 збіг в 1 файлі'),
		]);
		yield* tool('Read', `src/app/${slug}.service.ts`, [tr('Read 86 lines', 'Прочитано 86 рядків')]);
		yield* tool('Edit', `src/app/${slug}.service.ts`, [
			tr('Updated 1 line', 'Оновлено 1 рядок'),
			'-  return items[0].id;',
			"+  return items[0]?.id ?? '';",
		]);
		yield* tool('Bash', 'npm run build', [tr('Build completed in 8.4s', 'Збірку завершено за 8.4 с')], 1200);
		yield* say(
			tr(
				'The crash came from reading `items[0]` on an empty list. I now return an empty id instead and the build is green.\n\nI can also add a regression test for the empty case if you want.',
				'Збій виникав через читання `items[0]` у порожньому списку. Тепер повертається порожній id, і збірка проходить успішно.\n\nЯкщо хочете, можу також додати регресійний тест для порожнього випадку.',
			),
		);

		return;
	}

	if (/\b(add|create|build|implement|make|new)\b/.test(text) || /(додай|створ|зроби|реаліз|нов)/.test(text)) {
		yield* tool('Read', `src/app/${slug}.routes.ts`, [tr('Read 32 lines', 'Прочитано 32 рядки')]);
		yield* tool('Write', `src/app/features/${slug}-feature.ts`, [
			tr('Wrote 38 lines', 'Записано 38 рядків'),
			'+export class FeatureComponent {',
			"+  readonly title = signal('New feature');",
			'+}',
		]);
		yield* tool('Edit', `src/app/${slug}.routes.ts`, [
			tr('Updated 1 line', 'Оновлено 1 рядок'),
			"+  { path: 'feature', loadComponent: () => import('./features/" + slug + "-feature') },",
		]);
		yield* tool('Bash', 'npm run build', [tr('Build completed in 7.9s', 'Збірку завершено за 7.9 с')], 1200);
		yield* say(
			tr(
				`Done. I created \`${slug}-feature.ts\`, registered its route and the build passes.\n\nNext steps I would suggest:\n- style it with the shared theme tokens\n- add a test for the new route`,
				`Готово. Я створив \`${slug}-feature.ts\`, зареєстрував його маршрут, і збірка проходить.\n\nНаступні кроки, які раджу зробити:\n- оформити його спільними токенами теми\n- додати тест для нового маршруту`,
			),
		);

		return;
	}

	yield* tool('Read', `src/app/${slug}.service.ts`, [tr('Read 86 lines', 'Прочитано 86 рядків')]);
	yield* tool('Read', 'package.json', [tr('Read 34 lines', 'Прочитано 34 рядки')]);
	yield* say(
		tr(
			`I looked through **${context.projectName}**. Here is what I found:\n\n- the app is split into \`features\` (data and services) and \`pages\` (routes)\n- state lives in signals, so templates stay simple\n- the build and tests are driven by \`npm run build\` and \`npm test\`\n\n\`\`\`ts\nexport class ${toPascal(slug)}Service {\n  readonly items = signal<Item[]>([]);\n}\n\`\`\`\n\nTell me what you want to change and I will do it.`,
			`Я переглянув **${context.projectName}**. Ось що я знайшов:\n\n- застосунок поділений на \`features\` (дані та сервіси) і \`pages\` (маршрути)\n- стан зберігається в сигналах, тому шаблони залишаються простими\n- збірка і тести запускаються через \`npm run build\` і \`npm test\`\n\n\`\`\`ts\nexport class ${toPascal(slug)}Service {\n  readonly items = signal<Item[]>([]);\n}\n\`\`\`\n\nСкажіть, що змінити, і я це зроблю.`,
		),
	);
}

function toPascal(value: string): string {
	return value
		.split('-')
		.filter(Boolean)
		.map((part) => part[0]!.toUpperCase() + part.slice(1))
		.join('');
}

/** Resolves after `ms`, or rejects with an AbortError as soon as the signal is aborted. */
function wait(ms: number, signal: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal.aborted) {
			reject(new DOMException('Aborted', 'AbortError'));

			return;
		}

		const timer = setTimeout(() => {
			signal.removeEventListener('abort', onAbort);
			resolve();
		}, ms);
		const onAbort = () => {
			clearTimeout(timer);
			reject(new DOMException('Aborted', 'AbortError'));
		};

		signal.addEventListener('abort', onAbort, { once: true });
	});
}
