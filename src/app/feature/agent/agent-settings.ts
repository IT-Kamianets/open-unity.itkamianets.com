/** Where the chat finds the openUnity agent: on this computer, or on another device of the same user. */
export type AgentMode = 'local' | 'remote';

/** How the site reaches the openUnity agent (`open-unity --serve`), which holds the Unity, Assetra and Firebase tools. */
export interface AgentSettings {
	/** `local`: the agent API of this computer. `remote`: a host computer, through Firestore. */
	mode: AgentMode;
	/** Address of the agent API, for example `http://127.0.0.1:53013`. Used by `local` and by a host computer. */
	agentUrl: string;
	/** The agent's token: the file `~/.open-unity/token` on the computer where the agent runs. */
	agentToken: string;
	/** `remote`: the host computer (a document of `openunity_hosts`) the chat talks to. */
	hostId: string;
}

export function defaultSettings(): AgentSettings {
	return { mode: 'local', agentUrl: 'http://127.0.0.1:53013', agentToken: '', hostId: '' };
}
