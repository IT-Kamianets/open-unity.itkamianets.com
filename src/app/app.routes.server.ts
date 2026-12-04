import { RenderMode, ServerRoute } from '@angular/ssr';

export const serverRoutes: ServerRoute[] = [
	// The workspace is per-user and has dynamic ids, so it renders in the browser only.
	{ path: 'app/**', renderMode: RenderMode.Client },
	// Reads its query in the browser; only the desktop app links to it.
	{ path: 'desktop-auth', renderMode: RenderMode.Client },
	{ path: '**', renderMode: RenderMode.Prerender },
];
