// Run with: node --test tools/vroom-sync.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyToVRoomList, clampName, planSync } from '../src/app/feature/vroom/vroom-sync.ts';

const ids = () => {
	let n = 0;
	return () => `new${++n}`;
};
const now = () => '2026-12-10T00:00:00.000Z';
const item = (id, name) => ({ id, name, createdAt: now() });

test('a project made in OpenUnity appears in VRoom with the same name and is linked', () => {
	const plan = planSync([], [{ id: 'p1', name: 'Моя квартира' }], {}, ids(), now);

	assert.equal(plan.createVRoom.length, 1);
	assert.equal(plan.createVRoom[0].item.name, 'Моя квартира');
	assert.deepEqual(plan.link, [{ projectId: 'p1', vroomId: 'new1' }]);
	assert.equal(applyToVRoomList([], plan).length, 1);
});

test('a project made in VRoom appears in OpenUnity with the same name', () => {
	const plan = planSync([item('v1', 'Офіс')], [], {}, ids(), now);

	assert.deepEqual(plan.createOpen.map((i) => i.name), ['Офіс']);
});

test('the same name on both sides is linked, not copied', () => {
	const plan = planSync([item('v1', 'Квартира')], [{ id: 'p1', name: ' квартира ' }], {}, ids(), now);

	assert.deepEqual(plan.link, [{ projectId: 'p1', vroomId: 'v1' }]);
	assert.equal(plan.createOpen.length + plan.createVRoom.length, 0);
});

test('a rename in OpenUnity reaches VRoom, and a rename in VRoom reaches OpenUnity', () => {
	const linked = [{ id: 'p1', name: 'Нова назва', vroomId: 'v1' }];
	const a = planSync([item('v1', 'Стара')], linked, { v1: 'Стара' }, ids(), now);

	assert.deepEqual(a.renameVRoom, [{ vroomId: 'v1', name: 'Нова назва' }]);
	assert.equal(applyToVRoomList([item('v1', 'Стара')], a)[0].name, 'Нова назва');

	const b = planSync([item('v1', 'З вірума')], [{ id: 'p1', name: 'Стара', vroomId: 'v1' }], { v1: 'Стара' }, ids(), now);

	assert.deepEqual(b.renameOpen, [{ projectId: 'p1', name: 'З вірума' }]);
});

test('nothing changes when both sides agree (no loop)', () => {
	const plan = planSync([item('v1', 'A')], [{ id: 'p1', name: 'A', vroomId: 'v1' }], { v1: 'A' }, ids(), now);

	assert.equal(plan.renameOpen.length + plan.renameVRoom.length + plan.createOpen.length + plan.createVRoom.length + plan.link.length, 0);
});

test('a project that VRoom never had is left alone in OpenUnity', () => {
	const plan = planSync([], [{ id: 'p1', name: 'A', vroomId: 'gone' }], {}, ids(), now);

	assert.equal(plan.createVRoom.length + plan.createOpen.length + plan.deleteOpen.length, 0);
});

test('a project deleted in VRoom is deleted in OpenUnity too', () => {
	const plan = planSync([item('v2', 'B')], [{ id: 'p1', name: 'A', vroomId: 'v1' }, { id: 'p2', name: 'B', vroomId: 'v2' }], { v1: 'A', v2: 'B' }, ids(), now);

	assert.deepEqual(plan.deleteOpen, ['p1']);
	assert.equal(plan.createVRoom.length + plan.createOpen.length, 0);
});

test('names are cut to 40 characters, the length VRoom keeps', () => {
	assert.equal(clampName('x'.repeat(60)).length, 40);
});
