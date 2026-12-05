/** How the site reaches the openUnity agent (`open-unity --serve`), which holds the Unity, Assetra and Firebase tools. */
export interface AgentSettings {
	/** Address of the agent API, for example `http://127.0.0.1:53013`. */
	agentUrl: string;
	/** The agent's token: the file `~/.open-unity/token` on the computer where the agent runs. */
	agentToken: string;
}

export function defaultSettings(): AgentSettings {
	return { agentUrl: 'http://127.0.0.1:53013', agentToken: '' };
}
