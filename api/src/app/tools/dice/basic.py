import operator
import random
import re
from typing import Callable, Literal

from .base import Die, Roll, RollResult

_COMPARATOR = r"(?:<=|>=|<|>|=)"
# `?` stands for a number the template validator can't know yet (a `${ref}`); only
# `new_roll(..., lenient=True)` accepts it.
_NUM = r"(?:\d+|\?)"
UNKNOWN = "?"
# The lookahead leaves the `d` for `dl`, `dh`, or `dis`, so `sdl1` reads as `s` then
# `dl1`.
_SORT = r"sd(?![hl]|is)|s"

TERM_RE = re.compile(
    rf"(?P<sign>[+-]?)(?:(?P<count>{_NUM}?)d(?P<sides>{_NUM}|%)"
    rf"(?P<suffix>(?:adv|dis|!!?|ro?{_COMPARATOR}?{_NUM}|[kd][hl]{_NUM}|{_COMPARATOR}{_NUM}|{_SORT})*)"
    rf"|(?P<mod>{_NUM}))",
    re.IGNORECASE,
)

SUFFIX_RE = re.compile(
    rf"(?P<advantage>adv|dis)|(?P<explode>!!?)|(?P<reroll>ro?)(?P<reroll_cond>{_COMPARATOR}?{_NUM})"
    rf"|(?P<keep>[kd][hl])(?P<keep_count>{_NUM})|(?P<success>{_COMPARATOR}{_NUM})"
    rf"|(?P<sort>{_SORT})",
    re.IGNORECASE,
)

COND_RE = re.compile(rf"(?P<op>{_COMPARATOR}?)(?P<value>{_NUM})")

# The lookbehind keeps the `vs` in `advs` from reading as a target.
TARGET_SEPARATOR_RE = re.compile("(?<!ad)vs", re.IGNORECASE)

MAX_DICE = 100
MAX_SIDES = 1000
# Explosion chains and rerolls are otherwise unbounded (a d2 explodes forever), so a roll that needs more dice than this is rejected.
MAX_ROLLED_DICE = 500

_OPERATORS: dict[str, Callable[[int, int], bool]] = {
    "=": operator.eq,
    "<": operator.lt,
    "<=": operator.le,
    ">": operator.gt,
    ">=": operator.ge,
}

Comparator = Literal["=", "<", "<=", ">", ">="]


class BasicDie(Die[int]):
    def __init__(self, sides: int):
        if sides < 2 or sides > MAX_SIDES:
            raise ValueError(f"Invalid die sides: {sides}")
        super().__init__(sides)

    def roll(self) -> int:
        return random.randint(1, self.sides)


class DiceCondition(RollResult):
    op: Comparator
    value: int

    def matches(self, value: int) -> bool:
        return _OPERATORS[self.op](value, self.value)


class RerollRule(DiceCondition):
    once: bool = False


class BasicDiceTerm(RollResult):
    count: int
    sides: int
    sign: int
    advantage: Literal["adv", "dis"] | None = None
    explode: bool = False
    # A compounded chain meets a success target as one total; otherwise each of
    # its dice is checked on its own.
    compound: bool = False
    reroll: RerollRule | None = None
    keep_high: bool | None = None
    keep_count: int | None = None
    success: DiceCondition | None = None
    sort: Literal["asc", "desc"] | None = None
    # One entry per die: its final value, or the chain of values when it exploded.
    rolls: list[int | list[int]] = []
    # Parallel to `rolls`: the values a die's reroll replaced.
    rerolled: list[list[int]] = []
    dropped: list[int] = []
    # Indexes of the kept dice with at least one success.
    hits: list[int] = []
    # Parallel to `rolls`: the successful positions in a chain that isn't compounded.
    chain_hits: list[list[int]] = []
    successes: int | None = None
    subtotal: int = 0


class BasicRollGroup(RollResult):
    expression: str
    terms: list[BasicDiceTerm]
    modifier: int = 0
    total: int = 0
    # The total to meet or beat; whether it did is left to the display.
    target: int | None = None


class BasicRollResult(RollResult):
    groups: list[BasicRollGroup]
    total: int


def _int(text: str) -> int | None:
    """The number, or None for an unknown (`?`) one."""
    return None if text == UNKNOWN else int(text)


def _parse_condition(text: str) -> tuple[str, int | None]:
    match = COND_RE.fullmatch(text)
    assert match is not None
    return match.group("op") or "=", _int(match.group("value"))


def _split_target(expression: str) -> tuple[str, str | None]:
    """Split a space-free group into its dice and the text of its ``vs`` target."""
    dice, *targets = TARGET_SEPARATOR_RE.split(expression)
    if not targets:
        return dice, None
    if len(targets) > 1:
        raise ValueError(f"Only one vs target per roll: {expression}")
    target = targets[0]
    if not target:
        raise ValueError(f"Missing the target number after vs: {expression}")
    if not re.fullmatch(_NUM, target):
        raise ValueError(f"The vs target must be a single whole number, not {target}")
    return dice, target


def _parse_term(sign: int, count_text: str, sides_text: str, suffix: str):
    sides = 100 if sides_text == "%" else _int(sides_text)
    count = _int(count_text) if count_text else 1
    if count is not None and (count < 1 or count > MAX_DICE):
        raise ValueError(f"Invalid dice count: {count}")
    if sides is not None:
        BasicDie(sides)

    advantage = None
    explode = False
    compound = False
    reroll_args: tuple[str, int | None, bool] | None = None
    keep_kind: str | None = None
    keep_n: int | None = None
    success_args: tuple[str, int | None] | None = None
    sort: Literal["asc", "desc"] | None = None
    seen: set[str] = set()

    for token in SUFFIX_RE.finditer(suffix):
        kind = next(
            name
            for name in ("advantage", "explode", "reroll", "keep", "success", "sort")
            if token.group(name)
        )
        if kind in seen:
            label = "keep/drop" if kind == "keep" else kind
            raise ValueError(f"Only one {label} option per term: {suffix}")
        seen.add(kind)
        if kind == "advantage":
            advantage = token.group("advantage").lower()
        elif kind == "explode":
            explode = True
            compound = token.group("explode") == "!!"
        elif kind == "reroll":
            op, value = _parse_condition(token.group("reroll_cond"))
            reroll_args = (op, value, token.group("reroll").lower() == "ro")
        elif kind == "keep":
            keep_kind = token.group("keep").lower()
            keep_n = _int(token.group("keep_count"))
            if keep_n is None:
                keep_n = -1
        elif kind == "success":
            success_args = _parse_condition(token.group("success"))
        else:
            sort = "desc" if token.group("sort").lower() == "sd" else "asc"

    # An unknown count or sides skips only the checks that need its value.
    keep_high: bool | None = None
    keep_count: int | None = None
    if advantage is not None:
        if (count is not None and count != 1) or (sides is not None and sides != 20):
            raise ValueError("Advantage and disadvantage need a single d20")
        if keep_kind is not None:
            raise ValueError(
                "Advantage and disadvantage can't be combined with keep/drop"
            )
        if sort is not None:
            raise ValueError("Advantage and disadvantage can't be sorted")
        count = 2
        keep_high = advantage == "adv"
        keep_count = 1
    elif keep_kind is not None and keep_n is not None:
        known = keep_n >= 0 and count is not None
        if keep_kind[0] == "k":
            if known and not 1 <= keep_n <= count:
                raise ValueError(
                    f"Can't keep {keep_n} of {count} dice; keep 1 to {count}"
                )
            keep_high = keep_kind[1] == "h"
            keep_count = keep_n if known else 1
        else:
            if known and not 1 <= keep_n < count:
                raise ValueError(
                    f"Can't drop {keep_n} of {count} dice; drop 1 to {count - 1}"
                )
            keep_high = keep_kind[1] == "l"
            keep_count = count - keep_n if known else 1

    reroll: RerollRule | None = None
    if reroll_args is not None:
        op, value, once = reroll_args
        reroll = RerollRule(op=op, value=value if value is not None else 0, once=once)
        if (
            value is not None
            and sides is not None
            and all(reroll.matches(face) for face in range(1, sides + 1))
        ):
            raise ValueError("The reroll condition matches every face of the die")

    success = None
    if success_args is not None:
        op, value = success_args
        success = DiceCondition(op=op, value=value if value is not None else 0)

    return BasicDiceTerm(
        count=count if count is not None else 1,
        sides=sides if sides is not None else 2,
        sign=sign,
        advantage=advantage,
        explode=explode,
        compound=compound,
        reroll=reroll,
        keep_high=keep_high,
        keep_count=keep_count,
        success=success,
        sort=sort,
    )


class BasicRoll(Roll):
    def __init__(self):
        super().__init__()
        self._groups: list[BasicRollGroup] = []
        self._dice: dict[int, BasicDie] = {}
        self._string_dice = 0

    def new_roll(self, roll_string: str, lenient: bool = False, **options) -> None:
        """Parse ``roll_string``. ``lenient`` lets ``?`` stand for a number not
        known yet, skipping the checks that need its value (roll templates)."""
        self._groups = []
        self._dice = {}
        total_dice = 0
        if not lenient and UNKNOWN in roll_string:
            raise ValueError(f"Invalid dice expression: {roll_string}")

        for expression in roll_string.replace(" ", "").split(","):
            if not expression:
                continue

            dice, target = _split_target(expression)
            terms: list[BasicDiceTerm] = []
            modifier = 0
            unknown_modifier = False
            pos = 0
            for match in TERM_RE.finditer(dice):
                if match.start() != pos:
                    raise ValueError(f"Invalid dice expression: {expression}")
                pos = match.end()
                sign = -1 if match.group("sign") == "-" else 1
                if match.group("sides") is not None:
                    term = _parse_term(
                        sign,
                        match.group("count"),
                        match.group("sides"),
                        match.group("suffix"),
                    )
                    total_dice += term.count
                    terms.append(term)
                    self._dice.setdefault(term.sides, BasicDie(term.sides))
                elif match.group("mod") is not None:
                    value = _int(match.group("mod"))
                    unknown_modifier = unknown_modifier or value is None
                    modifier += sign * (value or 0)

            if pos != len(dice):
                raise ValueError(f"Invalid dice expression: {expression}")

            if terms or modifier or unknown_modifier:
                self._groups.append(
                    BasicRollGroup(
                        expression=dice if target is None else f"{dice} vs {target}",
                        terms=terms,
                        modifier=modifier,
                        target=None if target is None else _int(target),
                    )
                )
            elif target is not None:
                raise ValueError(f"Nothing to roll before the vs target: {expression}")

        if not self._groups:
            raise ValueError("Nothing to roll")
        if total_dice > MAX_DICE:
            raise ValueError(
                f"Rolling {total_dice} dice in total; the limit is {MAX_DICE}"
            )
        self._string_dice = total_dice

    def roll(self) -> BasicRollResult:
        rolled = self._string_dice
        for group in self._groups:
            group.total = 0
            for term in group.terms:
                die = self._dice[term.sides]
                rolls: list[int | list[int]] = []
                rerolled: list[list[int]] = []
                for _ in range(term.count):
                    value = die.roll()
                    replaced: list[int] = []
                    if term.reroll is not None:
                        while term.reroll.matches(value):
                            if rolled >= MAX_ROLLED_DICE:
                                raise ValueError(
                                    f"The roll rerolled past {MAX_ROLLED_DICE} dice"
                                )
                            replaced.append(value)
                            value = die.roll()
                            rolled += 1
                            if term.reroll.once:
                                break
                    rerolled.append(replaced)
                    if term.explode and value == term.sides:
                        chain = [value]
                        while value == term.sides:
                            if rolled >= MAX_ROLLED_DICE:
                                raise ValueError(
                                    f"The roll exploded past {MAX_ROLLED_DICE} dice"
                                )
                            value = die.roll()
                            chain.append(value)
                            rolled += 1
                        rolls.append(chain)
                    else:
                        rolls.append(value)
                term.rolls = rolls
                term.rerolled = rerolled

                values = [sum(r) if isinstance(r, list) else r for r in rolls]
                drop_count = (
                    max(0, term.count - term.keep_count)
                    if term.keep_count is not None
                    else 0
                )
                order = sorted(
                    range(len(values)),
                    key=lambda i: values[i],
                    reverse=not term.keep_high,
                )
                term.dropped = order[:drop_count]
                kept = [i for i in range(len(values)) if i not in term.dropped]

                chain_hits: list[list[int]] = [[] for _ in rolls]
                if term.success is not None:
                    hits: list[int] = []
                    for i in kept:
                        chain = rolls[i]
                        if isinstance(chain, list) and not term.compound:
                            chain_hits[i] = [
                                position
                                for position, value in enumerate(chain)
                                if term.success.matches(value)
                            ]
                            if chain_hits[i]:
                                hits.append(i)
                        elif term.success.matches(values[i]):
                            hits.append(i)
                    term.hits = hits
                    term.successes = sum(len(chain_hits[i]) or 1 for i in hits)
                    term.subtotal = term.sign * term.successes
                else:
                    term.subtotal = term.sign * sum(values[i] for i in kept)
                term.chain_hits = chain_hits
                group.total += term.subtotal
            group.total += group.modifier

        total = sum(group.total for group in self._groups)
        self.result = BasicRollResult(groups=self._groups, total=total)
        return self.result
