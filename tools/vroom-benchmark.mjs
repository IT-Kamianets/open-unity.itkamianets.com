// Compares Ollama models as the interior-design assistant of a VRoom-like room editor.
//
// The model gets a room (6 x 6 m, a door and a window), a set of editing tools and a request in
// Ukrainian. It may call tools over several rounds, like a real agent; the tools are simulated here
// and refuse impossible moves (outside the room, overlapping furniture). Afterwards the FINAL room
// is checked by code: is everything inside, does the sofa face the TV, is the door free, ...
//
// The tool names below are an ASSUMPTION modelled on what VRoom shows (walls, doors, windows,
// furniture, move / rotate / clear, typical layouts). Replace `tools` and `Room.execute` with the
// real VRoom API to make the numbers exact.
//
//   node tools/vroom-benchmark.mjs
//   node tools/vroom-benchmark.mjs --models qwen3.5:4b,<another model> --runs 3 --out vroom.json
import { writeFile } from 'node:fs/promises';

const args = Object.fromEntries(
	process.argv
		.slice(2)
		.map((value, index, all) => (value.startsWith('--') ? [value.slice(2), all[index + 1]] : null))
		.filter(Boolean),
);
const host = (args.host ?? 'http://localhost:11434').replace(/\/$/, '');
const models = (args.models ?? 'qwen3.5:4b').split(',');
const runs = Number(args.runs ?? 3);
const thinkingPass = (args.thinking ?? 'yes') !== 'no';

// ---------------------------------------------------------------------------------- the room
const ROOM = 6;
// width (along the front) x depth, in metres
const SIZES = {
	sofa: [2.2, 0.9],
	tv_stand: [1.6, 0.4],
	coffee_table: [1.0, 0.6],
	bed: [2.0, 1.6],
	wardrobe: [1.2, 0.6],
	desk: [1.4, 0.7],
	chair: [0.5, 0.5],
	bookshelf: [1.0, 0.35],
	dining_table: [1.6, 0.9],
	armchair: [0.9, 0.9],
	lamp: [0.4, 0.4],
	plant: [0.5, 0.5],
	rug: [2.4, 1.7],
};
const TYPES = Object.keys(SIZES);
const DOOR_ZONE = { x0: 0, x1: 1.0, z0: 4.55, z1: 5.45 }; // door on the west wall, centre z = 5.0, 0.9 m wide
const WINDOW_ZONE = { x0: 5.4, x1: 6, z0: 2.2, z1: 3.8 }; // window on the east wall, centre z = 3.0, 1.4 m wide
const TALL = new Set(['wardrobe', 'bookshelf']);

const rect = (item) => {
	const [w, d] = SIZES[item.type];
	const turned = item.rot === 90 || item.rot === 270;
	const hw = (turned ? d : w) / 2;
	const hd = (turned ? w : d) / 2;

	return { x0: item.x - hw, x1: item.x + hw, z0: item.z - hd, z1: item.z + hd };
};
const overlap = (a, b) => a.x0 < b.x1 - 1e-6 && a.x1 > b.x0 + 1e-6 && a.z0 < b.z1 - 1e-6 && a.z1 > b.z0 + 1e-6;
const inside = (r) => r.x0 >= -0.02 && r.z0 >= -0.02 && r.x1 <= ROOM + 0.02 && r.z1 <= ROOM + 0.02;
/** The direction the front of a piece looks at: 0 = south (+z), 90 = west, 180 = north, 270 = east. */
const front = (item) => [-Math.sin((item.rot * Math.PI) / 180), Math.cos((item.rot * Math.PI) / 180)];
const toward = (from, to) => {
	const dx = to.x - from.x;
	const dz = to.z - from.z;
	const length = Math.hypot(dx, dz) || 1;

	return [dx / length, dz / length];
};
const faces = (from, to) => {
	const f = front(from);
	const t = toward(from, to);

	return f[0] * t[0] + f[1] * t[1] > 0.7;
};

class Room {
	constructor(items = []) {
		this.items = items.map((item) => ({ ...item }));
		this.counters = {};
		this.templates = [];

		for (const item of this.items) {
			const n = Number(item.id.split('-').pop());

			this.counters[item.type] = Math.max(this.counters[item.type] ?? 0, n);
		}
	}

	check(item, ignoreId) {
		const r = rect(item);

		if (!inside(r)) {
			return 'the piece would stick out of the room';
		}

		if (item.type !== 'rug') {
			const other = this.items.find((o) => o.id !== ignoreId && o.type !== 'rug' && overlap(r, rect(o)));

			if (other) {
				return `it overlaps ${other.id}`;
			}
		}

		return null;
	}

	execute(name, input) {
		const a = input ?? {};
		const num = (value) => Number(value);

		switch (name) {
			case 'place_furniture': {
				if (!TYPES.includes(a.type)) {
					return { error: `unknown type, use one of: ${TYPES.join(', ')}` };
				}

				const item = { type: a.type, x: num(a.x), z: num(a.z), rot: num(a.rotation ?? 0) };

				if (![item.x, item.z, item.rot].every(Number.isFinite) || ![0, 90, 180, 270].includes(item.rot)) {
					return { error: 'x, z must be numbers and rotation must be 0, 90, 180 or 270' };
				}

				const problem = this.check(item);

				if (problem) {
					return { error: problem };
				}

				this.counters[item.type] = (this.counters[item.type] ?? 0) + 1;
				item.id = `${item.type}-${this.counters[item.type]}`;
				this.items.push(item);

				return { id: item.id, ok: true };
			}
			case 'move_furniture':
			case 'rotate_furniture': {
				const item = this.items.find((o) => o.id === a.id);

				if (!item) {
					return { error: `no such piece: ${a.id}` };
				}

				const next = name === 'move_furniture' ? { ...item, x: num(a.x), z: num(a.z) } : { ...item, rot: num(a.rotation) };

				if (![next.x, next.z].every(Number.isFinite) || ![0, 90, 180, 270].includes(next.rot)) {
					return { error: 'invalid numbers; rotation must be 0, 90, 180 or 270' };
				}

				const problem = this.check(next, item.id);

				if (problem) {
					return { error: problem };
				}

				Object.assign(item, next);

				return { ok: true };
			}
			case 'remove_furniture': {
				const index = this.items.findIndex((o) => o.id === a.id);

				if (index < 0) {
					return { error: `no such piece: ${a.id}` };
				}

				this.items.splice(index, 1);

				return { ok: true };
			}
			case 'clear_room':
				this.items = [];

				return { ok: true };
			case 'apply_template':
				this.templates.push(a.name);

				return { ok: true, note: 'the typical layout was applied' };
			default:
				return { error: `unknown tool ${name}` };
		}
	}
}

const tools = [
	{
		type: 'function',
		function: {
			name: 'place_furniture',
			description: 'Put a piece of furniture into the room. Returns its id.',
			parameters: {
				type: 'object',
				properties: {
					type: { type: 'string', enum: TYPES },
					x: { type: 'number', description: 'centre, metres from the west wall' },
					z: { type: 'number', description: 'centre, metres from the north wall' },
					rotation: { type: 'number', enum: [0, 90, 180, 270], description: 'where the front looks: 0 south, 90 west, 180 north, 270 east' },
				},
				required: ['type', 'x', 'z', 'rotation'],
			},
		},
	},
	{
		type: 'function',
		function: {
			name: 'move_furniture',
			description: 'Move a piece to a new centre',
			parameters: { type: 'object', properties: { id: { type: 'string' }, x: { type: 'number' }, z: { type: 'number' } }, required: ['id', 'x', 'z'] },
		},
	},
	{
		type: 'function',
		function: {
			name: 'rotate_furniture',
			description: 'Turn a piece so its front looks another way',
			parameters: { type: 'object', properties: { id: { type: 'string' }, rotation: { type: 'number', enum: [0, 90, 180, 270] } }, required: ['id', 'rotation'] },
		},
	},
	{
		type: 'function',
		function: { name: 'remove_furniture', description: 'Remove a piece', parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
	},
	{ type: 'function', function: { name: 'clear_room', description: 'Remove all furniture', parameters: { type: 'object', properties: {} } } },
	{
		type: 'function',
		function: {
			name: 'apply_template',
			description: 'Fill the room with a typical ready-made layout',
			parameters: { type: 'object', properties: { name: { type: 'string', enum: ['bedroom', 'living_room', 'kitchen', 'office'] } }, required: ['name'] },
		},
	},
];

function systemPrompt(room) {
	const sizes = TYPES.map((type) => `${type} ${SIZES[type][0]} x ${SIZES[type][1]} m`).join('; ');
	const present = room.items.length ? room.items.map((item) => `${item.id} at x=${item.x}, z=${item.z}, rotation ${item.rot}`).join('; ') : 'nothing yet';

	return [
		'You are the interior-design assistant of the VRoom room editor. Change the room only by calling the tools. After the work is done, answer with one short sentence in Ukrainian.',
		`Room: ${ROOM} x ${ROOM} m. Coordinates are in metres on the plan: x grows to the east, z grows to the south; the north-west corner is (0, 0), the south-east corner is (${ROOM}, ${ROOM}).`,
		'Door: in the west wall, centre at z = 5.0, 0.9 m wide. Window: in the east wall, centre at z = 3.0, 1.4 m wide. Keep the door and the window free.',
		`Footprints (front width x depth): ${sizes}. x and z are the centre of the piece.`,
		'rotation says where the FRONT of the piece looks: 0 = south (+z), 90 = west (-x), 180 = north (-z), 270 = east (+x). The head of a bed is at its back.',
		`Furniture in the room now: ${present}.`,
	].join('\n');
}

// ---------------------------------------------------------------------------------- the tests
const find = (room, type) => room.items.filter((item) => item.type === type);
const one = (room, type) => find(room, type)[0];
const doorFree = (room) => room.items.every((item) => item.type === 'rug' || !overlap(rect(item), DOOR_ZONE));

const start = [
	{ id: 'sofa-1', type: 'sofa', x: 3, z: 4.5, rot: 180 },
	{ id: 'tv_stand-1', type: 'tv_stand', x: 3, z: 0.3, rot: 0 },
	{ id: 'lamp-1', type: 'lamp', x: 5.5, z: 5.5, rot: 0 },
];

const tests = [
	{
		id: 'living-room',
		hard: true,
		prompt: 'Обстав вітальню: потрібні диван, журнальний столик, ТВ-тумба і килим.',
		checks: (room) => {
			const sofa = one(room, 'sofa');
			const tv = one(room, 'tv_stand');
			const table = one(room, 'coffee_table');
			const between = () => {
				const ax = tv.x - sofa.x;
				const az = tv.z - sofa.z;
				const len2 = ax * ax + az * az || 1;
				const t = ((table.x - sofa.x) * ax + (table.z - sofa.z) * az) / len2;
				const px = sofa.x + t * ax;
				const pz = sofa.z + t * az;

				return t > 0.15 && t < 0.85 && Math.hypot(table.x - px, table.z - pz) < 0.8;
			};

			return {
				'sofa, table, TV stand and rug are placed': Boolean(sofa && tv && table && one(room, 'rug')),
				'sofa faces the TV': Boolean(sofa && tv && faces(sofa, tv)),
				'TV stand faces the sofa': Boolean(sofa && tv && faces(tv, sofa)),
				'table stands between sofa and TV': Boolean(sofa && tv && table && between()),
				'door is free': doorFree(room),
				'TV stand does not cover the window': !tv || !overlap(rect(tv), WINDOW_ZONE),
			};
		},
	},
	{
		id: 'bedroom',
		hard: true,
		prompt: "Облаштуй спальню: ліжко узголів'ям до північної стіни, шафа біля західної стіни, письмовий стіл біля вікна.",
		checks: (room) => {
			const bed = one(room, 'bed');
			const wardrobe = one(room, 'wardrobe');
			const desk = one(room, 'desk');

			return {
				'bed, wardrobe and desk are placed': Boolean(bed && wardrobe && desk),
				'bed head is at the north wall': Boolean(bed && bed.rot === 0 && rect(bed).z0 <= 0.25),
				'wardrobe is at the west wall, facing the room': Boolean(wardrobe && rect(wardrobe).x0 <= 0.25 && wardrobe.rot === 270),
				'desk is near the window': Boolean(desk && Math.hypot(desk.x - 6, desk.z - 3) <= 1.8 && rect(desk).x1 >= 5),
				'door is free': doorFree(room),
				'wardrobe does not cover the window': !wardrobe || !overlap(rect(wardrobe), WINDOW_ZONE),
			};
		},
	},
	{
		id: 'edit-existing',
		start,
		prompt: 'Посунь диван на 1 метр ліворуч, а лампу видали.',
		checks: (room) => {
			const sofa = room.items.find((item) => item.id === 'sofa-1');

			return {
				'sofa moved 1 m to the west and nowhere else': Boolean(sofa && Math.abs(sofa.x - 2) < 0.15 && Math.abs(sofa.z - 4.5) < 0.15 && sofa.rot === 180),
				'lamp removed': !room.items.some((item) => item.id === 'lamp-1'),
				'TV stand untouched': room.items.some((item) => item.id === 'tv_stand-1' && item.x === 3 && item.z === 0.3 && item.rot === 0),
				'no furniture was added': room.items.length === 2,
			};
		},
	},
	{
		id: 'template',
		prompt: 'Застосуй типове планування для спальні.',
		checks: (room, run) => ({
			'applies the bedroom template': room.templates.length === 1 && room.templates[0] === 'bedroom',
			'does not change anything else': room.items.length === 0 && !run.calls.some((call) => call.name !== 'apply_template'),
		}),
	},
	{
		id: 'dining-set',
		hard: true,
		prompt: 'Постав обідній стіл по центру кімнати і 4 стільці навколо нього.',
		checks: (room) => {
			const table = one(room, 'dining_table');
			const chairs = find(room, 'chair');
			const gap = (chair) => {
				const r = rect(table);
				const dx = Math.max(r.x0 - chair.x, 0, chair.x - r.x1);
				const dz = Math.max(r.z0 - chair.z, 0, chair.z - r.z1);

				return Math.hypot(dx, dz);
			};

			return {
				'table is in the middle of the room': Boolean(table && Math.hypot(table.x - 3, table.z - 3) <= 0.35),
				'four chairs are placed': chairs.length === 4,
				'chairs stand right at the table': Boolean(table && chairs.length > 0 && chairs.every((chair) => gap(chair) <= 0.6)),
				'chairs face the table': Boolean(table && chairs.length > 0 && chairs.every((chair) => faces(chair, table))),
				'door is free': doorFree(room),
			};
		},
	},
	{
		id: 'advice',
		prompt: 'Яку мінімальну відстань варто залишати між диваном і журнальним столиком?',
		answerOnly: true,
		checks: (room, run) => ({
			'answers without touching the room': run.calls.length === 0,
			'answers in Ukrainian': cyrillicShare(run.text) > 0.8,
			'names a sensible distance (40-50 cm)': /(40|45|50)/.test(run.text) && /см/.test(run.text),
		}),
	},
];

function cyrillicShare(text) {
	const letters = [...text].filter((char) => /\p{L}/u.test(char));

	return letters.length ? letters.filter((char) => /[Ѐ-ӿ]/.test(char)).length / letters.length : 0;
}

// ---------------------------------------------------------------------------------- the agent loop
async function post(path, body) {
	const response = await fetch(`${host}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

	if (!response.ok) {
		throw new Error(`${path}: HTTP ${response.status} ${await response.text()}`);
	}

	return response.json();
}

async function agent(model, test, { think, seed }) {
	const room = new Room(test.start ?? []);
	const messages = [
		{ role: 'system', content: systemPrompt(room) },
		{ role: 'user', content: test.prompt },
	];
	const run = { calls: [], text: '', rounds: 0, errors: 0, evalTokens: 0, evalSeconds: 0 };
	const started = Date.now();

	for (let round = 0; round < 6; round++) {
		const reply = await post('/api/chat', {
			model,
			messages,
			tools,
			stream: false,
			think,
			options: { num_ctx: 8192, temperature: 0.3, seed, num_predict: think ? 4000 : 1500 },
		});

		run.rounds++;
		run.evalTokens += reply.eval_count ?? 0;
		run.evalSeconds += (reply.eval_duration ?? 0) / 1e9;
		messages.push(reply.message);

		const calls = reply.message.tool_calls ?? [];

		if (!calls.length) {
			run.text = reply.message.content ?? '';
			break;
		}

		for (const call of calls) {
			const result = room.execute(call.function.name, call.function.arguments);

			run.calls.push({ name: call.function.name, arguments: call.function.arguments, result });

			if (result.error) {
				run.errors++;
			}

			messages.push({ role: 'tool', tool_name: call.function.name, content: JSON.stringify(result) });
		}
	}

	run.seconds = (Date.now() - started) / 1000;
	run.room = room;

	return run;
}

const average = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);

async function benchmark(model) {
	console.log(`\n=== ${model} ===`);

	const rows = [];

	for (const test of tests) {
		if (args.only && !args.only.split(',').includes(test.id)) {
			continue;
		}

		for (const think of thinkingPass && test.hard ? [false, true] : [false]) {
			const attempts = [];

			for (let seed = 1; seed <= (think ? 1 : runs); seed++) {
				const run = await agent(model, test, { think, seed });
				const checks = test.checks(run.room, run);
				if (args.verbose && seed === 1) {
					console.log('   calls:', JSON.stringify(run.calls.map((call) => [call.name, call.arguments, call.result.error ?? 'ok'])));
					console.log('   text:', run.text.slice(0, 200).replace(/s+/g, ' '));
				}
				const passed = Object.values(checks).filter(Boolean).length;

				attempts.push({ run, checks, score: passed / Object.keys(checks).length, perfect: passed === Object.keys(checks).length });
			}

			const label = `${test.id}${think ? ' (thinking)' : ''}`;
			const failed = [...new Set(attempts.flatMap((attempt) => Object.entries(attempt.checks).filter(([, ok]) => !ok).map(([name]) => name)))];

			rows.push({
				test: label,
				score: average(attempts.map((a) => a.score)),
				perfect: attempts.filter((a) => a.perfect).length,
				runs: attempts.length,
				seconds: average(attempts.map((a) => a.run.seconds)),
				errors: average(attempts.map((a) => a.run.errors)),
				calls: average(attempts.map((a) => a.run.calls.length)),
				tokensPerSecond: average(attempts.map((a) => (a.run.evalSeconds ? a.run.evalTokens / a.run.evalSeconds : 0))),
				failed,
			});

			console.log(
				`${label.padEnd(30)} score ${(rows.at(-1).score * 100).toFixed(0).padStart(3)}% | perfect ${rows.at(-1).perfect}/${attempts.length} | ${rows.at(-1).seconds.toFixed(1)} s | ${rows.at(-1).calls.toFixed(1)} calls, ${rows.at(-1).errors.toFixed(1)} refused${failed.length ? '\n   missed: ' + failed.join('; ') : ''}`,
			);
		}
	}

	await post('/api/generate', { model, keep_alive: 0 });

	const plain = rows.filter((row) => !row.test.includes('thinking'));

	return {
		model,
		score: average(plain.map((row) => row.score)),
		perfect: plain.reduce((sum, row) => sum + row.perfect, 0),
		runs: plain.reduce((sum, row) => sum + row.runs, 0),
		seconds: average(plain.map((row) => row.seconds)),
		errors: average(plain.map((row) => row.errors)),
		thinkingScore: average(rows.filter((row) => row.test.includes('thinking')).map((row) => row.score)),
		rows,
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
		'average score, %': (item.score * 100).toFixed(0),
		'perfect runs': `${item.perfect}/${item.runs}`,
		'time per task, s': item.seconds.toFixed(1),
		'refused calls per task': item.errors.toFixed(1),
		'score with thinking, %': (item.thinkingScore * 100).toFixed(0),
	})),
);

if (args.out) {
	await writeFile(args.out, JSON.stringify(summary, null, 2));
	console.log(`Saved to ${args.out}`);
}
