export type DiceSyntaxEntry = {
	token: string;
	description: string;
	example: string;
};

/** The basic roller's tokens, in the order the helper lists them. */
export const DICE_SYNTAX: DiceSyntaxEntry[] = [
	{
		token: "NdS",
		description: "Roll N dice with S sides (N defaults to 1).",
		example: "2d6",
	},
	{ token: "d%", description: "A percentile die, the same as d100.", example: "d%" },
	{
		token: "adv / dis",
		description: "Advantage or disadvantage on a single d20.",
		example: "d20adv+5",
	},
	{
		token: "!",
		description:
			"Explode: a highest roll adds another die, chaining. With a success target, each die counts.",
		example: "3d6!, 3d6!>=5",
	},
	{
		token: "!!",
		description:
			"Compound: like !, but with a success target, each chain's total counts once.",
		example: "3d6!!>=8",
	},
	{
		token: "r / ro",
		description: "Reroll a matching die until it stops matching, or once with ro.",
		example: "2d6r1, 2d6ro<3",
	},
	{
		token: "kh / kl",
		description: "Keep the highest or lowest N dice.",
		example: "4d6kh3",
	},
	{
		token: "dh / dl",
		description: "Drop the highest or lowest N dice.",
		example: "4d6dl1",
	},
	{
		token: "s / sd",
		description: "Sort a term's dice from low to high, or high to low with sd.",
		example: "6d10s, 6d10sd",
	},
	{
		token: ">=8",
		description:
			"Count the dice that meet a target instead of adding them. Needs an operator: =, <, <=, >, or >=.",
		example: "6d10>=8",
	},
	{
		token: "vs",
		description:
			"Succeed if the group's total (or success count) is this number or more.",
		example: "1d20+5 vs 15",
	},
	{
		token: "+ / -",
		description: "Add or subtract dice and flat numbers.",
		example: "1d20+5",
	},
	{
		token: ",",
		description: "Separate groups, each with its own total.",
		example: "1d20+5, 2d6",
	},
];
