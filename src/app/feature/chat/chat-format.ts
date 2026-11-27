/** A tiny markdown subset for agent replies: paragraphs, lists, fenced code, `code` and **bold**. */
export interface Inline {
	text: string;
	code?: boolean;
	bold?: boolean;
	italic?: boolean;
}

export type RichBlock =
	| { kind: 'p'; inline: Inline[] }
	| { kind: 'list'; ordered: boolean; items: Inline[][] }
	| { kind: 'code'; lang: string; code: string };

export function parseRich(source: string): RichBlock[] {
	const blocks: RichBlock[] = [];
	const parts = source.split(/```/);

	parts.forEach((part, index) => {
		if (index % 2 === 1) {
			const newline = part.indexOf('\n');
			const lang = newline === -1 ? '' : part.slice(0, newline).trim();
			const code = (newline === -1 ? part : part.slice(newline + 1)).replace(/\n$/, '');

			blocks.push({ kind: 'code', lang, code });

			return;
		}

		let list: Extract<RichBlock, { kind: 'list' }> | null = null;
		let paragraph: string[] = [];

		const flushParagraph = () => {
			if (paragraph.length) {
				blocks.push({ kind: 'p', inline: parseInline(paragraph.join(' ')) });
				paragraph = [];
			}
		};

		for (const raw of part.split('\n')) {
			const line = raw.trim();
			const item = /^(?:([-*])|(\d+)\.)\s+(.*)$/.exec(line);

			if (item) {
				flushParagraph();

				const ordered = item[2] !== undefined;

				if (!list || list.ordered !== ordered) {
					list = { kind: 'list', ordered, items: [] };
					blocks.push(list);
				}

				list.items.push(parseInline(item[3] ?? ''));
			} else if (line) {
				list = null;
				paragraph.push(line);
			} else {
				list = null;
				flushParagraph();
			}
		}

		flushParagraph();
	});

	return blocks;
}

function parseInline(source: string): Inline[] {
	const result: Inline[] = [];

	for (const token of source.split(/(`[^`]+`|\*\*[^*]+\*\*|_[^_]+_)/)) {
		if (!token) {
			continue;
		}

		if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
			result.push({ text: token.slice(1, -1), code: true });
		} else if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
			result.push({ text: token.slice(2, -2), bold: true });
		} else if (token.startsWith('_') && token.endsWith('_') && token.length > 2) {
			result.push({ text: token.slice(1, -1), italic: true });
		} else {
			result.push({ text: token });
		}
	}

	return result;
}
