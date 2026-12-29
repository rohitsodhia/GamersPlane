// JSON.parse only reports where it failed inside its message, in the engine's
// own format: V8 gives "at position N", Firefox "at line L column C", and
// Safari neither (null here).
export function jsonErrorLocation(message: string, text: string) {
	const byPosition = message.match(/at position (\d+)/);
	if (byPosition) {
		const offset = Math.min(Number(byPosition[1]), text.length);
		const before = text.slice(0, offset);
		return {
			offset,
			line: before.split("\n").length,
			column: offset - before.lastIndexOf("\n"),
		};
	}
	const byLine = message.match(/at line (\d+) column (\d+)/);
	if (byLine) {
		const line = Number(byLine[1]);
		const column = Number(byLine[2]);
		const lineStart = text
			.split("\n")
			.slice(0, line - 1)
			.reduce((sum, l) => sum + l.length + 1, 0);
		return { offset: Math.min(lineStart + column - 1, text.length), line, column };
	}
	return null;
}
