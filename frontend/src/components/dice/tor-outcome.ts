import { TOR_EYE, TOR_RUNE } from "#/components/dice/tor-roll";
import type { TorRollSummary } from "#/queries/dice";

function successLevel(sixes: number) {
	if (sixes === 0) return "Success";
	return sixes === 1 ? "Great success" : "Extraordinary success";
}

export function torOutcomeText({
	total,
	sixes,
	face,
	adversary,
	miserable,
	target_number,
}: TorRollSummary): {
	headline: string | null;
	details: string[];
} {
	const sixDetails = sixes > 0 ? [`${sixes} Success${sixes === 1 ? "" : "es"}`] : [];
	if (miserable && !adversary && face === TOR_EYE)
		return { headline: "Automatic failure", details: [] };
	if (face === (adversary ? TOR_EYE : TOR_RUNE)) {
		return {
			headline: sixes > 0 ? `${successLevel(sixes)} (automatic)` : "Automatic success",
			details: sixDetails,
		};
	}
	const totalText = `Total ${total}`;
	if (target_number !== null && total < target_number)
		return { headline: "Failure", details: [totalText] };
	return {
		headline: target_number === null ? null : successLevel(sixes),
		details: [totalText, ...sixDetails],
	};
}
