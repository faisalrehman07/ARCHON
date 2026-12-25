from typing import Any, Literal, Optional
from pydantic import BaseModel, Field, field_validator, model_validator

STATUSES = ["Draft", "Requirements Completed", "Blueprint Generated",
            "Under Review", "Approved", "Completed"]
ROOM_TYPES = ["bedroom","master_bedroom","bathroom","attached_bathroom","living",
    "family","kitchen","dining","balcony","utility","study","prayer","guest",
    "store","garage","staircase","lift","theatre","custom"]

class Plot(BaseModel):
    length_ft: float = Field(default=40, gt=0, le=2000)
    width_ft: float = Field(default=30, gt=0, le=2000)
    unit: Literal["ft", "m"] = "ft"
    road_direction: Literal["North", "South", "East", "West"] = "South"
    shape: Literal["Rectangular", "Square", "L-shaped", "Custom"] = "Rectangular"
    setback_front_ft: float = Field(default=3, ge=0, le=500)
    setback_rear_ft: float = Field(default=3, ge=0, le=500)
    setback_left_ft: float = Field(default=2, ge=0, le=500)
    setback_right_ft: float = Field(default=2, ge=0, le=500)

    @field_validator("road_direction", mode="before")
    @classmethod
    def _road_direction_alias(cls, v):
        # Accept UI/legacy diagonal labels; layout engine works on cardinal sides.
        aliases = {"north-east": "East", "north-west": "West",
                   "south-east": "East", "south-west": "West"}
        if isinstance(v, str):
            return aliases.get(v.strip().lower(), v.strip().title())
        return v

    @field_validator("shape", mode="before")
    @classmethod
    def _shape_alias(cls, v):
        aliases = {"l-shaped": "L-shaped", "l shaped": "L-shaped",
                   "irregular": "Custom", "corner": "Custom"}
        if isinstance(v, str):
            return aliases.get(v.strip().lower(), v.strip().title())
        return v

    @model_validator(mode="after")
    def _setbacks_fit(self):
        if self.setback_left_ft + self.setback_right_ft >= self.width_ft:
            raise ValueError("Left + right setbacks must be smaller than plot width")
        if self.setback_front_ft + self.setback_rear_ft >= self.length_ft:
            raise ValueError("Front + rear setbacks must be smaller than plot length")
        return self

class Budget(BaseModel):
    amount: float = Field(default=0, ge=0)
    currency: str = Field(default="INR", max_length=8)
    cost_per_sqft: float = Field(default=0, ge=0, le=100000)
    floors: int = Field(default=2, ge=1, le=10)
    construction_type: Literal["RCC", "Steel", "Load Bearing", "Other"] = "RCC"
    quality: Literal["Economy", "Standard", "Premium", "Luxury"] = "Standard"
    timeline_months: float = Field(default=12, ge=0, le=120)
    future_expansion: bool = False

    @field_validator("construction_type", mode="before")
    @classmethod
    def _construction_type_alias(cls, v):
        # Accept descriptive UI labels and normalise to canonical engine values.
        aliases = {"rcc framed": "RCC", "rcc frame": "RCC",
                   "steel frame": "Steel", "steel framed": "Steel",
                   "precast / prefab": "Other", "precast": "Other",
                   "prefab": "Other", "timber / hybrid": "Other",
                   "timber": "Other", "hybrid": "Other"}
        if isinstance(v, str):
            return aliases.get(v.strip().lower(), v.strip())
        return v

class RoomReq(BaseModel):
    type: str = "custom"
    count: int = Field(default=1, ge=0, le=20)
    min_width_ft: Optional[float] = Field(default=None, gt=0, le=200)
    min_length_ft: Optional[float] = Field(default=None, gt=0, le=200)
    label: Optional[str] = Field(default=None, max_length=80)

    @field_validator("type")
    @classmethod
    def _type_ok(cls, v):
        v = str(v).strip().lower().replace(" ", "_").replace("-", "_")
        return v if v in ROOM_TYPES else "custom"

class FloorReq(BaseModel):
    name: str = Field(default="Ground Floor", max_length=80)
    rooms: list[RoomReq] = Field(default_factory=list)

class Preferences(BaseModel):
    style: str = Field(default="Modern", max_length=80)
    open_kitchen: bool = False
    open_plan: bool = False
    natural_light: bool = True
    cross_ventilation: bool = True
    vastu: bool = False
    indoor_garden: bool = False
    terrace_garden: bool = False
    parking: bool = True
    accessibility: bool = False
    sustainable: bool = False
    solar: bool = False
    rainwater: bool = False
    dream_house: str = Field(default="", max_length=2000)

    model_config = {"extra": "allow"}

class ProjectSpec(BaseModel):
    plot: Plot = Field(default_factory=Plot)
    budget: Budget = Field(default_factory=Budget)
    floors: list[FloorReq] = Field(default_factory=list)
    preferences: Preferences = Field(default_factory=Preferences)
    model_config = {"extra": "allow"}

    @model_validator(mode="after")
    def _limits(self):
        if len(self.floors) > 10:
            raise ValueError("At most 10 floors are supported")
        total = sum(r.count for f in self.floors for r in f.rooms)
        if total > 120:
            raise ValueError("At most 120 rooms in total are supported")
        return self

def default_spec() -> dict:
    """Sensible 30x40 ft, 3BHK duplex defaults so a blank project still generates."""
    return ProjectSpec(
        plot=Plot(length_ft=40, width_ft=30, road_direction="South",
                  setback_front_ft=3, setback_rear_ft=3, setback_left_ft=2, setback_right_ft=2),
        budget=Budget(amount=6500000, currency="INR", floors=2, quality="Standard",
                      construction_type="RCC", timeline_months=14, future_expansion=True),
        floors=[
            FloorReq(name="Ground Floor", rooms=[
                RoomReq(type="living"), RoomReq(type="dining"), RoomReq(type="kitchen"),
                RoomReq(type="guest"), RoomReq(type="bathroom"), RoomReq(type="utility"),
                RoomReq(type="staircase"), RoomReq(type="garage"),
            ]),
            FloorReq(name="First Floor", rooms=[
                RoomReq(type="master_bedroom"), RoomReq(type="bedroom", count=2),
                RoomReq(type="attached_bathroom"), RoomReq(type="bathroom"),
                RoomReq(type="family"), RoomReq(type="balcony"), RoomReq(type="staircase"),
            ]),
        ],
        preferences=Preferences(style="Modern", open_kitchen=True, natural_light=True,
                                cross_ventilation=True, parking=True, solar=True, rainwater=True),
    ).model_dump()

def normalize_spec(raw: Any) -> dict:
    """Accept flexibly: empty/missing spec or floors fall back to defaults."""
    if not raw or not isinstance(raw, dict):
        return default_spec()
    spec = ProjectSpec.model_validate(raw)
    data = spec.model_dump()
    if not data["floors"] or all(not f["rooms"] for f in data["floors"]):
        data["floors"] = default_spec()["floors"]
    return data

class RegisterIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=8, max_length=200)

class LoginIn(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=200)

class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    client_name: str = Field(default="", max_length=200)
    location: str = Field(default="", max_length=200)
    spec: Optional[dict] = None

class ProjectUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    client_name: Optional[str] = Field(default=None, max_length=200)
    location: Optional[str] = Field(default=None, max_length=200)
    status: Optional[str] = None
    spec: Optional[dict] = None

    @field_validator("status")
    @classmethod
    def _status_ok(cls, v):
        if v is not None and v not in STATUSES:
            raise ValueError(f"status must be one of {STATUSES}")
        return v

class GenerateIn(BaseModel):
    variant: Literal["balanced", "space", "light"] = "balanced"
    rates: Optional[dict[str, float]] = None

class EstimateIn(BaseModel):
    spec: Optional[dict] = None
    rates: Optional[dict[str, float]] = None
    variant: Literal["balanced", "space", "light"] = "balanced"

class InviteIn(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    role: Literal["viewer", "editor"] = "viewer"

class CommentIn(BaseModel):
    body: str = Field(min_length=1, max_length=5000)
