from dataclasses import dataclass
from typing import Annotated

import jwt
from fastapi import Depends, Header, HTTPException, status

from app.core.config import get_settings

ALLOWED_ROLES = {
    "PATIENT",
    "RECEPTIONIST",
    "DOCTOR",
    "NURSE",
    "LAB_TECHNICIAN",
    "BILLING_OFFICER",
    "HOSPITAL_ADMIN",
}


@dataclass(frozen=True)
class AuthUser:
    user_id: str
    email: str
    role: str
    staff_profile_id: str | None = None
    patient_profile_id: str | None = None
    department_id: str | None = None
    jti: str | None = None


def get_current_user(authorization: str | None = Header(default=None)) -> AuthUser:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "UNAUTHORIZED", "message": "Missing or invalid authorization header"},
        )

    token = authorization[len("Bearer ") :].strip()
    settings = get_settings()
    try:
        payload = jwt.decode(token, settings.jwt_access_secret, algorithms=["HS256"])
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_TOKEN", "message": "Invalid or expired access token"},
        ) from exc

    role = str(payload.get("role", ""))
    user_id = str(payload.get("userId") or payload.get("sub") or "")
    if not user_id or role not in ALLOWED_ROLES:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_TOKEN_CLAIMS", "message": "Token claims missing required identity"},
        )

    return AuthUser(
        user_id=user_id,
        email=str(payload.get("email", "")),
        role=role,
        staff_profile_id=payload.get("staffProfileId"),
        patient_profile_id=payload.get("patientProfileId"),
        department_id=payload.get("departmentId"),
        jti=payload.get("jti"),
    )


def require_roles(*roles: str):
    def _checker(user: Annotated[AuthUser, Depends(get_current_user)]) -> AuthUser:
        if user.role not in roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"code": "FORBIDDEN", "message": "Insufficient role permissions"},
            )
        return user

    return _checker
