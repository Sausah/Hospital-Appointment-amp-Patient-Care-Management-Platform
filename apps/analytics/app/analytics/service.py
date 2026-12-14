from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

import pandas as pd

from app.db.repository import AnalyticsRepository


def compute_appointment_kpis(rows: list[dict[str, Any]]) -> dict[str, Any]:
    if not rows:
        return {"totalAppointments": 0, "noShowRatePct": 0.0, "completionRatePct": 0.0, "byDepartment": []}

    df = pd.DataFrame(rows)
    total = len(df)
    no_shows = int((df["status"] == "NO_SHOW").sum())
    completed = int((df["status"] == "COMPLETED").sum())

    by_dept = (
        df.groupby("department_name", as_index=False)
        .agg(total=("id", "count"), completed=("status", lambda s: int((s == "COMPLETED").sum())))
        .to_dict(orient="records")
    )

    return {
        "totalAppointments": total,
        "noShowRatePct": round((no_shows / total) * 100, 2),
        "completionRatePct": round((completed / total) * 100, 2),
        "byDepartment": by_dept,
    }


def compute_lab_turnaround_kpis(rows: list[dict[str, Any]]) -> dict[str, Any]:
    if not rows:
        return {"totalOrders": 0, "verifiedCount": 0, "pendingCount": 0, "avgTurnaroundMinutes": 0.0}

    df = pd.DataFrame(rows)
    total = len(df)
    verified_df = df[df["status"] == "VERIFIED"].copy()
    pending = int((~df["status"].isin(["VERIFIED", "CANCELLED"])).sum())

    avg_minutes = 0.0
    if not verified_df.empty and verified_df["verified_at"].notna().any():
        created = pd.to_datetime(verified_df["created_at"], utc=True)
        verified = pd.to_datetime(verified_df["verified_at"], utc=True)
        diffs = (verified - created).dt.total_seconds() / 60.0
        avg_minutes = round(float(diffs.dropna().mean()), 2)

    return {
        "totalOrders": total,
        "verifiedCount": len(verified_df),
        "pendingCount": pending,
        "avgTurnaroundMinutes": avg_minutes,
    }


def compute_billing_kpis(rows: list[dict[str, Any]]) -> dict[str, Any]:
    if not rows:
        return {
            "totalInvoices": 0,
            "totalBilledCents": 0,
            "outstandingCents": 0,
            "collectionRatePct": 0.0,
            "agingBucketsCents": {"0_30_days": 0, "31_plus_days": 0},
        }

    df = pd.DataFrame(rows)
    active = df[df["status"] != "VOID"].copy()
    if active.empty:
        return {
            "totalInvoices": len(df),
            "totalBilledCents": 0,
            "outstandingCents": 0,
            "collectionRatePct": 0.0,
            "agingBucketsCents": {"0_30_days": 0, "31_plus_days": 0},
        }

    total_billed = int(active["total_cents"].sum())
    outstanding = int(active["balance_due_cents"].sum())
    collected = total_billed - outstanding
    rate = round((collected / total_billed) * 100, 2) if total_billed > 0 else 0.0

    issued = pd.to_datetime(active["issued_at"], utc=True)
    age_days = (pd.Timestamp(datetime.now(UTC)) - issued).dt.days
    bucket_0_30 = int(active.loc[age_days <= 30, "balance_due_cents"].sum())
    bucket_31_plus = int(active.loc[age_days > 30, "balance_due_cents"].sum())

    return {
        "totalInvoices": len(active),
        "totalBilledCents": total_billed,
        "outstandingCents": outstanding,
        "collectionRatePct": rate,
        "agingBucketsCents": {"0_30_days": bucket_0_30, "31_plus_days": bucket_31_plus},
    }


def build_operational_overview(
    repo: AnalyticsRepository, role: str, department_id: str | None, staff_profile_id: str | None
) -> dict[str, Any]:
    doctor_filter = staff_profile_id if role == "DOCTOR" else None
    dept_filter = department_id if role in {"DOCTOR", "NURSE"} else None
    appts = compute_appointment_kpis(repo.fetch_appointments(dept_filter, doctor_filter))
    labs = compute_lab_turnaround_kpis(repo.fetch_lab_orders()) if role in {"HOSPITAL_ADMIN", "LAB_TECHNICIAN"} else None
    billing = compute_billing_kpis(repo.fetch_invoices()) if role in {"HOSPITAL_ADMIN", "BILLING_OFFICER"} else None
    return {
        "roleScope": role,
        "diagnosticGenerationAllowed": False,
        "appointments": appts,
        "laboratory": labs,
        "billing": billing,
    }
