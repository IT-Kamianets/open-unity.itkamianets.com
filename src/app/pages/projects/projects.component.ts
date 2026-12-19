import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslateService } from '@wawjs/ngx-translate';
import { TPipe } from '../../feature/i18n/t.pipe';
import { Project, ProjectsService } from '../../feature/projects/projects.service';
import { VRoomSyncService } from '../../feature/vroom/vroom-sync.service';

interface Section {
	/** Source text of the heading, or empty when there is only one list. */
	title: string;
	items: Project[];
}

@Component({
	imports: [RouterLink, TPipe],
	templateUrl: './projects.component.html',
})
export class ProjectsComponent {
	private readonly _router = inject(Router);
	private readonly _projects = inject(ProjectsService);
	private readonly _vroom = inject(VRoomSyncService);
	private readonly _translate = inject(TranslateService);

	protected readonly query = signal('');
	protected readonly creating = signal(false);
	protected readonly editingId = signal('');
	protected readonly draftName = signal('');
	protected readonly draftDescription = signal('');
	protected readonly draftRepo = signal('');
	protected readonly confirmDelete = signal('');
	protected readonly formOpen = computed(() => this.creating() || this.editingId() !== '');
	/** Before Firestore answers, an empty list must not claim that there are no projects. */
	protected readonly loaded = this._projects.loaded;
	protected readonly total = computed(() => this._projects.projects().length);
	protected readonly visible = computed(() => {
		const query = this.query().trim().toLowerCase();

		return this._projects
			.projects()
			.filter(
				(project) =>
					!query ||
					project.name.toLowerCase().includes(query) ||
					project.description.toLowerCase().includes(query),
			);
	});
	/** Pinned projects get their own list on top; without pins there is a single list. */
	protected readonly sections = computed<Section[]>(() => {
		const all = this.visible();
		const pinned = all.filter((project) => project.pinned);

		if (!pinned.length) {
			return all.length ? [{ title: '', items: all }] : [];
		}

		const rest = all.filter((project) => !project.pinned);

		return [
			{ title: 'Pinned', items: pinned },
			...(rest.length ? [{ title: 'All projects', items: rest }] : []),
		];
	});


	protected openCreate() {
		this.closeForm();
		this.creating.set(true);
	}

	protected openEdit(project: Project) {
		this.closeForm();
		this.editingId.set(project.id);
		this.draftName.set(project.name);
		this.draftDescription.set(project.description);
		this.draftRepo.set(project.repo);
	}

	protected closeForm() {
		this.creating.set(false);
		this.editingId.set('');
		this.draftName.set('');
		this.draftDescription.set('');
		this.draftRepo.set('');
	}

	protected async submit(event: Event) {
		event.preventDefault();

		if (!this.draftName().trim()) {
			return;
		}

		const draft = {
			name: this.draftName(),
			description: this.draftDescription(),
			repo: this.draftRepo(),
		};
		const editing = this.editingId();

		if (editing) {
			this._projects.update(editing, draft);
			this.closeForm();

			return;
		}

		const project = this._projects.create(draft);

		this.closeForm();
		await this._router.navigate(['/app/projects', project.id]);
	}

	protected togglePin(project: Project) {
		this._projects.togglePin(project.id);
	}

	protected remove(project: Project) {
		// VRoom's list first (the id is noted at once): otherwise the sync would bring the project back.
		void this._vroom.forget(project);
		this._projects.remove(project.id);
		this.confirmDelete.set('');
	}

	/** "Updated 5 min ago", in the active language. */
	protected ago(timestamp: number): string {
		const minutes = Math.round((Date.now() - timestamp) / 60000);
		const hours = Math.round(minutes / 60);
		const days = Math.round(hours / 24);
		const [key, count] =
			minutes < 1
				? ['Updated just now', 0]
				: minutes < 60
					? ['Updated {{count}} min ago', minutes]
					: hours < 24
						? ['Updated {{count}} h ago', hours]
						: days === 1
							? ['Updated yesterday', 1]
							: ['Updated {{count}} days ago', days];

		return this._translate.interpolate(this._translate.translate(String(key))(), { count });
	}
}
