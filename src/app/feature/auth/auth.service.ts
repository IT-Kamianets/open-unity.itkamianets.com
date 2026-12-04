import { isPlatformBrowser } from '@angular/common';
import { computed, inject, PLATFORM_ID, Service, signal } from '@angular/core';
import type { User as FirebaseUser } from 'firebase/auth';
import { FirebaseService } from '../firebase/firebase.service';

export interface User {
	/** The Firebase uid: the same person has the same id in every app of the Firebase project. */
	id: string;
	name: string;
	email: string;
	role: string;
	bio: string;
	createdAt: number;
}

export type UserPatch = Partial<Pick<User, 'name' | 'role' | 'bio'>>;

/** OpenUnity-only profile document (the id is the uid): name, role and bio. */
export const USERS_COLLECTION = 'openunity_users';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Real sign-in with Firebase Authentication (email and password). The session survives reloads, so
 * `whenReady()` resolves only after Firebase has said who is signed in; guards and the entry page
 * wait for it. Pages read `user()` and `signedIn()` as before.
 */
@Service()
export class AuthService {
	private readonly _firebase = inject(FirebaseService);
	private readonly _user = signal<User | null>(null);
	private readonly _ready = signal(false);
	private readonly _readyPromise: Promise<void>;

	readonly user = this._user.asReadonly();
	readonly signedIn = computed(() => this._user() !== null);
	/** False until Firebase has restored (or found no) session. */
	readonly ready = this._ready.asReadonly();
	readonly initials = computed(() => initialsOf(this._user()?.name ?? ''));

	constructor() {
		this._readyPromise = isPlatformBrowser(inject(PLATFORM_ID)) ? this._listen() : Promise.resolve();
	}

	whenReady(): Promise<void> {
		return this._readyPromise;
	}

	async signIn(email: string, password: string): Promise<void> {
		const normalized = this._validate(email, password);
		const [auth, { signInWithEmailAndPassword }] = await Promise.all([this._firebase.auth(), import('firebase/auth')]);

		try {
			const credential = await signInWithEmailAndPassword(auth, normalized, password);

			await this._apply(credential.user);
		} catch (error) {
			throw new Error(authMessage(error));
		}
	}

	async signUp(name: string, email: string, password: string): Promise<void> {
		const normalized = this._validate(email, password);

		if (!name.trim()) {
			throw new Error('Enter your name.');
		}

		const [auth, { createUserWithEmailAndPassword, updateProfile }, db, { doc, setDoc, serverTimestamp }] =
			await Promise.all([
				this._firebase.auth(),
				import('firebase/auth'),
				this._firebase.db(),
				import('firebase/firestore'),
			]);

		try {
			const credential = await createUserWithEmailAndPassword(auth, normalized, password);
			const displayName = name.trim();

			await updateProfile(credential.user, { displayName });
			await setDoc(
				doc(db, USERS_COLLECTION, credential.user.uid),
				{ name: displayName, role: '', bio: '', createdAt: serverTimestamp() },
				{ merge: true },
			).catch(() => undefined);
			await this._apply(credential.user);
		} catch (error) {
			throw new Error(authMessage(error));
		}
	}

	async signOut(): Promise<void> {
		const [auth, { signOut }] = await Promise.all([this._firebase.auth(), import('firebase/auth')]);

		await signOut(auth);
		this._user.set(null);
	}

	async updateProfile(patch: UserPatch): Promise<void> {
		const current = this._user();

		if (!current) {
			return;
		}

		const next: User = {
			...current,
			...patch,
			name: (patch.name ?? current.name).trim() || current.name,
		};
		const [auth, { updateProfile }, db, { doc, setDoc }] = await Promise.all([
			this._firebase.auth(),
			import('firebase/auth'),
			this._firebase.db(),
			import('firebase/firestore'),
		]);

		if (auth.currentUser && next.name !== current.name) {
			await updateProfile(auth.currentUser, { displayName: next.name });
		}

		await setDoc(
			doc(db, USERS_COLLECTION, current.id),
			{ name: next.name, role: next.role, bio: next.bio },
			{ merge: true },
		);
		this._user.set(next);
	}

	/**
	 * Asks the person to prove who they are again, which Firebase requires before deleting an
	 * account. Throws a readable error when the password is wrong.
	 */
	async confirmPassword(password: string): Promise<void> {
		const [auth, { EmailAuthProvider, reauthenticateWithCredential }] = await Promise.all([
			this._firebase.auth(),
			import('firebase/auth'),
		]);
		const current = auth.currentUser;

		if (!current?.email) {
			throw new Error('Please sign in again and repeat.');
		}

		try {
			await reauthenticateWithCredential(current, EmailAuthProvider.credential(current.email, password));
		} catch (error) {
			const code = (error as { code?: string }).code;

			throw new Error(
				code === 'auth/wrong-password' || code === 'auth/invalid-credential'
					? 'Wrong password. Try again.'
					: authMessage(error),
			);
		}
	}

	/**
	 * Deletes the OpenUnity profile and the Firebase account. Call `confirmPassword()` first and
	 * delete the person's other data before this, while they are still signed in.
	 */
	async deleteAccount(): Promise<void> {
		const [auth, { deleteUser }, db, { doc, deleteDoc }] = await Promise.all([
			this._firebase.auth(),
			import('firebase/auth'),
			this._firebase.db(),
			import('firebase/firestore'),
		]);
		const current = auth.currentUser;

		if (!current) {
			return;
		}

		await deleteDoc(doc(db, USERS_COLLECTION, current.uid)).catch(() => undefined);

		try {
			await deleteUser(current);
		} catch (error) {
			throw new Error(authMessage(error));
		}

		this._user.set(null);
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

	/** Follows Firebase's session: the first answer marks the service ready. */
	private async _listen(): Promise<void> {
		try {
			const [auth, { onAuthStateChanged }] = await Promise.all([this._firebase.auth(), import('firebase/auth')]);

			await new Promise<void>((resolve) => {
				onAuthStateChanged(auth, (firebaseUser) => {
					void this._apply(firebaseUser).finally(() => {
						this._ready.set(true);
						resolve();
					});
				});
			});
		} catch {
			// Offline or blocked: behave as signed out instead of hanging the whole app.
			this._ready.set(true);
		}
	}

	private async _apply(firebaseUser: FirebaseUser | null): Promise<void> {
		if (!firebaseUser) {
			this._user.set(null);

			return;
		}

		let profile: { name?: string; role?: string; bio?: string } = {};

		try {
			const [db, { doc, getDoc }] = await Promise.all([this._firebase.db(), import('firebase/firestore')]);
			const snapshot = await getDoc(doc(db, USERS_COLLECTION, firebaseUser.uid));

			profile = snapshot.data() ?? {};
		} catch {
			// The profile is optional (rules not published yet, or offline): the account still works.
		}

		const email = firebaseUser.email ?? '';

		this._user.set({
			id: firebaseUser.uid,
			name: firebaseUser.displayName || profile.name || titleCase(email.split('@')[0] ?? '') || 'User',
			email,
			role: profile.role ?? '',
			bio: profile.bio ?? '',
			createdAt: Date.parse(firebaseUser.metadata.creationTime ?? '') || Date.now(),
		});
	}
}

export function initialsOf(name: string): string {
	const parts = name.trim().split(/\s+/).filter(Boolean);

	return (
		(parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')
	).toUpperCase();
}

function titleCase(value: string): string {
	return value
		.replace(/[._-]+/g, ' ')
		.replace(/\b\p{L}/gu, (letter) => letter.toUpperCase())
		.trim();
}

/** Turns a Firebase error code into one of the texts that are translated in the interface. */
function authMessage(error: unknown): string {
	switch ((error as { code?: string }).code) {
		case 'auth/invalid-email':
			return 'Enter a valid email address.';
		case 'auth/user-not-found':
			return 'No user with this email. Check the address or create an account.';
		case 'auth/wrong-password':
		case 'auth/invalid-credential':
			return 'Wrong email or password. If you have no account yet, create one.';
		case 'auth/email-already-in-use':
			return 'An account with this email already exists. Sign in instead.';
		case 'auth/weak-password':
			return 'Password must be at least 6 characters.';
		case 'auth/too-many-requests':
			return 'Too many attempts. Try again later.';
		case 'auth/network-request-failed':
			return 'No connection. Check your internet and try again.';
		case 'auth/operation-not-allowed':
			return 'Email sign-in is not enabled in Firebase yet.';
		case 'auth/requires-recent-login':
			return 'Please sign in again and repeat.';
		default:
			return 'Something went wrong. Try again.';
	}
}
