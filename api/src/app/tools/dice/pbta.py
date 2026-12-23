import re
from typing import Literal, get_args

from .base import Roll, RollResult
from .basic import BasicDie

RollMode = Literal["normal", "advantage", "disadvantage"]


class PbtaRollResult(RollResult):
    rolls: list[int]
    dropped_index: int | None
    modifier: int
    advanced: bool
    total: int


class PbtaRoll(Roll):
    ROLL_MODES = set(get_args(RollMode))

    def __init__(self):
        super().__init__()
        self.die = BasicDie(6)
        self.modifier = 0
        self.roll_mode: RollMode = "normal"
        self.advanced = False

    def new_roll(
        self,
        roll_string: str,
        roll_mode: RollMode = "normal",
        advanced: bool = False,
        **options,
    ) -> None:
        if roll_mode not in self.ROLL_MODES:
            raise ValueError(f"Invalid PbtA roll mode: {roll_mode}")
        stripped = roll_string.strip()
        if not re.fullmatch(r"[+-]?[0-9]+", stripped):
            raise ValueError("PbtA modifier must be a whole number, such as +1 or -2")
        self.modifier = int(stripped)
        self.roll_mode = roll_mode
        self.advanced = advanced

    def roll(self) -> PbtaRollResult:
        dice_count = 2 if self.roll_mode == "normal" else 3
        rolls = [self.die.roll() for _ in range(dice_count)]

        dropped_index = None
        if self.roll_mode != "normal":
            pick = min if self.roll_mode == "advantage" else max
            dropped_index = rolls.index(pick(rolls))

        total = sum(rolls) + self.modifier
        if dropped_index is not None:
            total -= rolls[dropped_index]

        self.result = PbtaRollResult(
            rolls=rolls,
            dropped_index=dropped_index,
            modifier=self.modifier,
            advanced=self.advanced,
            total=total,
        )
        return self.result
