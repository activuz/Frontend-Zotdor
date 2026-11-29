"""Seed the legal documents (FR-17) from the text that was in frontend/src/features/legal/content.ts
(2026-11-25, written from docs/PRD.md and to be reviewed by a lawyer). From now on they are edited
in the panel; the contact line uses {{telegram}} / {{telefon}} from PlatformSettings."""

import json
from pathlib import Path

from django.db import migrations

SEED = Path(__file__).resolve().parent.parent / "fixtures" / "legal_seed.json"


def seed(apps, schema_editor):  # type: ignore[no-untyped-def]
    LegalDocument = apps.get_model("core", "LegalDocument")
    data = json.loads(SEED.read_text(encoding="utf-8"))
    for position, slug in enumerate(data["order"]):
        doc = data["docs"][slug]
        LegalDocument.objects.get_or_create(
            slug=slug,
            defaults={
                "position": position,
                "title": doc["title"],
                "description": doc["description"],
                "body": doc["body"],
            },
        )


class Migration(migrations.Migration):
    dependencies = [("core", "0005_contacts_and_legal")]

    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
