import { SyntaxHelp } from "#/components/SyntaxHelp";
import { DICE_SYNTAX } from "#/lib/dice-syntax";

export function DiceSyntaxHelp() {
	return (
		<SyntaxHelp label="Dice syntax help" title="Dice syntax" entries={DICE_SYNTAX} />
	);
}
