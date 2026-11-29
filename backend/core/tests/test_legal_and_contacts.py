"""Contacts and legal documents are edited in the panel, not in code (2026-11-29)."""

from __future__ import annotations

import pytest
from rest_framework.test import APIClient

from accounts.models import User
from core.models import LegalDocument, PlatformSettings, StaffAuditLog

pytestmark = pytest.mark.django_db


def staff(role: str) -> APIClient:
    user = User.objects.create_user(phone=f"+99890900{len(role):04d}", role=role, first_name="S")
    c = APIClient()
    c.force_authenticate(user)
    return c


def test_contacts_come_from_settings() -> None:
    s = PlatformSettings.load()
    s.contact_phone = "+998901234567"
    s.contact_telegram = "https://t.me/zotdor_yangi"
    s.save()
    body = APIClient().get("/api/v1/config").json()
    assert body["contact_phone"] == "+998901234567"
    assert body["contact_telegram"] == "https://t.me/zotdor_yangi"
    assert "telegram_bot_url" in body


def test_seeded_documents_are_public_markdown_with_contact_placeholders() -> None:
    listing = APIClient().get("/api/v1/legal").json()
    assert [d["slug"] for d in listing] == ["terms", "privacy", "offer"]
    doc = APIClient().get("/api/v1/legal/terms").json()
    assert doc["title"] == "Foydalanish shartlari"
    assert doc["body"].startswith("## 1. Umumiy qoidalar")
    assert "{{telefon}}" in doc["body"] and "{{telegram}}" in doc["body"]
    assert APIClient().get("/api/v1/legal/nope").status_code == 404


def test_admin_edits_a_document_and_it_is_audited() -> None:
    admin = staff("admin")
    r = admin.patch("/api/panel/legal/privacy", {"body": "## Yangi\n\nMatn."}, format="json")
    assert r.status_code == 200, r.content
    assert LegalDocument.objects.get(slug="privacy").body == "## Yangi\n\nMatn."
    assert APIClient().get("/api/v1/legal/privacy").json()["body"] == "## Yangi\n\nMatn."
    assert StaffAuditLog.objects.filter(action="legal.update", target_id="privacy").exists()


def test_moderator_reads_but_cannot_edit_documents() -> None:
    moderator = staff("moderator")
    assert moderator.get("/api/panel/legal").status_code == 200
    r = moderator.patch("/api/panel/legal/terms", {"body": "x"}, format="json")
    assert r.status_code == 403


def test_contact_fields_are_validated_in_the_panel() -> None:
    admin = staff("admin")
    bad = admin.patch("/api/panel/settings", {"contact_phone": "12345"}, format="json")
    assert bad.status_code == 400
    bad = admin.patch("/api/panel/settings", {"contact_telegram": "https://evil.example"}, format="json")
    assert bad.status_code == 400
    ok = admin.patch(
        "/api/panel/settings",
        {"contact_phone": "+998901112233", "contact_telegram": "https://t.me/zotdor"},
        format="json",
    )
    assert ok.status_code == 200, ok.content
    # Empty = not shown anywhere (AGENTS.md: no invented contact data).
    assert admin.patch("/api/panel/settings", {"contact_phone": ""}, format="json").status_code == 200
