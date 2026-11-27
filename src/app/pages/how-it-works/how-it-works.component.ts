import { Component } from '@angular/core';
import { TPipe } from '../../feature/i18n/t.pipe';
import { CtaBandComponent } from '../../shared/cta-band.component';

interface Step {
	title: string;
	text: string;
}

interface Question {
	q: string;
	a: string;
}

@Component({
	imports: [TPipe, CtaBandComponent],
	templateUrl: './how-it-works.component.html',
})
export class HowItWorksComponent {
	protected readonly steps: Step[] = [
		{
			title: 'Create an account',
			text: 'Sign up in seconds and get a workspace with a sample project to try.',
		},
		{
			title: 'Add your project',
			text: 'Name it, link its repository and open it. Each project has its own conversation.',
		},
		{
			title: 'Ask the agent',
			text: 'Describe the task. The agent explores the code, makes the change and tells you what it did.',
		},
		{
			title: 'Review and iterate',
			text: 'Check every step and diff, ask for changes and keep the whole conversation with the project.',
		},
	];

	protected readonly questions: Question[] = [
		{
			q: 'Do I need to install anything?',
			a: 'No. OpenUnity runs in your browser: sign up and start working.',
		},
		{
			q: 'Can the agent change my code without asking?',
			a: 'In plan mode the agent only reads and proposes a plan. In edit mode it applies changes, and every step and diff is shown so you can review it.',
		},
		{
			q: 'Where are my projects stored?',
			a: 'In this demo version, in your browser: accounts, projects and conversations are saved locally until the backend is connected.',
		},
		{
			q: 'Which languages are supported?',
			a: 'The interface and the agent work in Ukrainian and English. You can switch at any time.',
		},
	];
}
