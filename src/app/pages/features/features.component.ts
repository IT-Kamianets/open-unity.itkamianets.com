import { Component } from '@angular/core';
import { TPipe } from '../../feature/i18n/t.pipe';
import { CtaBandComponent } from '../../shared/cta-band.component';

interface Feature {
	icon: string;
	title: string;
	text: string;
}

@Component({
	imports: [TPipe, CtaBandComponent],
	templateUrl: './features.component.html',
})
export class FeaturesComponent {
	protected readonly features: Feature[] = [
		{
			icon: 'terminal',
			title: 'A chat that works like Claude Code',
			text: 'Ask in plain language and watch the agent read files, run commands and edit code step by step. Every action is visible and every change is shown as a diff.',
		},
		{
			icon: 'folder_open',
			title: 'Projects in one place',
			text: 'Keep every project, its repository and its conversation together. Jump back to any project and the context is still there.',
		},
		{
			icon: 'rule',
			title: 'Plan first, edit when ready',
			text: 'Switch between plan mode, where nothing is changed, and edit mode, where the agent applies the work. You stay in control.',
		},
		{
			icon: 'groups',
			title: 'Built for teams',
			text: 'A shared workspace where people and the agent work on the same projects, so knowledge stays with the project.',
		},
		{
			icon: 'lock',
			title: 'Your data stays yours',
			text: 'Open source and self-hostable. You decide where your code, conversations and keys live.',
		},
		{
			icon: 'bolt',
			title: 'Fast and light',
			text: 'A static, prerendered site and a lean web app. No heavy installs, just open the browser and start.',
		},
		{
			icon: 'translate',
			title: 'Ukrainian and English',
			text: 'The interface and the answers of the agent follow your language, so the whole team works comfortably.',
		},
		{
			icon: 'contrast',
			title: 'Light and dark themes',
			text: 'Pick the look that suits your day and your editor, and it is remembered on every visit.',
		},
	];
}
