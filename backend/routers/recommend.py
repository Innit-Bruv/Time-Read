"""Reading recommendations and the custom pack picker."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import TypeAdapter, ValidationError
from sqlalchemy.orm import Session

from auth import verify_api_key
from db.database import get_db
from models.schemas import (
    AutoPackRequest, BriefingRequest, BriefingResponse, ReadingPicks, RecommendRequest, RecommendResponse, TimeBudget,
)
from services.briefing import build_briefing
from services.llm_parser import parse_query
from services.recommender import auto_pack, generate_pack, reading_picks

router = APIRouter(dependencies=[Depends(verify_api_key)])
budget_validator = TypeAdapter(TimeBudget)


@router.post("/recommend", response_model=RecommendResponse)
def recommend(req: RecommendRequest, db: Session = Depends(get_db)):
    """List candidates for a custom reading pack."""
    time_budget, topic, content_type = req.time_budget, req.topic, req.content_type
    if req.query and time_budget is None:
        parsed = parse_query(req.query)
        try:
            time_budget = budget_validator.validate_python(parsed.get("time_budget"))
        except ValidationError:
            raise HTTPException(status_code=422, detail="Enter a positive reading time") from None
        topic = topic or parsed.get("topic")
        content_type = content_type or parsed.get("content_type")
    if time_budget is None:
        raise HTTPException(status_code=422, detail="Enter a reading time")

    pack = generate_pack(db, time_budget, topic, content_type)
    if not pack["items"]:
        raise HTTPException(status_code=404, detail="No unread items match these preferences.")
    return pack


@router.post("/recommend/auto-pack", response_model=RecommendResponse)
def recommend_auto_pack(req: AutoPackRequest, db: Session = Depends(get_db)):
    """Build an automatic reading plan within the requested time."""
    pack = auto_pack(db, req.time_budget, req.topic, req.content_type)
    if not pack["items"]:
        raise HTTPException(status_code=404, detail="No unread items fit. Try more time or change your preferences.")
    return pack


@router.get("/recommend/picks", response_model=ReadingPicks)
def recommend_picks(time_budget: TimeBudget, db: Session = Depends(get_db)):
    return reading_picks(db, time_budget)


@router.post("/recommend/briefing", response_model=BriefingResponse)
def recommend_briefing(req: BriefingRequest, db: Session = Depends(get_db)):
    """Build a timed edition from saved unread passages."""
    briefing = build_briefing(db, req)
    if not briefing.entries:
        raise HTTPException(status_code=404, detail="No unread passages match. Try another topic or save more reads.")
    return briefing
