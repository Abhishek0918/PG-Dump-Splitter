from __future__ import annotations

from dataclasses import asdict, dataclass, field
from enum import Enum
from typing import Any


class AuditSeverity(str, Enum):
    CRITICAL = "critical"
    WARNING = "warning"
    OPTIMIZATION = "optimization"


class AuditCategory(str, Enum):
    INTEGRITY = "integrity"
    PERFORMANCE = "performance"
    SECURITY = "security"
    STANDARDS = "standards"


@dataclass(slots=True)
class AuditIssue:
    id: str
    rule_id: str
    severity: AuditSeverity
    category: AuditCategory
    title: str
    description: str
    object_id: str
    object_name: str
    object_type: str
    schema: str | None
    remediation: str
    details: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["severity"] = self.severity.value
        d["category"] = self.category.value
        return d


@dataclass(slots=True)
class AuditSummary:
    score: int
    grade: str
    total_issues: int
    critical_count: int
    warning_count: int
    optimization_count: int
    passed_checks: int
    total_checks: int

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(slots=True)
class AuditReport:
    job_id: str
    summary: AuditSummary
    issues: list[AuditIssue] = field(default_factory=list)
    passed_rules: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "job_id": self.job_id,
            "summary": self.summary.to_dict(),
            "issues": [i.to_dict() for i in self.issues],
            "passed_rules": self.passed_rules,
        }