import { Service } from '@angular/core';
import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import { environment } from '../../../environments/environment';

/**
 * Gives the app its Firebase handles. Everything is imported on demand and only in the browser, so
 * the prerendered pages never load Firebase and the sign-in page stays light until it is needed.
 * OpenUnity is a web app inside the shared Firebase project vroom-8ef42 (with VRoom and Assetra):
 * the users are shared, but OpenUnity data lives only in collections that start with `openunity_`.
 */
@Service()
export class FirebaseService {
	private _app?: Promise<FirebaseApp>;
	private _auth?: Promise<Auth>;
	private _db?: Promise<Firestore>;

	app(): Promise<FirebaseApp> {
		this._app ??= import('firebase/app').then(({ getApps, getApp, initializeApp }) =>
			getApps().length ? getApp() : initializeApp(environment.firebase),
		);

		return this._app;
	}

	auth(): Promise<Auth> {
		this._auth ??= Promise.all([this.app(), import('firebase/auth')]).then(([app, { getAuth }]) => getAuth(app));

		return this._auth;
	}

	db(): Promise<Firestore> {
		this._db ??= Promise.all([this.app(), import('firebase/firestore')]).then(([app, { getFirestore }]) =>
			getFirestore(app),
		);

		return this._db;
	}
}
