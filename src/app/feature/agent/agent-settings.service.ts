import { effect, Service, signal } from '@angular/core';
import { readStore, writeStore } from '../storage/local-store';
import { AgentSettings, defaultSettings } from './agent-settings';

// The suffix drops settings saved before the 9b model was removed, which pointed at a model that no longer exists.
const STORAGE_KEY = 'openunity.agent.v2';

export interface ModelCheck {
	model: string;
	installed: boolean;
}

/** How the agent is set up on this device. It is saved in the browser: the address is machine-specific. */
@Service()
export class AgentSettingsService {
	readonly settings = signal<AgentSettings>(this._load());

	constructor() {
		effect(() => writeStore(STORAGE_KEY, this.settings()));
	}

	update(patch: Partial<AgentSettings>) {
		this.settings.update((current) => ({ ...current, ...patch }));
	}

	/** Asks Ollama which models it has, so Settings can say what is missing. Throws if it is unreachable. */
	async check(): Promise<ModelCheck[]> {
		const { host, strongModel, fastModel } = this.settings();
		const response = await fetch(`${host.replace(/\/+$/, '')}/api/tags`);

		if (!response.ok) {
			throw new Error(`HTTP ${response.status}`);
		}

		const installed = ((await response.json()) as { models?: { name: string }[] }).models?.map((model) => model.name) ?? [];

		return [...new Set([strongModel, fastModel])].map((model) => ({
			model,
			installed: installed.some((name) => name === model || name === `${model}:latest`),
		}));
	}

	private _load(): AgentSettings {
		const hostname = typeof location === 'undefined' ? '' : location.hostname;

		return { ...defaultSettings(hostname), ...readStore<Partial<AgentSettings>>(STORAGE_KEY, {}) };
	}
}
