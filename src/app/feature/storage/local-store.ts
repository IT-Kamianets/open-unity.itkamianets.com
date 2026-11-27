/** Safe localStorage helpers: no-ops during prerender and when storage is blocked. */
export function readStore<T>(key: string, fallback: T): T {
	try {
		const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(key);

		return raw === null ? fallback : (JSON.parse(raw) as T);
	} catch {
		return fallback;
	}
}

export function writeStore(key: string, value: unknown) {
	try {
		if (typeof localStorage !== 'undefined') {
			localStorage.setItem(key, JSON.stringify(value));
		}
	} catch {
		// Storage can be full or blocked; the in-memory state still works for this session.
	}
}

export function removeStore(key: string) {
	try {
		if (typeof localStorage !== 'undefined') {
			localStorage.removeItem(key);
		}
	} catch {
		// Nothing to clean up when storage is unavailable.
	}
}

export function createId(prefix: string): string {
	return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
