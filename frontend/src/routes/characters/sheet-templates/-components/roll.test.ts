import { describe, expect, it } from "vitest";
import {
	applyAdvantage,
	buildRoll,
	diceError,
	isInteractiveTarget,
	normalizeDice,
	parseTemplate,
	rollTemplateError,
	TemplateError,
} from "./roll";
import type { RollSpec } from "./types";

const from = (values: Record<string, unknown>) => (ref: string) => values[ref];

function built(spec: RollSpec, values: Record<string, unknown> = {}, fallback = "") {
	const result = buildRoll(spec, from(values), fallback);
	if ("error" in result) throw new Error(`expected a roll, got: ${result.error}`);
	return result;
}

function errorOf(spec: RollSpec, values: Record<string, unknown> = {}) {
	const result = buildRoll(spec, from(values), "");
	if (!("error" in result)) throw new Error(`expected an error, got: ${result.dice}`);
	return result.error;
}

describe("parseTemplate", () => {
	it("splits literal text and refs", () => {
		expect(parseTemplate("1d20+${str_mod} x")).toEqual([
			{ text: "1d20+" },
			{ ref: "str_mod" },
			{ text: " x" },
		]);
	});

	it("keeps a dynamic $(…) ref, with its parens and dots, whole", () => {
		expect(parseTemplate("${stats.$(pick).mod}${$row.bonus}")).toEqual([
			{ ref: "stats.$(pick).mod" },
			{ ref: "$row.bonus" },
		]);
	});

	it("rejects an unterminated or empty placeholder", () => {
		expect(() => parseTemplate("1d${x")).toThrow(TemplateError);
		expect(() => parseTemplate("1d${stats.$(pick}")).toThrow(TemplateError);
		expect(() => parseTemplate("1d${ }")).toThrow(TemplateError);
	});
});

describe("buildRoll dice", () => {
	it("substitutes refs, truncating numbers and reading numeric text", () => {
		expect(
			built({ dice: "${n}d${die}+${mod}" }, { n: 2.9, die: "8", mod: -1 }).dice,
		).toBe("2d8-1");
	});

	it("substitutes a boolean as 1 or 0, and a missing or empty value as 0", () => {
		expect(built({ dice: "${a}d6+${b}+${c}d8" }, { a: true, c: 1 }).dice).toBe(
			"1d6+1d8",
		);
		expect(built({ dice: "1d20+${gone}+${blank}" }, { blank: "" }).dice).toBe("1d20");
	});

	it("errors on a non-numeric text value, naming the ref and value", () => {
		expect(errorOf({ dice: "1d20+${x}" }, { x: "abc" })).toBe(
			"${x} is 'abc', not a number",
		);
		expect(errorOf({ dice: "1d20+${x}" }, { x: { type: "doc" } })).toContain(
			"not a number",
		);
	});

	it("errors when the substituted string isn't valid dice", () => {
		expect(errorOf({ dice: "1d${die}" }, { die: 0 })).toContain("d0");
		expect(errorOf({ dice: "${n}d6" }, { n: 0 })).toContain("0 dice");
	});

	it("passes mode through, defaulting to new", () => {
		expect(built({ dice: "1d20" }).mode).toBe("new");
		expect(built({ dice: "1d20", mode: "add" }).mode).toBe("add");
	});
});

describe("normalizeDice (sign sugar)", () => {
	it.each([
		["1d20+-3", "1d20-3"],
		["1d20-+3", "1d20-3"],
		["1d20--3", "1d20+3"],
		["1d20++3", "1d20+3"],
		["1d20 + 5", "1d20+5"],
		["1d20+0", "1d20"],
		["1d20-0", "1d20"],
		["1d20+-0", "1d20"],
		["1d20+0,1d6-0", "1d20,1d6"],
		["+1d20", "1d20"],
		["1d6,+1d4", "1d6,1d4"],
		["1d20+0VS15", "1d20 vs 15"],
		["d20advs", "d20advs"],
	])("%s -> %s", (input, expected) => {
		expect(normalizeDice(input)).toBe(expected);
	});

	it("keeps zeros that aren't a bare modifier term", () => {
		expect(normalizeDice("1d20+0d6")).toBe("1d20+0d6");
		expect(normalizeDice("1d10+10")).toBe("1d10+10");
		expect(normalizeDice("1d20+05")).toBe("1d20+05");
	});

	it("applies to substituted values, so a negative modifier reads naturally", () => {
		expect(built({ dice: "1d20-${m}" }, { m: -2 }).dice).toBe("1d20+2");
		expect(built({ dice: "1d20+${m}" }, { m: 0 }).dice).toBe("1d20");
	});
});

describe("buildRoll reason", () => {
	it("falls back to the element's text when the spec has no reason", () => {
		expect(buildRoll({ dice: "1d20" }, from({}), "Athletics")).toMatchObject({
			reason: "Athletics",
		});
	});

	it("substitutes refs, reading text and numbers and treating missing as empty", () => {
		const spec: RollSpec = {
			dice: "1d20",
			reason: "Attack with ${weapon} #${n}${gone}",
		};
		expect(built(spec, { weapon: "Longsword", n: 2 }).reason).toBe(
			"Attack with Longsword #2",
		);
	});

	it("keeps an explicitly empty reason empty rather than using the fallback", () => {
		expect(built({ dice: "1d20", reason: "" }, {}, "Athletics").reason).toBe("");
	});

	it("trims and caps the reason at 100 characters", () => {
		const reason = built({ dice: "1d20", reason: `  ${"x".repeat(150)}` }).reason;
		expect(reason).toBe("x".repeat(100));
	});

	it("errors on a malformed reason template", () => {
		expect(errorOf({ dice: "1d20", reason: "oops ${x" })).toContain("unterminated");
	});
});

describe("diceError (mirror of the basic roller's grammar)", () => {
	it.each([
		"1d20",
		"d20",
		"2d6+3",
		"4d6kh3",
		"4d6kh4",
		"2D20KL1",
		"4d6dl1",
		"d20adv+5",
		"D20DIS",
		"3d6!",
		"3d6!!>=8",
		"2d6r1",
		"2d6ro<=2",
		"6d10>=8+1",
		"6d10!r1kh4>=8",
		"d%",
		"d%+2d%",
		"60d6,40d8",
		"1d8,1d6",
		"1d20 + 5",
		"100d1000",
		"5",
		"1d6+1d4+2",
		"1d6+0",
		"d20r1",
		"d20>=15",
		"4D6KH3+2D6RO1+D%",
		"d20+5 VS 15, d20vs12, 1d8",
		"6d10>=8SD+2",
		"4d6sdl1",
		"d20advvs15",
	])("accepts %s", (dice) => {
		expect(diceError(dice)).toBeNull();
	});

	it.each([
		["", "Nothing to roll"],
		["0", "Nothing to roll"],
		["+0", "Nothing to roll"],
		["5-5", "Nothing to roll"],
		["1d20+", "valid dice expression"],
		["1d-3", "valid dice expression"],
		["0d6", "rolls 0 dice"],
		["4d6dh4", "drops 4 of 4"],
		["d6ro>=1", "every face"],
		["d2r<=2", "every face"],
		["3d6r1r2", "more than one reroll"],
		["d20advdis", "more than one advantage"],
		["6d10>=8<3", "more than one success"],
		["99d6+d20adv", "101 dice in total"],
		["101d6", "rolls 101 dice"],
		["60d6,41d6", "101 dice in total"],
		["4d6kh0", "keeps 0 of 4"],
		["4d6kl5", "keeps 5 of 4"],
		["4d6h3", "valid dice expression"],
		["2d20adv", "single d20"],
		["d12adv", "single d20"],
		["d20advkh1", "can't be combined"],
		["3d6!!!", "more than one explode"],
		["4d6kh3dl1", "more than one keep/drop"],
		["d6r<7", "every face"],
		["1d1", "d1"],
		["1d1001", "d1001"],
		["1d20 vs", "missing the target number"],
		["1d20 vs -5", 'whole number after vs, not "-5"'],
		["1d20 vs 10+2", 'whole number after vs, not "10+2"'],
		["1d20 vs 10 vs 12", "more than one vs target"],
		["vs 10", "nothing to roll before the vs target"],
		["4d6ssd", "more than one sort"],
		["d20advs", "can't be sorted"],
		["d20sdis", "can't be sorted"],
	])("rejects %j", (dice, message) => {
		expect(diceError(dice)).toContain(message);
	});
});

// Keep in step with the dice cases in the API's `test_layout_validation.py`.
describe("rollTemplateError (mirror of the API's draft-save check)", () => {
	it.each([
		"1d20+${a}",
		"${n}d6",
		"${n}d6kh3",
		"1d${die}",
		"${a}d${b}kh${c}",
		"1d20adv+${m}",
		"${n}d10>=8",
		"1d6dl${n}",
		"d6r${x}",
		"${n}d20adv",
		"1d20+-${m}",
		"1d20 + ${m}",
		"1d20+${stats.$(pick).mod}",
		"1d8,1d6",
		"${mod}",
	])("accepts %j", (dice) => {
		expect(rollTemplateError(dice, false)).toBeNull();
	});

	it.each(["1D20", "d20+${m}", "${a}d6,1d20", "1d20 vs ${dc}"])(
		"accepts %j with advantage",
		(dice) => {
			expect(rollTemplateError(dice, true)).toBeNull();
		},
	);

	it.each([
		["1d${x", "unterminated"],
		["1d${}", "empty"],
		["1d20+${a}x", "may only contain digits"],
		["1d20+?", "may only contain digits"],
		["", "Nothing to roll"],
		// Quotes the template as written, not with stand-ins for its refs.
		["${n}d6!!!", '"${n}d6!!!" has more than one explode'],
		["1d20+${a}+", "valid dice expression"],
	])("rejects %j", (dice, message) => {
		expect(rollTemplateError(dice, false)).toContain(message);
	});

	it.each(["1d8", "${n}d20", "1d20adv"])("rejects %j with advantage", (dice) => {
		expect(rollTemplateError(dice, true)).toContain("single d20");
	});
});

describe("advantage", () => {
	it("rewrites only the first single d20 term for advantage / disadvantage", () => {
		expect(applyAdvantage("1d20+5", "advantage")).toBe("d20adv+5");
		expect(applyAdvantage("d20+5", "disadvantage")).toBe("d20dis+5");
		expect(applyAdvantage("1d20+1d20", "advantage")).toBe("d20adv+1d20");
		expect(applyAdvantage("1d6,1d20", "advantage")).toBe("1d6,d20adv");
	});

	it("rewrites a d20 followed by a vs target, spaced or not", () => {
		expect(applyAdvantage("1d20 vs 15", "advantage")).toBe("d20adv vs 15");
		expect(applyAdvantage("d20vs15", "disadvantage")).toBe("d20disvs15");
	});

	it("leaves the dice alone for a normal roll", () => {
		expect(applyAdvantage("1d20+5", "normal")).toBe("1d20+5");
	});

	it("does not mistake 11d20, 1d200 or an already-kept d20 for a single d20", () => {
		expect(applyAdvantage("11d20", "advantage")).toBe("11d20");
		expect(applyAdvantage("1d200", "advantage")).toBe("1d200");
		expect(applyAdvantage("1d20kh1", "advantage")).toBe("1d20kh1");
		expect(applyAdvantage("d20adv", "disadvantage")).toBe("d20adv");
		expect(applyAdvantage("d20>=15", "advantage")).toBe("d20>=15");
	});

	it("builds with advantage when the substituted refs leave a single d20, and errors otherwise", () => {
		expect(built({ dice: "${n}d20", advantage: true }, { n: 1 })).toMatchObject({
			dice: "1d20",
			advantage: true,
		});
		expect(errorOf({ dice: "${n}d20", advantage: true }, { n: 3 })).toContain(
			"single d20",
		);
	});

	it("fills a ref target and keeps the d20 single for advantage", () => {
		const spec = { dice: "1d20 vs ${dc}", advantage: true };
		expect(built(spec, { dc: 15 }).dice).toBe("1d20 vs 15");
	});
});

describe("isInteractiveTarget", () => {
	function tree() {
		const root = document.createElement("div");
		root.innerHTML = `
			<span id="plain">text</span>
			<button id="btn"><b id="inbtn">x</b></button>
			<a id="link" href="/x">go</a>
			<input id="inp" />
			<label id="lbl" for="inp">L</label>
		`;
		document.body.append(root);
		return root;
	}
	const at = (root: Element, id: string) => root.querySelector(`#${id}`);

	it("ignores plain content, non-element targets, and an interactive boundary itself", () => {
		const root = tree();
		expect(isInteractiveTarget(at(root, "plain"), root)).toBe(false);
		expect(isInteractiveTarget(null, root)).toBe(false);
		root.setAttribute("role", "button");
		expect(isInteractiveTarget(root, root)).toBe(false);
		expect(isInteractiveTarget(at(root, "plain"), root)).toBe(false);
		root.remove();
	});

	it("flags a button, a link, an input, and anything nested inside a button", () => {
		const root = tree();
		for (const id of ["btn", "inbtn", "link", "inp"]) {
			expect(isInteractiveTarget(at(root, id), root)).toBe(true);
		}
		root.remove();
	});

	it("does not flag a label (it titles the row being rolled)", () => {
		const root = tree();
		expect(isInteractiveTarget(at(root, "lbl"), root)).toBe(false);
		root.remove();
	});

	it("does not count an interactive ancestor outside the boundary", () => {
		const outer = document.createElement("button");
		const root = document.createElement("div");
		outer.append(root);
		document.body.append(outer);
		expect(isInteractiveTarget(root, root)).toBe(false);
		outer.remove();
	});
});
