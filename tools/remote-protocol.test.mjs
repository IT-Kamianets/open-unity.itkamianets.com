// Run with: node --test tools/remote-protocol.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	fromEventDoc,
	isHostOnline,
	nextPending,
	OFFLINE_AFTER_MS,
	SCENE_MAX_CHARS,
	sceneText,
	sortEvents,
	toEventDoc,
} from '../src/app/feature/remote/remote-protocol.ts';

const events = [
	{ type: 'tool-start', id: 'c1', tool: 'unity.object.create', target: 'primitive: Cube' },
	{ type: 'tool-done', id: 'c1', lines: ['Created Cube'] },
	{ type: 'text', chunk: 'Done.' },
	{ type: 'approval', callId: 'c2', tool: 'unity.object.delete', summary: 'Delete Cube' },
	{ type: 'error', message: 'boom' },
	{ type: 'end' },
];

test('every event survives the trip through a Firestore document', () => {
	events.forEach((event, seq) => {
		const doc = toEventDoc('uid1', 'turn1', seq, event, 1000);
		assert.equal(doc.ownerId, 'uid1');
		assert.equal(doc.turnId, 'turn1');
		assert.equal(doc.seq, seq);
		assert.deepEqual(fromEventDoc(doc), event);
	});
});

test('long strings are clipped so the rules accept them', () => {
	const doc = toEventDoc('u', 't', 0, { type: 'text', chunk: 'x'.repeat(20000) }, 1);
	assert.ok(doc.text.length <= 8001);
	const lines = toEventDoc('u', 't', 0, { type: 'tool-done', id: 'c', lines: Array(50).fill('y'.repeat(900)) }, 1).lines;
	assert.equal(lines.length, 20);
	assert.ok(lines.every((line) => line.length <= 401));
});

test('invalid documents are ignored instead of breaking the chat', () => {
	assert.equal(fromEventDoc({}), null);
	assert.equal(fromEventDoc({ kind: 'tool-start' }), null);
	assert.equal(fromEventDoc({ kind: 'weird' }), null);
});

test('events come back in the order of seq, even when Firestore returns them shuffled', () => {
	const shuffled = [{ seq: 3 }, { seq: 1 }, { seq: 2 }, { seq: 1, tag: 'later' }];
	assert.deepEqual(sortEvents(shuffled).map((e) => e.seq), [1, 1, 2, 3]);
	assert.equal(sortEvents(shuffled)[1].tag, 'later');
});

test('a host is online until it misses three heartbeats', () => {
	const now = 1_000_000;
	assert.equal(isHostOnline(now - 1000, now), true);
	assert.equal(isHostOnline(now - OFFLINE_AFTER_MS, now), true);
	assert.equal(isHostOnline(now - OFFLINE_AFTER_MS - 1, now), false);
	assert.equal(isHostOnline(0, now), false, 'a host that went offline on purpose');
	assert.equal(isHostOnline(undefined, now), false);
});

test('the host runs the oldest pending turn first and skips the others', () => {
	const turns = [
		{ id: 'c', status: 'pending', createdAt: 30 },
		{ id: 'a', status: 'pending', createdAt: 10 },
		{ id: 'b', status: 'running', createdAt: 5 },
		{ id: 'd', status: 'done', createdAt: 1 },
	];
	assert.equal(nextPending(turns).id, 'a');
	assert.equal(nextPending([{ status: 'done' }]), undefined);
});

test('the scene text is cut to fit one document', () => {
	assert.ok(sceneText('a'.repeat(SCENE_MAX_CHARS * 2)).length <= SCENE_MAX_CHARS + 1);
	assert.equal(sceneText('short'), 'short');
});
