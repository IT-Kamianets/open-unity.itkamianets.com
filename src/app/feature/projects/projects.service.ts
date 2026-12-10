import { computed, effect, inject, Service, signal, untracked } from '@angular/core';
import type { Firestore } from 'firebase/firestore';
import { AuthService } from '../auth/auth.service';
import { FirebaseService } from '../firebase/firebase.service';
import { createId } from '../storage/local-store';
import { clampName } from '../vroom/vroom-sync';

export interface Project {
	id: string;
	/** The user who created the project (their Firebase uid); only that user can read it. */
	ownerId: string;
	name: string;
	description: string;
	repo: string;
	pinned: boolean;
	createdAt: number;
	updatedAt: number;
	/** The VRoom project (apartment) that is the same project; both keep one name. Empty until linked. */
	vroomId: string;
}

export type ProjectDraft = Pick<Project, 'name' | 'description' | 'repo'>;

/** Firestore collection of OpenUnity projects; the chat lives in its `messages` sub-collection. */
export const PROJECTS_COLLECTION = 'openunity_projects';
export const MESSAGES_COLLECTION = 'messages';

type FirestoreModule = typeof import('firebase/firestore');

/**
 * The signed-in user's projects in Firestore. A live listener keeps the list up to date (also
 * between several open tabs or devices), and every change is shown at once and written in the
 * background. The query only asks for the user's own projects and the Firestore rules refuse
 * everything else, so nobody can read or change another user's project.
 */
@Service()
export class ProjectsService {
	private readonly _auth = inject(AuthService);
	private readonly _firebase = inject(FirebaseService);
	private readonly _all = signal<Project[]>([]);
	private _followed = '';
	private _stop?: () => void;

	/** True once the first answer from Firestore has arrived (before that the list is just empty). */
	readonly loaded = signal(false);

	/** Only the current user's projects: pinned first, then newest activity first. */
	readonly projects = computed(() => {
		const userId = this._auth.user()?.id;

		return this._all()
			.filter((project) => project.ownerId === userId)
			.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
	});

	constructor() {
		// Follows sign-in, sign-out and account switches: nothing of the previous user stays loaded.
		effect(() => {
			const userId = this._auth.user()?.id ?? '';

			untracked(() => void this._follow(userId));
		});
	}

	get(id: string): Project | undefined {
		return this.projects().find((project) => project.id === id);
	}

	/** `vroomId` is set when the project comes from VRoom; the sync links the others itself. */
	create(draft: ProjectDraft, vroomId = ''): Project {
		const now = Date.now();
		const project: Project = {
			id: createId('prj'),
			ownerId: this._auth.user()?.id ?? '',
			name: clampName(draft.name) || 'untitled-project',
			description: draft.description.trim(),
			repo: draft.repo.trim(),
			pinned: false,
			createdAt: now,
			updatedAt: now,
			vroomId,
		};

		this._all.update((list) => [...list, project]);
		this._write(async (db, { doc, setDoc }) => {
			await setDoc(doc(db, PROJECTS_COLLECTION, project.id), data(project));
		});

		return project;
	}

	update(id: string, patch: Partial<ProjectDraft>) {
		const current = this.get(id);

		if (!current) {
			return;
		}

		const next: Project = {
			...current,
			name: (patch.name ? clampName(patch.name) : '') || current.name,
			description: patch.description?.trim() ?? current.description,
			repo: patch.repo?.trim() ?? current.repo,
			updatedAt: Date.now(),
		};

		this._replace(next);
		this._write(async (db, { doc, updateDoc }) => {
			await updateDoc(doc(db, PROJECTS_COLLECTION, id), {
				name: next.name,
				description: next.description,
				repo: next.repo,
				updatedAt: next.updatedAt,
			});
		});
	}

	/** Remembers which VRoom project this one is. Not an activity of the user, so `updatedAt` stays. */
	link(id: string, vroomId: string) {
		const current = this.get(id);

		if (!current || current.vroomId === vroomId) {
			return;
		}

		this._replace({ ...current, vroomId });
		this._write(async (db, { doc, updateDoc }) => {
			await updateDoc(doc(db, PROJECTS_COLLECTION, id), { vroomId });
		});
	}

	/** Pinning keeps a project at the top of the list; it does not count as activity. */
	togglePin(id: string) {
		const current = this.get(id);

		if (!current) {
			return;
		}

		this._replace({ ...current, pinned: !current.pinned });
		this._write(async (db, { doc, updateDoc }) => {
			await updateDoc(doc(db, PROJECTS_COLLECTION, id), { pinned: !current.pinned });
		});
	}

	/** Marks a project as just used so it floats up in the list. */
	touch(id: string) {
		const current = this.get(id);

		if (!current) {
			return;
		}

		const updatedAt = Date.now();

		this._replace({ ...current, updatedAt });
		this._write(async (db, { doc, updateDoc }) => {
			await updateDoc(doc(db, PROJECTS_COLLECTION, id), { updatedAt });
		});
	}

	remove(id: string) {
		if (!this.get(id)) {
			return;
		}

		this._all.update((list) => list.filter((project) => project.id !== id));
		this._write(async (db, firestore) => {
			await this._deleteRemote(db, firestore, id);
		});
	}

	/** Deletes every project and chat of the current user (used when the account is deleted). */
	async removeAll(): Promise<void> {
		const [db, firestore] = await Promise.all([this._firebase.db(), import('firebase/firestore')]);

		await Promise.all(this.projects().map((project) => this._deleteRemote(db, firestore, project.id)));
		this._all.set([]);
	}

	private _replace(project: Project) {
		this._all.update((list) => list.map((item) => (item.id === project.id ? project : item)));
	}

	/** Runs a write in the background; if it fails, the live listener brings back the real state. */
	private _write(work: (db: Firestore, firestore: FirestoreModule) => Promise<void>) {
		void Promise.all([this._firebase.db(), import('firebase/firestore')])
			.then(([db, firestore]) => work(db, firestore))
			.catch(() => undefined);
	}

	/** The chat messages go first: the rules check the project's owner while the project exists. */
	private async _deleteRemote(db: Firestore, { collection, doc, getDocs, writeBatch }: FirestoreModule, id: string) {
		const messages = await getDocs(collection(db, PROJECTS_COLLECTION, id, MESSAGES_COLLECTION));
		const batch = writeBatch(db);

		messages.forEach((message) => batch.delete(message.ref));
		batch.delete(doc(db, PROJECTS_COLLECTION, id));
		await batch.commit();
	}

	private async _follow(userId: string) {
		if (userId === this._followed) {
			return;
		}

		this._stop?.();
		this._stop = undefined;
		this._followed = userId;
		this._all.set([]);
		this.loaded.set(false);

		if (!userId) {
			return;
		}

		try {
			const [db, { collection, onSnapshot, query, where }] = await Promise.all([
				this._firebase.db(),
				import('firebase/firestore'),
			]);

			if (this._followed !== userId) {
				return;
			}

			this._stop = onSnapshot(
				query(collection(db, PROJECTS_COLLECTION), where('ownerId', '==', userId)),
				(snapshot) => {
					this._all.set(
						snapshot.docs.map((item) => {
							const value = item.data();

							return {
								id: item.id,
								ownerId: String(value['ownerId'] ?? ''),
								name: String(value['name'] ?? ''),
								description: String(value['description'] ?? ''),
								repo: String(value['repo'] ?? ''),
								pinned: value['pinned'] === true,
								createdAt: Number(value['createdAt'] ?? 0),
								updatedAt: Number(value['updatedAt'] ?? 0),
								vroomId: String(value['vroomId'] ?? ''),
							};
						}),
					);
					this.loaded.set(true);
				},
				// Rules not published yet, or offline: show an empty list instead of waiting forever.
				() => this.loaded.set(true),
			);
		} catch {
			this.loaded.set(true);
		}
	}
}

function data(project: Project) {
	return {
		ownerId: project.ownerId,
		name: project.name,
		description: project.description,
		repo: project.repo,
		pinned: project.pinned,
		createdAt: project.createdAt,
		updatedAt: project.updatedAt,
		vroomId: project.vroomId,
	};
}
