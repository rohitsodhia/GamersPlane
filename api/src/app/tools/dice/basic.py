import operator
import random
import re
from typing import Callable, Literal

from .base import Die, Roll, RollResult

_COMPARATOR = r"(?:<=|>=|<|>|=)"

TERM_RE = re.compile(
    r"(?P<sign>[+-]?)(?:(?P<count>\d*)d(?P<sides>\d+|%)"
    rf"(?P<suffix>(?:adv|dis|!|ro?{_COMPARATOR}?\d+|[kd][hl]\d+|{_COMPARATOR}\d+)*)"
    r"|(?P<mod>\d+))",
    re.IGNORECASE,
)

SUFFIX_RE = re.compile(
    rf"(?P<advantage>adv|dis)|(?P<explode>!)|(?P<reroll>ro?)(?P<reroll_cond>{_COMPARATOR}?\d+)"
    rf"|(?P<keep>[kd][hl])(?P<keep_count>\d+)|(?P<success>{_COMPARATOR}\d+)",
    re.IGNORECASE,
)

COND_RE = re.compile(rf"(?P<op>{_COMPARATOR}?)(?P<value>\d+)")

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
    reroll: RerollRule | None = None
    keep_high: bool | None = None
    keep_count: int | None = None
    success: DiceCondition | None = None
    # One entry per die: its final value, or the chain of values when it exploded.
    rolls: list[int | list[int]] = []
    # Parallel to `rolls`: the values a die's reroll replaced.
    rerolled: list[list[int]] = []
    dropped: list[int] = []
    # Indexes of the kept dice that met the success target.
    hits: list[int] = []
    successes: int | None = None
    subtotal: int = 0


class BasicRollGroup(RollResult):
    expression: str
    terms: list[BasicDiceTerm]
    modifier: int = 0
    total: int = 0


class BasicRollResult(RollResult):
    groups: list[BasicRollGroup]
    total: int


def _parse_condition(text: str) -> DiceCondition:
    match = COND_RE.fullmatch(text)
    assert match is not None
    return DiceCondition(op=match.group("op") or "=", value=int(match.group("value")))


def _parse_term(sign: int, count_text: str, sides_text: str, suffix: str):
    sides = 100 if sides_text == "%" else int(sides_text)
    count = int(count_text) if count_text else 1
    if count < 1 or count > MAX_DICE:
        raise ValueError(f"Invalid dice count: {count}")
    BasicDie(sides)

    advantage = None
    explode = False
    reroll: RerollRule | None = None
    keep_kind: str | None = None
    keep_n: int | None = None
    success: DiceCondition | None = None
    seen: set[str] = set()

    for token in SUFFIX_RE.finditer(suffix):
        kind = next(
            name
            for name in ("advantage", "explode", "reroll", "keep", "success")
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
        elif kind == "reroll":
            condition = _parse_condition(token.group("reroll_cond"))
            reroll = RerollRule(
                op=condition.op,
                value=condition.value,
                once=token.group("reroll").lower() == "ro",
            )
        elif kind == "keep":
            keep_kind = token.group("keep").lower()
            keep_n = int(token.group("keep_count"))
        else:
            success = _parse_condition(token.group("success"))

    keep_high: bool | None = None
    keep_count: int | None = None
    if advantage is not None:
        if count != 1 or sides != 20:
            raise ValueError("Advantage and disadvantage need a single d20")
        if keep_kind is not None:
            raise ValueError(
                "Advantage and disadvantage can't be combined with keep/drop"
            )
        count = 2
        keep_high = advantage == "adv"
        keep_count = 1
    elif keep_kind is not None and keep_n is not None:
        if keep_kind[0] == "k":
            if not 1 <= keep_n <= count:
                raise ValueError(
                    f"Can't keep {keep_n} of {count} dice; keep 1 to {count}"
                )
            keep_high = keep_kind[1] == "h"
            keep_count = keep_n
        else:
            if not 1 <= keep_n < count:
                raise ValueError(
                    f"Can't drop {keep_n} of {count} dice; drop 1 to {count - 1}"
                )
            keep_high = keep_kind[1] == "l"
            keep_count = count - keep_n

    if reroll is not None and all(reroll.matches(face) for face in range(1, sides + 1)):
        raise ValueError("The reroll condition matches every face of the die")

    return BasicDiceTerm(
        count=count,
        sides=sides,
        sign=sign,
        advantage=advantage,
        explode=explode,
        reroll=reroll,
        keep_high=keep_high,
        keep_count=keep_count,
        success=success,
    )


class BasicRoll(Roll):
    def __init__(self):
        super().__init__()
        self._groups: list[BasicRollGroup] = []
        self._dice: dict[int, BasicDie] = {}
        self._string_dice = 0

    def new_roll(self, roll_string: str, **options) -> None:
        self._groups = []
        self._dice = {}
        total_dice = 0

        for expression in roll_string.replace(" ", "").split(","):
            if not expression:
                continue

            terms: list[BasicDiceTerm] = []
            modifier = 0
            pos = 0
            for match in TERM_RE.finditer(expression):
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
                    modifier += sign * int(match.group("mod"))

            if pos != len(expression):
                raise ValueError(f"Invalid dice expression: {expression}")

            if terms or modifier:
                self._groups.append(
                    BasicRollGroup(
                        expression=expression, terms=terms, modifier=modifier
                    )
                )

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

                if term.success is not None:
                    term.hits = [i for i in kept if term.success.matches(values[i])]
                    term.successes = len(term.hits)
                    term.subtotal = term.sign * term.successes
                else:
                    term.subtotal = term.sign * sum(values[i] for i in kept)
                group.total += term.subtotal
            group.total += group.modifier

        total = sum(group.total for group in self._groups)
        self.result = BasicRollResult(groups=self._groups, total=total)
        return self.result
