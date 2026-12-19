import random
import re

from .base import Die, Roll, RollResult

TERM_RE = re.compile(
    r"(?P<sign>[+-]?)(?:(?P<count>\d*)d(?P<sides>\d+)(?:(?P<keep>[hl])(?P<keep_count>\d+))?|(?P<mod>\d+))",
    re.IGNORECASE,
)


MAX_DICE = 100
MAX_SIDES = 1000
# Reroll-aces chains are otherwise unbounded (a d2 explodes forever), so a roll that needs more dice than this is rejected.
MAX_ROLLED_DICE = 500


class BasicDie(Die[int]):
    def __init__(self, sides: int):
        if sides < 2 or sides > MAX_SIDES:
            raise ValueError(f"Invalid die sides: {sides}")
        super().__init__(sides)

    def roll(self) -> int:
        return random.randint(1, self.sides)


class BasicDiceTerm(RollResult):
    count: int
    sides: int
    sign: int
    keep_high: bool | None = None
    keep_count: int | None = None
    rolls: list[int | list[int]] = []
    dropped: list[int] = []
    subtotal: int = 0


class BasicRollGroup(RollResult):
    expression: str
    terms: list[BasicDiceTerm]
    modifier: int = 0
    total: int = 0


class BasicRollResult(RollResult):
    groups: list[BasicRollGroup]
    total: int


class BasicRoll(Roll):
    def __init__(self):
        super().__init__()
        self.reroll_aces = False
        self._groups: list[BasicRollGroup] = []
        self._dice: dict[int, BasicDie] = {}
        self._string_dice = 0

    def new_roll(self, roll_string: str, reroll_aces: bool = False, **options) -> None:
        self.reroll_aces = reroll_aces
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
                    sides = int(match.group("sides"))
                    count = int(match.group("count")) if match.group("count") else 1
                    if count < 1 or count > MAX_DICE:
                        raise ValueError(f"Invalid dice count: {count}")
                    keep = match.group("keep")
                    total_dice += count
                    keep_count = (
                        int(match.group("keep_count"))
                        if match.group("keep_count")
                        else None
                    )
                    if keep_count is not None and not 1 <= keep_count <= count:
                        raise ValueError(
                            f"Can't keep {keep_count} of {count} dice; keep 1 to {count}"
                        )
                    terms.append(
                        BasicDiceTerm(
                            count=count,
                            sides=sides,
                            sign=sign,
                            keep_high=(keep.lower() == "h") if keep else None,
                            keep_count=keep_count,
                        )
                    )
                    self._dice.setdefault(sides, BasicDie(sides))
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
                for _ in range(term.count):
                    value = die.roll()
                    if self.reroll_aces and value == term.sides and value > 1:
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

                term.subtotal = term.sign * sum(
                    val for i, val in enumerate(values) if i not in term.dropped
                )
                group.total += term.subtotal
            group.total += group.modifier

        total = sum(group.total for group in self._groups)
        self.result = BasicRollResult(groups=self._groups, total=total)
        return self.result
