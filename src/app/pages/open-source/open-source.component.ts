import { Component } from '@angular/core';
import { companyProfile } from '../../feature/company/company.data';
import { TPipe } from '../../feature/i18n/t.pipe';
import { CtaBandComponent } from '../../shared/cta-band.component';

interface Principle {
	icon: string;
	title: string;
	text: string;
}

@Component({
	imports: [TPipe, CtaBandComponent],
	templateUrl: './open-source.component.html',
})
export class OpenSourceComponent {
	protected readonly repoUrl = companyProfile.structuredData.sameAs[0] ?? '';

	protected readonly principles: Principle[] = [
		{
			icon: 'visibility',
			title: 'Open code',
			text: 'The whole project lives on GitHub. Read it, learn from it and check exactly what it does with your data.',
		},
		{
			icon: 'dns',
			title: 'Run it yourself',
			text: 'Host OpenUnity on your own infrastructure and keep your code, conversations and keys where you want them.',
		},
		{
			icon: 'forum',
			title: 'Shape the roadmap',
			text: 'Open an issue, suggest a feature or send a pull request. Real use decides what gets built next.',
		},
	];

	protected readonly steps: string[] = [
		'Explore the repository and run the project locally.',
		'Pick an open issue or describe an idea of your own.',
		'Send a pull request and we will review it together.',
	];
}
