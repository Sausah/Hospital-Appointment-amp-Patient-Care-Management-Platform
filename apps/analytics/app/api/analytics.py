from typing import Annotated

from fastapi import APIRouter, Depends

from app.analytics.service import (
    build_operational_overview,
    compute_appointment_kpis,
    compute_billing_kpis,
    compute_lab_turnaround_kpis,
)
from app.core.auth import AuthUser, require_roles
from app.db.repository import AnalyticsRepository, get_repository

router = APIRouter(prefix="/api/v1/analytics", tags=["Analytics"])

OverviewUser = Annotated[
    AuthUser,
    Depends(require_roles("HOSPITAL_ADMIN", "DOCTOR", "NURSE", "RECEPTIONIST", "LAB_TECHNICIAN", "BILLING_OFFICER")),
]
ApptUser = Annotated[AuthUser, Depends(require_roles("HOSPITAL_ADMIN", "RECEPTIONIST", "DOCTOR"))]
LabUser = Annotated[AuthUser, Depends(require_roles("HOSPITAL_ADMIN", "LAB_TECHNICIAN"))]
BillingUser = Annotated[AuthUser, Depends(require_roles("HOSPITAL_ADMIN", "BILLING_OFFICER"))]
RepoDep = Annotated[AnalyticsRepository, Depends(get_repository)]


@router.get("/overview")
def analytics_overview(user: OverviewUser, repo: RepoDep):
    data = build_operational_overview(repo, user.role, user.department_id, user.staff_profile_id)
    return {"success": True, "data": data}


@router.get("/appointments")
def analytics_appointments(user: ApptUser, repo: RepoDep):
    doctor_id = user.staff_profile_id if user.role == "DOCTOR" else None
    rows = repo.fetch_appointments(doctor_id=doctor_id)
    return {"success": True, "data": compute_appointment_kpis(rows)}


@router.get("/lab-turnaround")
def analytics_lab_turnaround(_user: LabUser, repo: RepoDep):
    return {"success": True, "data": compute_lab_turnaround_kpis(repo.fetch_lab_orders())}


@router.get("/billing-aging")
def analytics_billing_aging(_user: BillingUser, repo: RepoDep):
    return {"success": True, "data": compute_billing_kpis(repo.fetch_invoices())}
