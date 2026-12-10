import { effect, inject, Service, signal, untracked } from '@angular/core';
import type { Unsubscribe } from 'firebase/firestore';
import { AuthService } from '../auth/auth.service';
import { FirebaseService } from '../firebase/firebase.service';
import { ProjectsService } from '../projects/projects.service';
import { readStore, writeStore } from '../storage/local-store';
import { applyToVRoomList, planSync, VRoomItem } from './vroom-sync';

const SEEN_KEY = 'openunity.vroom.seen';

/**
 * Keeps the projects of OpenUnity and VRoom the same projects with the same names (see `vroom-sync.ts`): it follows
 * VRoom's list of the signed-in user in Firestore (`users/{uid}/progress/projects`, live with `onSnapshot`) and the
 * user's OpenUnity projects, and makes both lists agree. Runs for every signed-in user on their own account.
 */
@Service()
export class VRoomSyncService {
	private readonly _firebase = inject(FirebaseService);
	private readonly _auth = inject(AuthService);
	private readonly _projects = inject(ProjectsService);

	/** VRoom's list as last read; `null` until Firestore answered. */
	private readonly _items = signal<VRoomItem[] | null>(null);
	private _stop: Unsubscribe | null = null;
	private _followed = '';
	private _busy = false;

	constructor() {
		effect(() => {
			const userId = this._auth.user()?.id ?? '';

			untracked(() => void this._follow(userId));
		});

		effect(() => {
			const items = this._items();
			const projects = this._projects.projects();
			const loaded = this._projects.loaded();

			if (items && loaded) {
				untracked(() => void this._reconcile(items, projects));
			}
		});
	}

	private async _follow(userId: string) {
		if (userId === this._followed) {
			return;
		}

		this._stop?.();
		this._stop = null;
		this._followed = userId;
		this._items.set(null);

		if (!userId) {
			return;
		}

		try {
			const [db, fs] = await Promise.all([this._firebase.db(), import('firebase/firestore')]);

			if (this._followed !== userId) {
				return;
			}

			this._stop = fs.onSnapshot(
				fs.doc(db, 'users', userId, 'progress', 'projects'),
				(snapshot) => this._items.set(readItems(snapshot.data())),
				// Not allowed or offline: OpenUnity simply keeps its own projects.
				() => this._items.set(null),
			);
		} catch {
			this._items.set(null);
		}
	}

	private async _reconcile(items: VRoomItem[], all: ReturnType<ProjectsService['projects']>) {
		const userId = this._auth.user()?.id ?? '';

		if (!userId || this._busy) {
			return;
		}

		const projects = all.map((project) => ({ id: project.id, name: project.name, vroomId: project.vroomId || undefined }));
		const seenKey = `${SEEN_KEY}.${userId}`;
		const seen = readStore<Record<string, string>>(seenKey, {});
		const plan = planSync(items, projects, seen, () => crypto.randomUUID().replaceAll('-', ''), () => new Date().toISOString());
		const changes =
			plan.link.length + plan.createOpen.length + plan.createVRoom.length + plan.renameOpen.length + plan.renameVRoom.length;

		if (changes === 0) {
			if (JSON.stringify(plan.seen) !== JSON.stringify(pick(seen, Object.keys(plan.seen)))) {
				writeStore(seenKey, { ...seen, ...plan.seen });
			}

			return;
		}

		this._busy = true;

		try {
			// VRoom's list first: if the write fails nothing changes here and the next answer tries again.
			if (plan.createVRoom.length + plan.renameVRoom.length > 0) {
				const [db, fs] = await Promise.all([this._firebase.db(), import('firebase/firestore')]);
				const ref = fs.doc(db, 'users', userId, 'progress', 'projects');

				await fs.runTransaction(db, async (transaction) => {
					const current = readItems((await transaction.get(ref)).data());

					transaction.set(ref, { value: { items: applyToVRoomList(current, plan) }, updatedAt: new Date().toISOString() });
				});
			}

			for (const { projectId, vroomId } of plan.link) {
				this._projects.link(projectId, vroomId);
			}

			for (const { projectId, name } of plan.renameOpen) {
				this._projects.update(projectId, { name });
			}

			for (const item of plan.createOpen) {
				this._projects.create({ name: item.name, description: '', repo: '' }, item.id);
			}

			writeStore(seenKey, { ...seen, ...plan.seen });
		} catch {
			// Offline or not allowed: tried again with the next change.
		} finally {
			this._busy = false;
		}
	}
}

function readItems(data: Record<string, unknown> | undefined): VRoomItem[] {
	const value = data?.['value'] as { items?: unknown } | undefined;
	const items = Array.isArray(value?.items) ? value.items : [];

	return items
		.map((item) => item as Partial<VRoomItem>)
		.filter((item) => typeof item.id === 'string' && typeof item.name === 'string')
		.map((item) => ({ id: item.id!, name: item.name!, createdAt: String(item.createdAt ?? '') }));
}

function pick(record: Record<string, string>, keys: string[]): Record<string, string> {
	return Object.fromEntries(keys.filter((key) => key in record).map((key) => [key, record[key]]));
}
