import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/** Keeps `/app/**` for signed-in users and remembers where they were going. */
export const authGuard: CanActivateFn = (_route, state) => {
	const router = inject(Router);

	return inject(AuthService).signedIn()
		? true
		: router.createUrlTree(['/auth'], { queryParams: { redirect: state.url } });
};
