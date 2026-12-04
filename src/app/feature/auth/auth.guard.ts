import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/**
 * Keeps `/app/**` for signed-in users and remembers where they were going. It waits until Firebase
 * has restored the saved session, so a reload on a page of the app does not bounce to sign-in.
 */
export const authGuard: CanActivateFn = async (_route, state) => {
	const router = inject(Router);
	const auth = inject(AuthService);

	await auth.whenReady();

	return auth.signedIn() ? true : router.createUrlTree(['/auth'], { queryParams: { redirect: state.url } });
};
