/** What the browser's speech recognition gives back; the type is not in the TypeScript DOM library everywhere. */
interface RecognitionResult {
	readonly isFinal: boolean;
	readonly 0: { readonly transcript: string };
}

interface RecognitionEvent {
	readonly resultIndex: number;
	readonly results: ArrayLike<RecognitionResult>;
}

interface Recognition {
	lang: string;
	continuous: boolean;
	interimResults: boolean;
	onresult: ((event: RecognitionEvent) => void) | null;
	onerror: ((event: { error: string }) => void) | null;
	onend: (() => void) | null;
	start(): void;
	stop(): void;
}

type RecognitionConstructor = new () => Recognition;

/** Why listening stopped without a result the person can use. */
export type VoiceProblem = 'denied' | 'unsupported' | 'network' | 'failed';

/** The speech recognition of the browser (Chrome, Edge, Safari), or `null` where there is none. */
function recognitionClass(): RecognitionConstructor | null {
	const win = globalThis as unknown as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };

	return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

/** The language code the recognition needs for the language of the site. */
export function voiceLanguage(language: string): string {
	return language === 'uk' ? 'uk-UA' : 'en-US';
}

/**
 * Dictation into the message box: the words appear while the person speaks and listening ends by itself after a pause.
 * It uses the browser's own recognition, so nothing is installed and the audio goes to the browser's speech service.
 */
export class VoiceInput {
	private _recognition: Recognition | null = null;

	static get supported(): boolean {
		return recognitionClass() !== null;
	}

	get listening(): boolean {
		return this._recognition !== null;
	}

	/**
	 * Starts listening. `onText` gets everything said since the start (finished and still unsure parts) each time it changes;
	 * `onEnd` runs once when listening stops, with a problem when it stopped because something went wrong.
	 */
	start(language: string, onText: (spoken: string) => void, onEnd: (problem?: VoiceProblem) => void) {
		const Class = recognitionClass();

		if (!Class) {
			onEnd('unsupported');

			return;
		}

		this.stop();

		const recognition = new Class();
		let problem: VoiceProblem | undefined;

		recognition.lang = voiceLanguage(language);
		recognition.continuous = true;
		recognition.interimResults = true;
		recognition.onresult = (event) => {
			let spoken = '';

			for (let index = 0; index < event.results.length; index++) {
				spoken += event.results[index][0].transcript;
			}

			onText(spoken.trim());
		};
		recognition.onerror = (event) => {
			if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
				problem = 'denied';
			} else if (event.error === 'network') {
				problem = 'network';
			} else if (event.error !== 'no-speech' && event.error !== 'aborted') {
				problem = 'failed';
			}
		};
		recognition.onend = () => {
			if (this._recognition === recognition) {
				this._recognition = null;
			}

			onEnd(problem);
		};
		this._recognition = recognition;

		try {
			recognition.start();
		} catch {
			this._recognition = null;
			onEnd('failed');
		}
	}

	stop() {
		this._recognition?.stop();
	}
}
