// Compares Ollama models for the OpenUnity chat: speed, GPU fit, and how reliably they answer in
// Ukrainian, write Unity C#, call tools and read a long scene list.
//
//   node tools/ollama-benchmark.mjs
//   node tools/ollama-benchmark.mjs --host http://localhost:11434 --models qwen3.5:4b,qwen3.5:9b --ctx 8192 --runs 2 --out results.json
//
// Run it on the machine that hosts Ollama (the server), because speed depends on that hardware.
import { writeFile } from 'node:fs/promises';

const args = Object.fromEntries(
	process.argv
		.slice(2)
		.map((value, index, all) => (value.startsWith('--') ? [value.slice(2), all[index + 1]] : null))
		.filter(Boolean),
);
const host = (args.host ?? 'http://localhost:11434').replace(/\/$/, '');
const models = (args.models ?? 'qwen3.5:4b,qwen3.5:9b').split(',');
const ctx = Number(args.ctx ?? 8192);
const runs = Number(args.runs ?? 2);

const unityTools = [
	{
		type: 'function',
		function: {
			name: 'create_object',
			description: 'Create a primitive object in the open Unity scene',
			parameters: {
				type: 'object',
				properties: {
					name: { type: 'string' },
					shape: { type: 'string', enum: ['cube', 'sphere', 'capsule', 'plane'] },
					position: { type: 'array', items: { type: 'number' }, description: 'x, y, z' },
					color: { type: 'string', description: 'color name, for example red' },
				},
				required: ['name', 'shape', 'position'],
			},
		},
	},
	{
		type: 'function',
		function: {
			name: 'move_object',
			description: 'Move an existing object to a new position',
			parameters: {
				type: 'object',
				properties: { name: { type: 'string' }, position: { type: 'array', items: { type: 'number' } } },
				required: ['name', 'position'],
			},
		},
	},
	{
		type: 'function',
		function: {
			name: 'delete_object',
			description: 'Delete an object from the scene',
			parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
		},
	},
];

// A scene list of 120 objects with exactly 7 cubes: the model has to read it and count.
const sceneObjects = Array.from({ length: 120 }, (_, i) => (i % 17 === 3 ? `Cube_${i}` : `${['Tree', 'Rock', 'Lamp', 'Wall', 'Chair'][i % 5]}_${i}`));
const cubeCount = sceneObjects.filter((name) => name.startsWith('Cube')).length;

const cyrillicShare = (text) => {
	const letters = [...text].filter((char) => /\p{L}/u.test(char));

	return letters.length ? letters.filter((char) => /[Ѐ-ӿ]/.test(char)).length / letters.length : 0;
};
const toolCalls = (message) => message.tool_calls ?? [];
const close = (a, b) => Array.isArray(a) && a.length === 3 && a.every((value, index) => Math.abs(Number(value) - b[index]) < 0.01);

const tests = [
	{
		id: 'chat-ukrainian',
		messages: [{ role: 'user', content: 'Поясни простими словами, що таке префаб у Unity. Відповідь українською, рівно 3 речення.' }],
		check: (message) => cyrillicShare(message.content) > 0.8 && /префаб/i.test(message.content),
	},
	{
		id: 'code-csharp',
		messages: [
			{ role: 'user', content: 'Write a Unity C# MonoBehaviour named Spinner that rotates its object around the Y axis at 90 degrees per second. Reply with the code only.' },
		],
		check: (message) => /class\s+Spinner/.test(message.content) && /MonoBehaviour/.test(message.content) && /Time\.deltaTime/.test(message.content) && /Rotate/.test(message.content),
	},
	{
		id: 'tool-single',
		tools: unityTools,
		messages: [{ role: 'user', content: 'Створи червону сферу на позиції 0, 1, 0 і назви її Ball.' }],
		check: (message) => {
			const call = toolCalls(message)[0]?.function;

			return call?.name === 'create_object' && call.arguments?.shape === 'sphere' && close(call.arguments?.position, [0, 1, 0]) && call.arguments?.name === 'Ball';
		},
	},
	{
		id: 'tool-two-calls',
		tools: unityTools,
		messages: [{ role: 'user', content: 'Посунь об\'єкт Cube на позицію 2, 0, 3, а об\'єкт Sphere видали зі сцени.' }],
		check: (message) => {
			const calls = toolCalls(message).map((call) => call.function);
			const move = calls.find((call) => call.name === 'move_object');
			const remove = calls.find((call) => call.name === 'delete_object');

			return Boolean(move && remove) && move.arguments?.name === 'Cube' && close(move.arguments?.position, [2, 0, 3]) && remove.arguments?.name === 'Sphere';
		},
	},
	{
		id: 'tool-two-calls-thinking',
		think: true,
		tools: unityTools,
		messages: [{ role: 'user', content: 'Посунь об\'єкт Cube на позицію 2, 0, 3, а об\'єкт Sphere видали зі сцени.' }],
		check: (message) => {
			const calls = toolCalls(message).map((call) => call.function);
			const move = calls.find((call) => call.name === 'move_object');
			const remove = calls.find((call) => call.name === 'delete_object');

			return Boolean(move && remove) && move.arguments?.name === 'Cube' && close(move.arguments?.position, [2, 0, 3]) && remove.arguments?.name === 'Sphere';
		},
	},
	{
		id: 'json-only',
		format: 'json',
		messages: [
			{
				role: 'user',
				content: 'Return only JSON of the form {"objects":[{"name":"...","type":"..."}]} with exactly three typical objects of a Unity scene.',
			},
		],
		check: (message) => {
			try {
				const data = JSON.parse(message.content);

				return Array.isArray(data.objects) && data.objects.length === 3 && data.objects.every((item) => item.name && item.type);
			} catch {
				return false;
			}
		},
	},
	{
		id: 'read-scene-list',
		messages: [
			{
				role: 'user',
				content: `Ось ієрархія сцени Unity:\n${sceneObjects.join('\n')}\n\nСкільки об'єктів у ній мають ім'я, що починається з "Cube"? Відповідай лише числом.`,
			},
		],
		check: (message) => new RegExp(`(^|\\D)${cubeCount}(\\D|$)`).test(message.content.replace(/<think>[\s\S]*?<\/think>/g, '')),
	},
];

async function post(path, body) {
	const response = await fetch(`${host}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

	if (!response.ok) {
		throw new Error(`${path}: HTTP ${response.status} ${await response.text()}`);
	}

	return response.json();
}

const seconds = (nanoseconds) => (nanoseconds ?? 0) / 1e9;
const rate = (count, nanoseconds) => (nanoseconds ? count / seconds(nanoseconds) : 0);
const average = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);

async function benchmark(model) {
	console.log(`\n=== ${model} (ctx ${ctx}, runs ${runs}) ===`);

	const warm = await post('/api/chat', { model, messages: [{ role: 'user', content: 'Hi' }], stream: false, think: false, options: { num_ctx: ctx, num_predict: 4 } });
	const ps = await (await fetch(`${host}/api/ps`)).json();
	const loaded = ps.models?.find((item) => item.name === model || item.model === model) ?? ps.models?.[0];
	const gpuPercent = loaded?.size ? Math.round((loaded.size_vram / loaded.size) * 100) : null;

	console.log(`load ${seconds(warm.load_duration).toFixed(1)} s | size ${((loaded?.size ?? 0) / 1e9).toFixed(1)} GB | on GPU ${gpuPercent ?? '?'}%`);

	const results = [];

	for (const test of tests) {
		const attempts = [];

		for (let run = 0; run < runs; run++) {
			const started = Date.now();
			const reply = await post('/api/chat', {
				model,
				messages: test.messages,
				tools: test.tools,
				format: test.format,
				stream: false,
				think: test.think ?? false,
				options: { num_ctx: ctx, temperature: 0, seed: 7 + run, num_predict: test.think ? 1500 : 700 },
			});
			const passed = Boolean(test.check(reply.message));

			attempts.push({
				passed,
				seconds: (Date.now() - started) / 1000,
				decodeRate: rate(reply.eval_count, reply.eval_duration),
				prefillRate: rate(reply.prompt_eval_count, reply.prompt_eval_duration),
				promptTokens: reply.prompt_eval_count,
				outputTokens: reply.eval_count,
				excerpt: (reply.message.content || JSON.stringify(reply.message.tool_calls ?? [])).replace(/\s+/g, ' ').slice(0, 160),
			});
		}

		const passes = attempts.filter((attempt) => attempt.passed).length;

		results.push({ id: test.id, passes, runs, attempts });
		console.log(
			`${test.id.padEnd(26)} ${passes}/${runs} ok | ${average(attempts.map((a) => a.decodeRate)).toFixed(1)} tok/s | prefill ${average(attempts.map((a) => a.prefillRate)).toFixed(0)} tok/s | ${average(attempts.map((a) => a.seconds)).toFixed(1)} s`,
		);
	}

	await post('/api/generate', { model, keep_alive: 0 });

	const all = results.flatMap((result) => result.attempts);
	const plain = results.filter((result) => !result.id.includes('thinking')).flatMap((result) => result.attempts);

	return {
		model,
		loadSeconds: seconds(warm.load_duration),
		gpuPercent,
		sizeGB: (loaded?.size ?? 0) / 1e9,
		passes: results.reduce((sum, result) => sum + result.passes, 0),
		total: results.length * runs,
		decodeRate: average(plain.map((attempt) => attempt.decodeRate)),
		prefillRate: average(all.filter((attempt) => attempt.promptTokens > 500).map((attempt) => attempt.prefillRate)),
		results,
	};
}

const summary = [];

for (const model of models) {
	summary.push(await benchmark(model));
}

console.log('\n=== Summary ===');
console.table(
	summary.map((item) => ({
		model: item.model,
		'load, s': item.loadSeconds.toFixed(1),
		'size, GB': item.sizeGB.toFixed(1),
		'on GPU, %': item.gpuPercent ?? '?',
		'answers tok/s': item.decodeRate.toFixed(1),
		'prefill tok/s (long prompt)': item.prefillRate.toFixed(0),
		'tests passed': `${item.passes}/${item.total}`,
	})),
);

if (args.out) {
	await writeFile(args.out, JSON.stringify(summary, null, 2));
	console.log(`Saved to ${args.out}`);
}
