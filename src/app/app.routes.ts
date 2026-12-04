import { Routes } from '@angular/router';
import { buildRouteMeta } from '@wawjs/ngx-default';
import { authGuard } from './feature/auth/auth.guard';
import { companyProfile } from './feature/company/company.data';

const privateMeta = (title: string) => ({
	meta: { title, robots: 'noindex, nofollow' },
});

const notFoundRoute = {
	data: privateMeta('Page not found'),
	loadComponent: () =>
		import('./pages/not-found/not-found.component').then((m) => m.NotFoundComponent),
};

export const routes: Routes = [
	{
		// The door of the app: sends signed-in users to their projects and everyone else to sign up.
		path: '',
		pathMatch: 'full',
		data: privateMeta('OpenUnity'),
		loadComponent: () => import('./pages/entry/entry.component').then((m) => m.EntryComponent),
	},
	{
		// Public website: landing page and 404 share the topbar and footer.
		path: '',
		loadComponent: () =>
			import('./layouts/site/site-layout.component').then((m) => m.SiteLayoutComponent),
		children: [
			{
				path: 'welcome',
				data: {
					meta: {
						...buildRouteMeta(companyProfile, '/welcome'),
						// The home title is the full company title (it already names the brand), so it
						// gets no " | name" suffix.
						title: companyProfile.defaultSeo.title,
						titleSuffix: '',
					},
				},
				loadComponent: () =>
					import('./pages/landing/landing.component').then((m) => m.LandingComponent),
			},
			{
				path: 'features',
				data: { meta: buildRouteMeta(companyProfile, '/features') },
				loadComponent: () =>
					import('./pages/features/features.component').then((m) => m.FeaturesComponent),
			},
			{
				path: 'how-it-works',
				data: { meta: buildRouteMeta(companyProfile, '/how-it-works') },
				loadComponent: () =>
					import('./pages/how-it-works/how-it-works.component').then((m) => m.HowItWorksComponent),
			},
			{
				path: 'open-source',
				data: { meta: buildRouteMeta(companyProfile, '/open-source') },
				loadComponent: () =>
					import('./pages/open-source/open-source.component').then((m) => m.OpenSourceComponent),
			},
			// Prerendered to 404/index.html; the deploy workflow publishes it as 404.html for GitHub Pages.
			{ path: '404', ...notFoundRoute },
		],
	},
	{
		// Opened in the system browser by the desktop app to sign in with Google.
		path: 'desktop-auth',
		data: privateMeta('Sign in to the desktop app'),
		loadComponent: () =>
			import('./pages/desktop-auth/desktop-auth.component').then((m) => m.DesktopAuthComponent),
	},
	{
		path: 'auth',
		data: privateMeta('Sign in'),
		loadComponent: () => import('./pages/auth/auth.component').then((m) => m.AuthComponent),
	},
	{
		// Signed-in workspace: projects, the agent chat and settings.
		path: 'app',
		canActivate: [authGuard],
		loadComponent: () =>
			import('./layouts/workspace/workspace-layout.component').then(
				(m) => m.WorkspaceLayoutComponent,
			),
		children: [
			{ path: '', pathMatch: 'full', redirectTo: 'projects' },
			{
				path: 'projects',
				data: privateMeta('Projects'),
				loadComponent: () =>
					import('./pages/projects/projects.component').then((m) => m.ProjectsComponent),
			},
			{
				path: 'projects/:id',
				data: privateMeta('Chat'),
				loadComponent: () => import('./pages/chat/chat.component').then((m) => m.ChatComponent),
			},
			{
				path: 'settings',
				data: privateMeta('Settings'),
				loadComponent: () =>
					import('./pages/settings/settings.component').then((m) => m.SettingsComponent),
			},
			{
				path: 'features',
				data: privateMeta('Features'),
				loadComponent: () =>
					import('./pages/features/features.component').then((m) => m.FeaturesComponent),
			},
			{
				path: 'how-it-works',
				data: privateMeta('How it works'),
				loadComponent: () =>
					import('./pages/how-it-works/how-it-works.component').then((m) => m.HowItWorksComponent),
			},
			{
				path: 'open-source',
				data: privateMeta('Open source'),
				loadComponent: () =>
					import('./pages/open-source/open-source.component').then((m) => m.OpenSourceComponent),
			},
		],
	},
	// Unknown URLs reached inside the app (for example a broken link) show the same page.
	{
		path: '**',
		loadComponent: () =>
			import('./layouts/site/site-layout.component').then((m) => m.SiteLayoutComponent),
		children: [{ path: '', ...notFoundRoute }],
	},
];
