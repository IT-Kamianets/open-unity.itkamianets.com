import { computed, effect, inject, Service, signal, untracked } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { createId, readStore, removeStore, writeStore } from '../storage/local-store';

export interface Project {
	id: string;
	/** The user who created the project; only that user ever sees it. */
	ownerId: string;
	name: string;
	description: string;
	repo: string;
	pinned: boolean;
	createdAt: number;
	updatedAt: number;
}

export type ProjectDraft = Pick<Project, 'name' | 'description' | 'repo'>;

const storageKey = (userId: string) => `openunity.projects.${userId}`;

/**
 * The signed-in user's projects, kept in localStorage until a backend exists. Every user has their
 * own storage key, and `projects()` additionally filters by `ownerId`, so one user can never see
 * or open another user's project, even on a shared browser.
 */
@Service()
export class ProjectsService {
	private readonly _auth = inject(AuthService);
	private readonly _all = signal<Project[]>([]);
	private _loadedFor = '';

	/** Only the current user's projects: pinned first, then newest activity first. */
	readonly projects = computed(() => {
		const userId = this._auth.user()?.id;

		return this._all()
			.filter((project) => project.ownerId === userId)
			.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
	});

	constructor() {
		// Nothing of the previous user stays in memory after signing out or switching accounts.
		effect(() => {
			const userId = this._auth.user()?.id ?? '';

			untracked(() => {
				if (userId !== this._loadedFor) {
					this._all.set([]);
					this._loadedFor = '';
				}
			});
		});
	}

	/** Loads the current user's projects (and a sample project for a brand-new account). */
	load() {
		const user = this._auth.user();

		if (!user || this._loadedFor === user.id) {
			return;
		}

		this._loadedFor = user.id;

		const stored = readStore<Partial<Project>[] | null>(storageKey(user.id), null);

		if (stored) {
			this._all.set(
				stored.map((project) => ({
					id: project.id ?? createId('prj'),
					ownerId: user.id,
					name: project.name ?? 'untitled-project',
					description: project.description ?? '',
					repo: project.repo ?? '',
					pinned: project.pinned ?? false,
					createdAt: project.createdAt ?? Date.now(),
					updatedAt: project.updatedAt ?? Date.now(),
				})),
			);
		} else {
			this._all.set([]);
			this.create({
				name: 'my-first-project',
				description: 'A sample project. Open it and ask the agent anything.',
				repo: '',
			});
		}
	}

	get(id: string): Project | undefined {
		return this.projects().find((project) => project.id === id);
	}

	create(draft: ProjectDraft): Project {
		const user = this._auth.user();
		const now = Date.now();
		const project: Project = {
			id: createId('prj'),
			ownerId: user?.id ?? '',
			name: draft.name.trim() || 'untitled-project',
			description: draft.description.trim(),
			repo: draft.repo.trim(),
			pinned: false,
			createdAt: now,
			updatedAt: now,
		};

		this._set([...this._all(), project]);

		return project;
	}

	update(id: string, patch: Partial<ProjectDraft>) {
		this._change(id, (project) => ({
			...project,
			name: patch.name?.trim() || project.name,
			description: patch.description?.trim() ?? project.description,
			repo: patch.repo?.trim() ?? project.repo,
			updatedAt: Date.now(),
		}));
	}

	/** Pinning keeps a project at the top of the list; it does not count as activity. */
	togglePin(id: string) {
		this._change(id, (project) => ({ ...project, pinned: !project.pinned }));
	}

	/** Marks a project as just used so it floats up in the list. */
	touch(id: string) {
		this._change(id, (project) => ({ ...project, updatedAt: Date.now() }));
	}

	remove(id: string) {
		if (!this.get(id)) {
			return;
		}

		this._set(this._all().filter((project) => project.id !== id));
		removeStore(`openunity.chat.${id}`);
	}

	/** Deletes every project and chat of the current user (used when the account is deleted). */
	removeAll() {
		for (const project of this.projects()) {
			removeStore(`openunity.chat.${project.id}`);
		}

		const user = this._auth.user();

		if (user) {
			removeStore(storageKey(user.id));
		}

		this._all.set([]);
		this._loadedFor = '';
	}

	/** Changes one of the current user's projects; other users' projects are never touched. */
	private _change(id: string, change: (project: Project) => Project) {
		const userId = this._auth.user()?.id;

		this._set(
			this._all().map((project) =>
				project.id === id && project.ownerId === userId ? change(project) : project,
			),
		);
	}

	private _set(projects: Project[]) {
		this._all.set(projects);

		const user = this._auth.user();

		if (user) {
			writeStore(
				storageKey(user.id),
				projects.filter((project) => project.ownerId === user.id),
			);
		}
	}
}
