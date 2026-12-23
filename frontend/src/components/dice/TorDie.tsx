import clsx from "clsx";
import styles from "./TorDie.module.css";
import { TOR_EYE, TOR_RUNE } from "./tor-roll";

const SYMBOLS: Record<number, { name: string; href: string }> = {
	[TOR_EYE]: { name: "Eye of Sauron", href: "/images/dice/tor/eye.svg#tor-eye" },
	[TOR_RUNE]: { name: "Gandalf rune", href: "/images/dice/tor/gandalf.svg#tor-rune" },
};

type DieType = "feat" | "success";

function dieLabel(dieType: DieType, value: number, ignored: boolean) {
	if (dieType === "feat") {
		const name = SYMBOLS[value]?.name ?? `Feat die ${value}`;
		return ignored ? `${name}, discarded` : name;
	}
	const name = `Success die ${value}`;
	if (ignored) return `${name}, counts as zero`;
	return value === 6 ? `${name}, one Success icon` : name;
}

function FeatBody() {
	return (
		<>
			<path
				className={styles["body"]}
				d="M30 2Q32 1 34 2L59 16Q61 17 61 20V44Q61 47 58 49L34 62Q32 63 30 62L6 49Q3 47 3 44V20Q3 17 6 16Z"
			/>
			<path fill="#fff" opacity=".19" d="M4 18L32 2L60 18L53 24L32 9L11 24Z" />
			<path
				fill="#180900"
				opacity=".19"
				d="M3 19L11 24L19 49H45L53 24L61 19V46L32 62L3 46Z"
			/>
			<path
				className={styles["edge"]}
				d="M32 9L53 24L45 49H19L11 24Z M3 46L19 49M61 46L45 49M32 9V2"
			/>
		</>
	);
}

function SuccessBody() {
	return (
		<>
			<rect className={styles["body"]} x="2" y="2" width="60" height="60" rx="10" />
			<rect className={styles["edge"]} x="6" y="6" width="52" height="52" rx="7" />
		</>
	);
}

function Face({ dieType, value }: { dieType: DieType; value: number }) {
	if (dieType === "feat") {
		const symbol = SYMBOLS[value];
		if (symbol) return <use href={symbol.href} x="16" y="15" width="32" height="32" />;
		return (
			<text x="32" y="40" fontSize={value === 10 ? 25 : 30}>
				{value}
			</text>
		);
	}
	if (value === 6) {
		return (
			<>
				<text x="29" y="44" fontSize="39">
					6
				</text>
				{/* Elvish numeral one, the Success icon. */}
				<path
					transform="translate(10.8 2.2) scale(.8)"
					d="M39 14Q41 11 45 12Q50 13 54 11Q53 15 47 15C41 17 42 24 47 23Q50 23 50 19Q55 18 53 22C50 29 36 27 40 18L42 15Z"
				/>
			</>
		);
	}
	return (
		<text x="32" y="42" fontSize="39" className={clsx(value <= 3 && styles["outline"])}>
			{value}
		</text>
	);
}

// `ignored` is a discarded Feat die, or a Success die that weariness zeroes.
function TorDie({
	dieType,
	value,
	ignored = false,
	adversary = false,
}: {
	dieType: DieType;
	value: number;
	ignored?: boolean;
	adversary?: boolean;
}) {
	const label = dieLabel(dieType, value, ignored);

	return (
		<svg
			className={clsx(styles["die"], styles[dieType], adversary && styles["adversary"])}
			viewBox="0 0 64 64"
			role="img"
		>
			<title>{label}</title>
			<g className={clsx(ignored && styles["faded"])}>
				{dieType === "feat" ? <FeatBody /> : <SuccessBody />}
				<Face dieType={dieType} value={value} />
			</g>
			{ignored && (
				<g className={styles["tag"]}>
					<rect x="34" y="50" width="30" height="14" rx="4" />
					<text x="49" y="61">
						{dieType === "feat" ? "drop" : "0"}
					</text>
				</g>
			)}
		</svg>
	);
}

export default TorDie;
