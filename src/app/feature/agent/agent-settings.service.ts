import { effect, Service, signal } from '@angular/core';
import { readStore, writeStore } from '../storage/local-store';
import { AgentSettings, defaultSettings } from './agent-settings';

// A new key drops what older versions saved (demo and Ollama settings that no longer exist).
const STORAGE_KEY = 'openunity.agent.v3';

/** How the agent is reached from this device. It is saved in the browser: the address is machine-specific. */
@Service()
export class AgentSettingsService {
	readonly settings = signal<AgentSettings>({ ...defaultSettings(), ...readStore<Partial<AgentSettings>>(STORAGE_KEY, {}) });

	constructor() {
		effect(() => writeStore(STORAGE_KEY, this.settings()));
	}

	update(patch: Partial<AgentSettings>) {
		this.settings.update((current) => ({ ...current, ...patch }));
	}
}
