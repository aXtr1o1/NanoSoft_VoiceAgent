from collections import defaultdict
from datetime import datetime, timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from database import get_db
from models.agent import Agent
from models.conversation import Conversation
from models.credit import CreditTransaction
from logger import get_logger

logger = get_logger("routers.analytics")

router = APIRouter(prefix="/analytics", tags=["Analytics"])


class AnalyticsPoint(BaseModel):
    key: str
    label: str
    calls: int
    duration_seconds: int
    credits: float


class AgentAnalyticsRow(BaseModel):
    agent_id: str
    agent_name: str
    organization_id: str
    calls: int
    successful_calls: int
    failed_calls: int
    duration_seconds: int
    avg_duration_seconds: int
    requests: int
    credits_used: float
    last_activity: Optional[datetime] = None


class AnalyticsSummaryResponse(BaseModel):
    range: str
    total_calls: int
    calls_today: int
    successful_calls: int
    failed_calls: int
    total_duration_seconds: int
    avg_call_duration_seconds: int
    total_credits_used: float
    per_agent: List[AgentAnalyticsRow]
    timeseries: List[AnalyticsPoint]


def _resolve_window(date_range: str) -> tuple[str, datetime, int]:
    now = datetime.utcnow()
    today_start = datetime(now.year, now.month, now.day)
    if date_range == "today":
        return "today", today_start, 1
    if date_range == "7d":
        return "7d", today_start - timedelta(days=6), 7
    if date_range == "30d":
        return "30d", today_start - timedelta(days=29), 30
    return "14d", today_start - timedelta(days=13), 14


def _is_failed_status(status: Optional[str]) -> bool:
    if not status:
        return False
    return status.lower() in ("failed", "error")


@router.get("/summary", response_model=AnalyticsSummaryResponse)
def get_analytics_summary(
    organization_id: Optional[str] = Query(None),
    agent_id: Optional[str] = Query(None),
    date_range: str = Query("14d", alias="range"),
    db: Session = Depends(get_db),
):
    norm_range, start_dt, num_days = _resolve_window(date_range)
    now = datetime.utcnow()
    today_start = datetime(now.year, now.month, now.day)

    agent_q = db.query(Agent)
    if organization_id and organization_id != "all":
        agent_q = agent_q.filter(Agent.organization_id == organization_id)
    if agent_id and agent_id != "all":
        agent_q = agent_q.filter(Agent.id == agent_id)
    agents = agent_q.all()
    agent_map = {a.id: a for a in agents}

    conv_q = db.query(Conversation).filter(Conversation.created_at >= start_dt)
    if organization_id and organization_id != "all":
        conv_q = conv_q.filter(Conversation.organization_id == organization_id)
    if agent_id and agent_id != "all":
        conv_q = conv_q.filter(Conversation.agent_id == agent_id)
    conversations = conv_q.all()

    today_conv_q = db.query(Conversation).filter(Conversation.created_at >= today_start)
    if organization_id and organization_id != "all":
        today_conv_q = today_conv_q.filter(Conversation.organization_id == organization_id)
    if agent_id and agent_id != "all":
        today_conv_q = today_conv_q.filter(Conversation.agent_id == agent_id)
    calls_today = today_conv_q.count()

    tx_q = db.query(CreditTransaction).filter(
        CreditTransaction.tx_type == "consumption",
        CreditTransaction.created_at >= start_dt,
    )
    if organization_id and organization_id != "all":
        tx_q = tx_q.filter(CreditTransaction.organization_id == organization_id)
    if agent_id and agent_id != "all":
        tx_q = tx_q.filter(CreditTransaction.agent_id == agent_id)
    consumption_txs = tx_q.all()

    # Initialize buckets (hourly for today, daily for 7d, weekly for 14d/30d)
    buckets: dict[str, dict] = {}
    bucket_order: list[str] = []
    if norm_range == "today":
        for hour in range(0, 24, 4):
            key = f"{hour:02d}"
            bucket_order.append(key)
            buckets[key] = {
                "key": key,
                "label": f"{hour:02d}:00",
                "calls": 0,
                "duration_seconds": 0,
                "credits": 0.0,
            }
    elif norm_range == "7d":
        for offset in range(num_days):
            day_dt = start_dt + timedelta(days=offset)
            key = day_dt.strftime("%Y-%m-%d")
            bucket_order.append(key)
            buckets[key] = {
                "key": key,
                "label": day_dt.strftime("%b %d"),
                "calls": 0,
                "duration_seconds": 0,
                "credits": 0.0,
            }
    else:
        num_weeks = (num_days + 6) // 7
        for w_idx in range(num_weeks):
            w_start = start_dt + timedelta(days=w_idx * 7)
            w_end = min(start_dt + timedelta(days=num_days - 1), w_start + timedelta(days=6))
            key = f"w{w_idx}"
            label = (
                w_start.strftime("%b %d")
                if w_start.date() == w_end.date()
                else f"{w_start.strftime('%b %d')}–{w_end.strftime('%d' if w_start.month == w_end.month else '%b %d')}"
            )
            bucket_order.append(key)
            buckets[key] = {
                "key": key,
                "label": label,
                "calls": 0,
                "duration_seconds": 0,
                "credits": 0.0,
            }

    def _bucket_key(dt: datetime) -> str:
        if norm_range == "today":
            return f"{(dt.hour // 4) * 4:02d}"
        if norm_range == "7d":
            return dt.strftime("%Y-%m-%d")
        day_offset = max(0, (dt.date() - start_dt.date()).days)
        return f"w{day_offset // 7}"

    per_agent_stats: dict[str, dict] = defaultdict(
        lambda: {
            "calls": 0,
            "successful_calls": 0,
            "failed_calls": 0,
            "duration_seconds": 0,
            "requests": 0,
            "credits_used": 0.0,
            "last_activity": None,
        }
    )

    total_calls = 0
    successful_calls = 0
    failed_calls = 0
    total_duration = 0

    for c in conversations:
        dur = int(c.duration_seconds or 0)
        if dur <= 0 and c.started_at and c.ended_at:
            dur = max(0, int((c.ended_at - c.started_at).total_seconds()))
        is_failed = _is_failed_status(c.status)
        total_calls += 1
        total_duration += dur
        if is_failed:
            failed_calls += 1
        else:
            successful_calls += 1

        st = per_agent_stats[c.agent_id]
        st["calls"] += 1
        st["duration_seconds"] += dur
        st["requests"] += len(c.transcript) if isinstance(c.transcript, list) else 0
        if is_failed:
            st["failed_calls"] += 1
        else:
            st["successful_calls"] += 1
        if c.created_at and (st["last_activity"] is None or c.created_at > st["last_activity"]):
            st["last_activity"] = c.created_at

        if c.created_at:
            bk = _bucket_key(c.created_at)
            if bk in buckets:
                buckets[bk]["calls"] += 1
                buckets[bk]["duration_seconds"] += dur

    total_credits = 0.0
    for tx in consumption_txs:
        amt = float(tx.amount or 0.0)
        total_credits += amt
        per_agent_stats[tx.agent_id]["credits_used"] += amt
        if tx.created_at:
            bk = _bucket_key(tx.created_at)
            if bk in buckets:
                buckets[bk]["credits"] = round(buckets[bk]["credits"] + amt, 4)

    per_agent_rows: List[AgentAnalyticsRow] = []
    for a in agents:
        st = per_agent_stats[a.id]
        calls = st["calls"]
        dur = st["duration_seconds"]
        per_agent_rows.append(
            AgentAnalyticsRow(
                agent_id=a.id,
                agent_name=a.name,
                organization_id=a.organization_id,
                calls=calls,
                successful_calls=st["successful_calls"],
                failed_calls=st["failed_calls"],
                duration_seconds=dur,
                avg_duration_seconds=int(round(dur / calls)) if calls > 0 else 0,
                requests=st["requests"],
                credits_used=round(st["credits_used"], 4),
                last_activity=st["last_activity"],
            )
        )

    avg_dur = int(round(total_duration / total_calls)) if total_calls > 0 else 0
    return AnalyticsSummaryResponse(
        range=norm_range,
        total_calls=total_calls,
        calls_today=calls_today,
        successful_calls=successful_calls,
        failed_calls=failed_calls,
        total_duration_seconds=total_duration,
        avg_call_duration_seconds=avg_dur,
        total_credits_used=round(total_credits, 4),
        per_agent=per_agent_rows,
        timeseries=[AnalyticsPoint(**buckets[k]) for k in bucket_order],
    )
