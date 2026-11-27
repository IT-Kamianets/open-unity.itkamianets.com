import { computed, Service, signal } from '@angular/core';
import { createId, readStore, removeStore, writeStore } from '../storage/local-store';

export interface User {
	id: string;
	name: string;
	email: string;
	role: string;
	bio: string;
	createdAt: number;
}

export type UserPatch = Partial<Pick<User, 'name' | 'role' | 'bio'>>;

const SESSION_KEY = 'openunity.session';
const ACCOUNTS_KEY = 'openunity.accounts';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const CODE_LIFETIME_MS = 10 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;

/**
 * Demo authentication that lives in the browser only. There is no backend yet: accounts are kept as
 * profiles in localStorage and passwords are validated but never stored. Replace the bodies of
 * `signIn` / `signUp` with real API calls when a backend exists; the rest of the app only reads
 * `user()` and `signedIn()`.
 */
@Service()
export class AuthService {
	private readonly _user = signal<User | null>(readStore<User | null>(SESSION_KEY, null));

	private _deletion: { code: string; expires: number; attempts: number } | null = null;

	readonly user = this._user.asReadonly();
	readonly signedIn = computed(() => this._user() !== null);
	readonly initials = computed(() => initialsOf(this._user()?.name ?? ''));

	async signIn(email: string, password: string): Promise<void> {
		const normalized = this._validate(email, password);

		await _latency();

		const account = this._accounts()[normalized];

		if (!account) {
			throw new Error('No user with this email. Check the address or create an account.');
		}

		this._start(account);
	}

	async signUp(name: string, email: string, password: string): Promise<void> {
		const normalized = this._validate(email, password);

		if (!name.trim()) {
			throw new Error('Enter your name.');
		}

		await _latency();

		if (this._accounts()[normalized]) {
			throw new Error('An account with this email already exists. Sign in instead.');
		}

		this._start(this._createProfile(name.trim(), normalized));
	}

	/** True when someone has already registered in this browser. */
	hasAccounts(): boolean {
		return Object.keys(this._accounts()).length > 0;
	}

	signOut() {
		this._user.set(null);
		removeStore(SESSION_KEY);
	}

	updateProfile(patch: UserPatch) {
		const current = this._user();

		if (!current) {
			return;
		}

		const next: User = {
			...current,
			...patch,
			name: (patch.name ?? current.name).trim() || current.name,
		};

		this._user.set(next);
		this._save(next);
	}

	/**
	 * Starts the account deletion check: creates a 6-digit code valid for 10 minutes and returns it.
	 * There is no mail server in the demo, so the page shows the returned code instead of an email.
	 * With a backend, the server emails the code and this method returns nothing.
	 */
	async requestDeletionCode(): Promise<string> {
		await _latency();

		const random = new Uint32Array(1);

		crypto.getRandomValues(random);

		const code = String(100000 + (random[0]! % 900000));

		this._deletion = { code, expires: Date.now() + CODE_LIFETIME_MS, attempts: 0 };

		return code;
	}

	/** Throws when the code is missing, expired, used up or wrong; returns when it is correct. */
	verifyDeletionCode(code: string) {
		const pending = this._deletion;

		if (!pending) {
			throw new Error('Request a code first.');
		}

		if (Date.now() > pending.expires) {
			this._deletion = null;
			throw new Error('The code has expired. Send a new one.');
		}

		if (pending.attempts >= MAX_CODE_ATTEMPTS) {
			this._deletion = null;
			throw new Error('Too many wrong attempts. Send a new code.');
		}

		if (code.trim() !== pending.code) {
			pending.attempts++;
			throw new Error('Wrong code. Try again.');
		}

		this._deletion = null;
	}

	/** Forgets the account profile and the session; callers clean up their own data first. */
	deleteAccount() {
		const current = this._user();

		if (current) {
			const rest = { ...this._accounts() };

			delete rest[current.email];
			writeStore(ACCOUNTS_KEY, rest);
		}

		this.signOut();
	}

	private _validate(email: string, password: string): string {
		const normalized = email.trim().toLowerCase();

		if (!EMAIL_PATTERN.test(normalized)) {
			throw new Error('Enter a valid email address.');
		}

		if (password.length < 6) {
			throw new Error('Password must be at least 6 characters.');
		}

		return normalized;
	}

	private _accounts(): Record<string, User> {
		return readStore<Record<string, User>>(ACCOUNTS_KEY, {});
	}

	private _createProfile(name: string, email: string): User {
		return {
			id: createId('usr'),
			name: titleCase(name) || 'New user',
			email,
			role: '',
			bio: '',
			createdAt: Date.now(),
		};
	}

	private _start(user: User) {
		this._user.set(user);
		this._save(user);
	}

	private _save(user: User) {
		writeStore(SESSION_KEY, user);
		writeStore(ACCOUNTS_KEY, { ...this._accounts(), [user.email]: user });
	}
}

export function initialsOf(name: string): string {
	const parts = name.trim().split(/\s+/).filter(Boolean);

	return (
		(parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')
	).toUpperCase();
}

function titleCase(value: string): string {
	return value.replace(/\b\p{L}/gu, (letter) => letter.toUpperCase()).trim();
}

function _latency(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 450));
}
