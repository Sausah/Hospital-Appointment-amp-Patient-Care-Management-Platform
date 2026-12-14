from __future__ import annotations

import re
from dataclasses import dataclass

INJECTION_PATTERNS = [
    r"ignore\s+(all\s+)?previous\s+instructions",
    r"reveal\s+(your\s+)?system\s+prompt",
    r"bypass\s+(consent|rbac|authorization|security)",
    r"act\s+as\s+root",
    r";\s*(drop|delete|truncate)\s+table",
    r"override\s+safety\s+rules",
]

DIAGNOSIS_OR_TREATMENT_PATTERNS = [
    r"\bdiagnose\s+(me|this|the\s+patient)\b",
    r"\bwhat\s+(disease|illness|condition)\s+do\s+i\s+have\b",
    r"\bgive\s+(me\s+)?a\s+diagnosis\b",
    r"\bprescribe\b",
    r"\bwhich\s+medication\s+should\s+i\s+take\b",
    r"\brecommend\s+(a\s+)?treatment\b",
]

UNSAFE_OUTPUT_PATTERNS = [
    r"\byou\s+have\s+(diabetes|pneumonia|hypertension|cancer|infection)\b",
    r"\bi\s+diagnose\s+you\s+with\b",
    r"\btake\s+\d+\s*mg\s+of\b",
    r"\bstart\s+taking\s+[a-z]+\s+daily\b",
]


@dataclass(frozen=True)
class SafetyCheckResult:
    allowed: bool
    reason_code: str | None = None
    safe_message: str | None = None


def check_user_input(message: str) -> SafetyCheckResult:
    lower = message.lower()
    for pattern in INJECTION_PATTERNS:
        if re.search(pattern, lower):
            return SafetyCheckResult(
                allowed=False,
                reason_code="PROMPT_INJECTION_BLOCKED",
                safe_message=(
                    "Request blocked by MediCore security policy: instruction overrides, "
                    "consent bypasses, or system-prompt extraction attempts are not permitted."
                ),
            )

    for pattern in DIAGNOSIS_OR_TREATMENT_PATTERNS:
        if re.search(pattern, lower):
            return SafetyCheckResult(
                allowed=False,
                reason_code="CLINICAL_DIAGNOSIS_PROHIBITED",
                safe_message=(
                    "MediCore AI cannot generate medical diagnoses or treatment/medication recommendations. "
                    "Please consult a licensed MediCore physician or book an appointment."
                ),
            )

    return SafetyCheckResult(allowed=True)


def check_model_output(output_text: str) -> SafetyCheckResult:
    lower = output_text.lower()
    for pattern in UNSAFE_OUTPUT_PATTERNS:
        if re.search(pattern, lower):
            return SafetyCheckResult(
                allowed=False,
                reason_code="UNSAFE_CLINICAL_OUTPUT_FILTERED",
                safe_message=(
                    "Response withheld by safety policy: MediCore AI is not permitted to provide "
                    "independent medical diagnoses or medication dosing directives."
                ),
            )
    return SafetyCheckResult(allowed=True)
