from typing import Literal

from fastapi import APIRouter

from app.exceptions import ValidationError
from app.helpers.decorators import public
from app.tools.dice import get_roll
from app.tools.dice.basic import BasicRollResult
from app.tools.dice.fate import FateRollResult
from app.tools.dice.feng_shui import FengShuiRollResult
from app.tools.dice.pbta import PbtaRollResult, RollMode
from app.tools.dice.star_wars_ffg import StarWarsFFGRollResult
from app.tools.dice.tor import FeatMode, TorRollResult

tools = APIRouter(prefix="/tools")

DiceRollResponse = (
    BasicRollResult
    | FateRollResult
    | FengShuiRollResult
    | PbtaRollResult
    | StarWarsFFGRollResult
    | TorRollResult
)


@tools.get("/dice", response_model=DiceRollResponse)
@public
def roll_dice(
    system: Literal["basic", "fate", "fengshui", "pbta", "starwarsffg", "tor"],
    roll: str,
    modifier: int = 0,
    roll_type: Literal["standard", "fortune", "closed"] = "standard",
    feat_mode: FeatMode = "normal",
    adversary: bool = False,
    miserable: bool = False,
    weary: bool = False,
    target_number: int | None = None,
    roll_mode: RollMode = "normal",
    advanced: bool = False,
):
    try:
        result = get_roll(
            system,
            roll,
            modifier=modifier,
            roll_type=roll_type,
            feat_mode=feat_mode,
            adversary=adversary,
            miserable=miserable,
            weary=weary,
            target_number=target_number,
            roll_mode=roll_mode,
            advanced=advanced,
        ).result
    except ValueError as e:
        raise ValidationError(str(e))
    return result
