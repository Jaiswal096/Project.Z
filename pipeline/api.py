from __future__ import annotations

import asyncio
import logging
import sys
import tempfile
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import asdict
from pathlib import Path
from typing import Any

import uvicorn
from fastapi import BackgroundTasks, FastAPI, HTTPException
from pydantic import BaseModel, Field

PIPELINE_DIR = Path(__file__).resolve().parent
REPO_ROOT = PIPELINE_DIR.parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

from async_ingest import VALID_SOURCES, run_async_ingestion
from backtest import generate_sample_crm_csv, run_backtest
from db import get_session, init_db
from engine import run_engine
from resolver import EntityResolver, deduplicate_database

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("pipeline_api")

_refresh_lock = asyncio.Lock()
_last_refresh_status: dict[str, Any] = {"state": "idle", "last_run": None}


@asynccontextmanager
async def _lifespan(_app: FastAPI) -> AsyncIterator[None]:
    init_db()
    logger.info("Warm FastAPI worker ready (numpy + scikit-learn + SQLAlchemy hot in RAM).")
    yield


app = FastAPI(
    title="SignalLedger Warm Intelligence Worker",
    version="0.1.0",
    lifespan=_lifespan,
)


class BacktestRequest(BaseModel):
    useSample: bool = False
    csvText: str | None = None
    minLeadDays: int = Field(default=15, ge=1, le=90)
    maxLeadDays: int = Field(default=180, ge=30, le=365)
    persist: bool = False


class RefreshRequest(BaseModel):
    sources: list[str] = Field(default_factory=lambda: list(VALID_SOURCES))
    limit: int = Field(default=60, ge=5, le=200)
    daysBack: int = Field(default=90, ge=7, le=365)
    runSynthesis: bool = True


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "revenue-intel-worker",
        "refresh": _last_refresh_status,
    }


@app.post("/backtest")
def execute_warm_backtest(req: BacktestRequest) -> dict[str, Any]:
    if req.minLeadDays >= req.maxLeadDays:
        raise HTTPException(status_code=400, detail="minLeadDays must be strictly less than maxLeadDays.")

    t0 = time.perf_counter()
    sample_path = REPO_ROOT / "data" / "sample_crm_deals.csv"

    try:
        if req.useSample:
            if not sample_path.exists():
                generate_sample_crm_csv(sample_path)
            result = run_backtest(
                csv_path=sample_path,
                min_lead_days=req.minLeadDays,
                max_lead_days=req.maxLeadDays,
                persist_deals=req.persist,
            )
            mode = "sample"
        elif req.csvText and req.csvText.strip():
            with tempfile.TemporaryDirectory(prefix="revintel-warm-") as tmp_dir:
                tmp_csv = Path(tmp_dir) / "uploaded.csv"
                tmp_csv.write_text(req.csvText, encoding="utf-8")
                result = run_backtest(
                    csv_path=tmp_csv,
                    min_lead_days=req.minLeadDays,
                    max_lead_days=req.maxLeadDays,
                    persist_deals=req.persist,
                )
            mode = "upload"
        else:
            raise HTTPException(status_code=400, detail="Provide either useSample=true or non-empty csvText.")

        worker_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return {
            "mode": mode,
            "result": asdict(result),
            "meta": {
                "executionMode": "fastapi-warm-worker",
                "workerLatencyMs": worker_ms,
            },
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Warm backtest failed")
        raise HTTPException(status_code=500, detail=f"Backtest execution failed: {exc}") from exc


async def _background_refresh(req: RefreshRequest) -> None:
    global _last_refresh_status
    async with _refresh_lock:
        _last_refresh_status = {"state": "running", "started_at": time.time()}
        try:
            ingest_summary = await run_async_ingestion(
                sources=req.sources,
                limit=req.limit,
                days_back=req.daysBack,
            )

            def _dedupe_and_synthesize() -> dict[str, Any]:
                with get_session() as session:
                    dedupe = deduplicate_database(session, EntityResolver(use_llm=False), dry_run=False)
                eng = run_engine(mode="auto", max_companies=200) if req.runSynthesis else None
                return {
                    "merges_applied": dedupe.merges_applied,
                    "windows_created": eng.windows_created if eng else 0,
                }

            post = await asyncio.to_thread(_dedupe_and_synthesize)
            _last_refresh_status = {
                "state": "completed",
                "finished_at": time.time(),
                "ingest": ingest_summary,
                "post": post,
            }
        except Exception as exc:
            logger.exception("Background pipeline refresh failed")
            _last_refresh_status = {"state": "failed", "error": str(exc)}


@app.post("/pipeline/refresh")
async def trigger_refresh(req: RefreshRequest, background_tasks: BackgroundTasks) -> dict[str, Any]:
    invalid = [s for s in req.sources if s not in VALID_SOURCES]
    if invalid:
        raise HTTPException(status_code=400, detail=f"Invalid sources: {invalid}")
    if _refresh_lock.locked():
        return {"accepted": False, "message": "Refresh already in progress.", "status": _last_refresh_status}

    background_tasks.add_task(_background_refresh, req)
    return {"accepted": True, "message": "Async pipeline refresh started in background."}


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8001, log_level="info")
