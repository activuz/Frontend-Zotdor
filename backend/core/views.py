from __future__ import annotations

from datetime import timedelta
from typing import Any

from django.conf import settings
from django.db import DatabaseError, connection
from django.utils import timezone
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from core.errors import DomainError
from core.models import WorkerHeartbeat


class HealthView(APIView):
    """Liveness for monitoring: 503 if the database is unreachable."""

    permission_classes = [AllowAny]
    authentication_classes: list[type] = []

    @extend_schema(
        responses=inline_serializer(
            "Health",
            {
                "status": serializers.ChoiceField(["ok", "degraded", "down"]),
                "db": serializers.ChoiceField(["ok", "down"]),
                "worker": serializers.ChoiceField(["ok", "stale", "unknown"]),
            },
        )
    )
    def get(self, request: Request) -> Response:
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
        except DatabaseError:
            return Response({"status": "down", "db": "down", "worker": "unknown"}, status=503)

        beat = WorkerHeartbeat.objects.filter(id=1).values_list("beat_at", flat=True).first()
        if beat is None:
            worker = "unknown"
        elif timezone.now() - beat > timedelta(seconds=settings.WORKER_HEARTBEAT_STALE_SECONDS):
            worker = "stale"
        else:
            worker = "ok"
        overall = "ok" if worker == "ok" else "degraded"
        return Response({"status": overall, "db": "ok", "worker": worker})


class PublicConfigView(APIView):
    """Business limits the client needs to explain rules before submit (FR-03, BR-41)."""

    permission_classes = [AllowAny]

    @extend_schema(
        responses=inline_serializer(
            "PublicConfig",
            {
                "commission_rate_bp": serializers.IntegerField(),
                "cashback_pct": serializers.IntegerField(),
                "min_duration_min": serializers.IntegerField(),
                "max_duration_min": serializers.IntegerField(),
                "max_schedule_ahead_days": serializers.IntegerField(),
                "photos_min": serializers.IntegerField(),
                "photos_max": serializers.IntegerField(),
                "videos_min": serializers.IntegerField(),
                "videos_max": serializers.IntegerField(),
                "video_max_s": serializers.IntegerField(),
                "video_min_s": serializers.IntegerField(),
                "contact_phone": serializers.CharField(),
                "contact_telegram": serializers.CharField(),
                "telegram_bot_url": serializers.CharField(),
                "min_bid_pct": serializers.IntegerField(),
                "max_bid_pct": serializers.IntegerField(),
                "topup_min": serializers.IntegerField(),
                "topup_max": serializers.IntegerField(),
            },
        )
    )
    def get(self, request: Request) -> Response:
        from auctions.media import VIDEO_MIN_S
        from core.models import PlatformSettings

        s = PlatformSettings.load()
        return Response(
            {
                "commission_rate_bp": s.commission_rate_bp,
                "cashback_pct": s.cashback_pct,
                "min_duration_min": s.min_duration_min,
                "max_duration_min": s.max_duration_min,
                "max_schedule_ahead_days": s.max_schedule_ahead_days,
                "photos_min": s.photos_min,
                "photos_max": s.photos_max,
                "videos_min": s.videos_min,
                "videos_max": s.videos_max,
                "video_max_s": s.video_max_s,
                # Same limit the server enforces (auctions.media), so the phone can check first.
                "video_min_s": VIDEO_MIN_S,
                # Public contacts, edited in the panel; empty = do not show.
                "contact_phone": s.contact_phone,
                "contact_telegram": s.contact_telegram,
                "telegram_bot_url": (
                    f"https://t.me/{settings.TELEGRAM_BOT_USERNAME.lstrip('@')}"
                    if settings.TELEGRAM_BOT_USERNAME
                    else ""
                ),
                "min_bid_pct": s.min_bid_pct,
                "max_bid_pct": s.max_bid_pct,
                "topup_min": settings.TOPUP_MIN,
                "topup_max": settings.TOPUP_MAX,
            }
        )


class LegalDocumentSerializer(serializers.Serializer[Any]):
    slug = serializers.CharField()
    title = serializers.CharField()
    description = serializers.CharField()
    body = serializers.CharField(help_text="Markdown; {{telefon}} and {{telegram}} come from /config")
    updated_at = serializers.DateTimeField()


class LegalListView(APIView):
    """Terms, privacy, offer (FR-17), in display order. Edited in the panel."""

    permission_classes = [AllowAny]

    @extend_schema(responses=LegalDocumentSerializer(many=True))
    def get(self, request: Request) -> Response:
        from core.models import LegalDocument

        return Response(LegalDocumentSerializer(LegalDocument.objects.all(), many=True).data)


class LegalDetailView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(responses=LegalDocumentSerializer)
    def get(self, request: Request, slug: str) -> Response:
        from core.models import LegalDocument

        doc = LegalDocument.objects.filter(slug=slug).first()
        if doc is None:
            raise DomainError("not_found", "Hujjat topilmadi.", 404)
        return Response(LegalDocumentSerializer(doc).data)
