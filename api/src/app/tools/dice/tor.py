import re
from typing import Literal, get_args

from .base import Roll, RollResult
from .basic import BasicDie

EYE = 11
RUNE = 12
MAX_SUCCESS_DICE = 12

FeatMode = Literal["normal", "favored", "ill_favored"]


class TorRollResult(RollResult):
    adversary: bool
    miserable: bool
    weary: bool
    target_number: int | None
    feat_rolls: list[int]
    kept_index: int
    rolls: list[int]
    total: int


class TorRoll(Roll):
    FEAT_MODES = set(get_args(FeatMode))

    def __init__(self):
        super().__init__()
        self.feat_die = BasicDie(12)
        self.success_die = BasicDie(6)
        self.success_count = 0
        self.feat_mode: FeatMode = "normal"
        self.adversary = False
        self.miserable = False
        self.weary = False
        self.target_number: int | None = None

    def new_roll(
        self,
        roll_string: str,
        feat_mode: FeatMode = "normal",
        adversary: bool = False,
        miserable: bool = False,
        weary: bool = False,
        target_number: int | None = None,
        **options,
    ) -> None:
        if feat_mode not in self.FEAT_MODES:
            raise ValueError(f"Invalid Feat die option: {feat_mode}")
        stripped = roll_string.strip()
        if not re.fullmatch(r"[0-9]+", stripped) or int(stripped) > MAX_SUCCESS_DICE:
            raise ValueError(
                f"Success dice must be a whole number from 0 to {MAX_SUCCESS_DICE}"
            )
        if target_number is not None and target_number < 1:
            raise ValueError("Target number must be at least 1")
        self.success_count = int(stripped)
        self.feat_mode = feat_mode
        self.adversary = adversary
        self.miserable = miserable
        self.weary = weary
        self.target_number = target_number

    def roll(self) -> TorRollResult:
        feat_count = 1 if self.feat_mode == "normal" else 2
        feat_rolls = [self.feat_die.roll() for _ in range(feat_count)]
        rolls = [self.success_die.roll() for _ in range(self.success_count)]

        best, worst = (EYE, RUNE) if self.adversary else (RUNE, EYE)
        order = {best: 13, worst: 0}
        ranks = [order.get(face, face) for face in feat_rolls]
        pick = min if self.feat_mode == "ill_favored" else max
        kept_index = ranks.index(pick(ranks))

        face = feat_rolls[kept_index]
        total = 0 if face in (EYE, RUNE) else face
        total += sum(value for value in rolls if not (self.weary and value <= 3))

        self.result = TorRollResult(
            adversary=self.adversary,
            miserable=self.miserable,
            weary=self.weary,
            target_number=self.target_number,
            feat_rolls=feat_rolls,
            kept_index=kept_index,
            rolls=rolls,
            total=total,
        )
        return self.result
