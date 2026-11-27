import { RenderMode, ServerRoute } from '@angular/ssr';

export const serverRoutes: ServerRoute[] = [
	// The workspace is per-user and has dynamic ids, so it renders in the browser only.
	{ path: 'app/**', renderMode: RenderMode.Client },
	{ path: '**', renderMode: RenderMode.Prerender },
];
