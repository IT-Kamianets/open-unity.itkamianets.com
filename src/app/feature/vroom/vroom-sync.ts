/**
 * One project, one name: an OpenUnity project and a VRoom project (apartment) are the same project. VRoom keeps the
 * list of a player's projects in Firestore, in `users/{uid}/progress/projects` (`value.items`: id, name, createdAt).
 * OpenUnity reads and writes the same list, so a project made on either side appears on the other with the same name,
 * and a rename on either side reaches the other. Both sides are of the same user (the same uid): the Firestore rules
 * let only that user read or write the list.
 *
 * Deleting in VRoom is mirrored: an OpenUnity project whose VRoom project was in the list before and is not any more is deleted,
 * but only when the list really came from the server (a failed or cached load never deletes anything).
 *
 * This file has no framework imports so that it can be tested with plain Node.
 */

/** VRoom cuts a project name to this length, so it is the one name both sides can keep. */
export const VROOM_NAME_MAX = 40;

export interface VRoomItem {
	id: string;
	name: string;
	createdAt: string;
}

/** The part of an OpenUnity project the sync needs. */
export interface SyncProject {
	id: string;
	name: string;
	/** The id of the VRoom project it is linked to. */
	vroomId?: string;
}

export interface SyncPlan {
	/** OpenUnity projects that are the same project as a VRoom project that already has their name. */
	link: { projectId: string; vroomId: string }[];
	/** VRoom projects that OpenUnity does not have yet. */
	createOpen: VRoomItem[];
	/** OpenUnity projects that VRoom does not have yet (they are linked to the new item). */
	createVRoom: { projectId: string; item: VRoomItem }[];
	renameOpen: { projectId: string; name: string }[];
	renameVRoom: { vroomId: string; name: string }[];
	/** OpenUnity projects whose VRoom project was deleted in VRoom: they go too. */
	deleteOpen: string[];
	/** The name both sides agree on for every linked VRoom project; kept to tell which side renamed. */
	seen: Record<string, string>;
}

/**
 * The line put before every chat message so the agent knows which VRoom project the chat is about: the chat and the
 * apartment are the same project and have the same name, so it opens that apartment without asking.
 */
export const projectNote = (name: string, prompt: string): string => `[VRoom project: ${clampName(name)}]\n${prompt}`;

export const clampName =(name: string): string => name.trim().slice(0, VROOM_NAME_MAX).trim();
const key = (name: string): string => clampName(name).toLowerCase();

/** Decides what to change so that both lists hold the same projects with the same names. */
export function planSync(
	items: VRoomItem[],
	projects: SyncProject[],
	seen: Record<string, string>,
	newId: () => string,
	now: () => string,
): SyncPlan {
	const plan: SyncPlan = { link: [], createOpen: [], createVRoom: [], renameOpen: [], renameVRoom: [], deleteOpen: [], seen: {} };
	const byId = new Map(items.map((item) => [item.id, item]));
	const used = new Set<string>();

	// Projects that are linked already: the side that renamed since the last time wins.
	for (const project of projects) {
		const item = project.vroomId ? byId.get(project.vroomId) : undefined;

		if (!project.vroomId || !item) {
			continue;
		}

		used.add(item.id);

		const vroom = item.name;
		const own = clampName(project.name);
		const before = seen[item.id];

		if (before === undefined || vroom !== before) {
			// First time, or VRoom renamed it: VRoom's name is the name.
			if (own !== vroom) {
				plan.renameOpen.push({ projectId: project.id, name: vroom });
			}

			plan.seen[item.id] = vroom;
		} else if (own !== before) {
			plan.renameVRoom.push({ vroomId: item.id, name: own });
			plan.seen[item.id] = own;
		} else {
			plan.seen[item.id] = vroom;
		}
	}

	// Projects that are not linked yet: the VRoom project with the same name, or a new one.
	for (const project of projects) {
		if (project.vroomId && byId.has(project.vroomId)) {
			continue;
		}

		if (project.vroomId) {
			// Its VRoom project is gone. If VRoom's list had it before, it was deleted in VRoom: it goes here too.
			if (seen[project.vroomId] !== undefined) {
				plan.deleteOpen.push(project.id);
			}

			continue;
		}

		const match = items.find((item) => !used.has(item.id) && key(item.name) === key(project.name));

		if (match) {
			used.add(match.id);
			plan.link.push({ projectId: project.id, vroomId: match.id });
			plan.seen[match.id] = match.name;

			if (clampName(project.name) !== match.name) {
				plan.renameOpen.push({ projectId: project.id, name: match.name });
			}

			continue;
		}

		const item: VRoomItem = { id: newId(), name: clampName(project.name) || 'Project', createdAt: now() };

		used.add(item.id);
		plan.createVRoom.push({ projectId: project.id, item });
		plan.link.push({ projectId: project.id, vroomId: item.id });
		plan.seen[item.id] = item.name;
	}

	// VRoom projects nobody has linked: OpenUnity gets them too.
	for (const item of items) {
		if (!used.has(item.id)) {
			plan.createOpen.push(item);
			plan.seen[item.id] = item.name;
		}
	}

	return plan;
}

/** The list as VRoom stores it, with the plan's new and renamed items applied. */
export function applyToVRoomList(current: VRoomItem[], plan: SyncPlan): VRoomItem[] {
	const renames = new Map(plan.renameVRoom.map((rename) => [rename.vroomId, rename.name]));
	const list = current.map((item) => (renames.has(item.id) ? { ...item, name: renames.get(item.id)! } : item));

	for (const { item } of plan.createVRoom) {
		if (!list.some((existing) => existing.id === item.id)) {
			list.push(item);
		}
	}

	return list;
}
