"""Modelos de entrada da API. Campos extras são sempre rejeitados."""
from __future__ import annotations

import math
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, field_validator, model_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


ID_PATTERN = r"^[a-z0-9_]{1,32}$"


class TelegramAuthIn(StrictModel):
    init_data: str = Field(min_length=10, max_length=8192)


class DevAuthIn(StrictModel):
    dev_id: str = Field(min_length=8, max_length=64, pattern=r"^[A-Za-z0-9_-]{8,64}$")
    display_name: Optional[str] = Field(default=None, max_length=40)


class EmptyIn(StrictModel):
    pass


class PlantIn(StrictModel):
    plot_index: StrictInt = Field(ge=0, le=49)
    crop_id: str = Field(pattern=ID_PATTERN)


class PlotIn(StrictModel):
    plot_index: StrictInt = Field(ge=0, le=49)


class SellIn(StrictModel):
    item_type: Literal["crop", "product", "tree"]
    item_id: str = Field(pattern=ID_PATTERN)
    qty: StrictInt = Field(ge=1, le=10000)


class BuildIn(StrictModel):
    building_id: str = Field(pattern=ID_PATTERN)


class CraftIn(StrictModel):
    recipe_id: str = Field(pattern=ID_PATTERN)
    qty: StrictInt = Field(default=1, ge=1, le=50)


class DecorIn(StrictModel):
    decor_id: str = Field(pattern=ID_PATTERN)


class PlantTreeIn(StrictModel):
    slot: StrictInt = Field(ge=0, le=5)
    tree_id: str = Field(pattern=ID_PATTERN)


class SlotIn(StrictModel):
    slot: StrictInt = Field(ge=0, le=5)


class QuestIn(StrictModel):
    quest_id: str = Field(pattern=ID_PATTERN)


class AchievementIn(StrictModel):
    achievement_id: str = Field(pattern=ID_PATTERN)


class SelectSeedIn(StrictModel):
    crop_id: str = Field(pattern=ID_PATTERN)


class SettingsIn(StrictModel):
    music: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    sfx: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    muted: Optional[StrictBool] = None
    reduced_motion: Optional[StrictBool] = None
    large_text: Optional[StrictBool] = None
    haptics: Optional[StrictBool] = None

    @field_validator("music", "sfx", mode="before")
    @classmethod
    def _reject_bool_or_string(cls, value):
        if value is None:
            return None
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ValueError("O volume deve ser um número entre 0 e 1.")
        if not math.isfinite(float(value)):
            raise ValueError("O volume deve ser um número finito.")
        return float(value)

    @model_validator(mode="after")
    def _at_least_one(self):
        if not self.model_fields_set:
            raise ValueError("Informe ao menos uma configuração.")
        return self
