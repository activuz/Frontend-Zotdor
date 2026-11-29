from __future__ import annotations

from django.db import models


class StaffAuditLog(models.Model):
    id = models.BigAutoField(primary_key=True)
    actor = models.ForeignKey("accounts.User", on_delete=models.PROTECT, related_name="+")
    action = models.CharField(max_length=60)
    target_type = models.CharField(max_length=30)
    target_id = models.CharField(max_length=64)
    before = models.JSONField(default=dict, blank=True)
    after = models.JSONField(default=dict, blank=True)
    ip = models.GenericIPAddressField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = "staff_audit_log"

    def __str__(self) -> str:
        return f"{self.action} {self.target_type}:{self.target_id}"


class PlatformSettings(models.Model):
    """Single-row business settings (docs/DATABASE.md "platform_settings"), edited by admins.

    Values are copied onto auctions when they are published, so a change never affects
    auctions that are already running.
    """

    id = models.PositiveSmallIntegerField(primary_key=True, default=1)
    commission_rate_bp = models.PositiveSmallIntegerField(default=20, help_text="20 = 0.2%")
    signup_bonus = models.PositiveIntegerField(default=50_000)
    bonus_ttl_days = models.PositiveSmallIntegerField(default=90)
    cashback_pct = models.PositiveSmallIntegerField(
        default=5, help_text="Share of the charged commission returned to the seller as bonus, %"
    )
    min_bid_pct = models.PositiveSmallIntegerField(default=50)
    max_bid_pct = models.PositiveSmallIntegerField(default=300)
    min_duration_min = models.PositiveSmallIntegerField(default=10)
    max_duration_min = models.PositiveSmallIntegerField(default=720)
    max_schedule_ahead_days = models.PositiveSmallIntegerField(default=7)
    decision_window_h = models.PositiveSmallIntegerField(default=48)
    early_accept_min_minutes = models.PositiveSmallIntegerField(default=10)
    claim_window_days = models.PositiveSmallIntegerField(default=7)
    rating_window_days = models.PositiveSmallIntegerField(default=14)
    photos_min = models.PositiveSmallIntegerField(default=4)
    photos_max = models.PositiveSmallIntegerField(default=10)
    videos_min = models.PositiveSmallIntegerField(default=1)
    videos_max = models.PositiveSmallIntegerField(default=2)
    video_max_s = models.PositiveSmallIntegerField(default=30)
    # Public contacts (landing, site, legal texts via {{telefon}} / {{telegram}}). Real values
    # given by the owner; empty = not shown anywhere (AGENTS.md: no invented contact data).
    contact_phone = models.CharField(max_length=13, blank=True, default="+998938848910")
    contact_telegram = models.CharField(
        max_length=200, blank=True, default="https://t.me/zotdor_chorva_bozor"
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "platform_settings"
        constraints = [models.CheckConstraint(condition=models.Q(id=1), name="platform_settings_single_row")]

    def __str__(self) -> str:
        return "Platform settings"

    @classmethod
    def load(cls) -> PlatformSettings:
        obj, _ = cls.objects.get_or_create(id=1)
        return obj


class LegalDocument(models.Model):
    """Terms, privacy policy and offer (FR-17) as Markdown, edited by admins in the panel.

    `{{telefon}}` and `{{telegram}}` in the text are filled from PlatformSettings when shown,
    so a contact changes in one place.
    """

    class Slug(models.TextChoices):
        TERMS = "terms", "Foydalanish shartlari"
        PRIVACY = "privacy", "Maxfiylik siyosati"
        OFFER = "offer", "Ommaviy oferta"

    slug = models.CharField(max_length=20, choices=Slug.choices, primary_key=True)
    position = models.PositiveSmallIntegerField(default=0)
    title = models.CharField(max_length=120)
    description = models.CharField(
        max_length=300, blank=True, help_text="Qidiruv tizimlari uchun qisqa tavsif"
    )
    body = models.TextField(help_text="Markdown")
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(
        "accounts.User", on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )

    class Meta:
        db_table = "legal_documents"
        ordering = ["position"]

    def __str__(self) -> str:
        return self.title


class WorkerHeartbeat(models.Model):
    """Single row updated by the periodic worker task; read by /api/health."""

    id = models.PositiveSmallIntegerField(primary_key=True, default=1)
    beat_at = models.DateTimeField()

    def __str__(self) -> str:
        return f"worker heartbeat at {self.beat_at.isoformat()}"
