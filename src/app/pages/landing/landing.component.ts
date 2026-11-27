import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { companyProfile } from '../../feature/company/company.data';
import { TPipe } from '../../feature/i18n/t.pipe';
import { CtaBandComponent } from '../../shared/cta-band.component';

interface Teaser {
	icon: string;
	path: string;
	title: string;
	text: string;
	link: string;
}

/** The single home page: what OpenUnity is, plus a door to each of the other pages. */
@Component({
	imports: [RouterLink, TPipe, CtaBandComponent],
	templateUrl: './landing.component.html',
	styleUrl: './landing.component.scss',
})
export class LandingComponent {
	protected readonly company = companyProfile;

	protected readonly teasers: Teaser[] = [
		{
			icon: 'terminal',
			path: '/features',
			title: 'Everything in one place',
			text: 'A Claude Code-style chat, your projects, plan and edit modes. See what OpenUnity can do for you and your team.',
			link: 'Explore features',
		},
		{
			icon: 'route',
			path: '/how-it-works',
			title: 'Ready in minutes',
			text: 'Create an account, add a project and start talking to the agent. Nothing to install, nothing to configure.',
			link: 'See how it works',
		},
		{
			icon: 'code',
			path: '/open-source',
			title: 'Built in the open',
			text: 'Read the code, run it yourself and help decide where the product goes next.',
			link: 'Read about our approach',
		},
	];
}
