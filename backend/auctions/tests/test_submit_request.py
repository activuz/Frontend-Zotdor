"""Submit without waiting (D-14): the seller presses "Eʼlon qilish", the server submits later."""

from __future__ import annotations

import uuid
from datetime import timedelta
from typing import Any
from unittest.mock import patch

import pytest
import time_machine
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from auctions import services
from auctions.models import Auction, AuctionMedia, Status
from auctions.tests.test_auctions import draft_with_media, make_user, photo
from notifications.models import Notification

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _media_root(settings: Any, tmp_path: Any, load_reference_data: None) -> None:
    settings.MEDIA_ROOT = str(tmp_path)


@pytest.fixture
def seller() -> User:
    return make_user("+998901000011")


def client_for(user: User) -> APIClient:
    c = APIClient()
    c.force_authenticate(user)
    return c


def test_ready_draft_is_submitted_by_the_server(seller: User) -> None:
    a = draft_with_media(seller)
    services.request_submit(a.id, seller, photos=4, videos=1)
    assert services.try_requested_submit(a.id) == "submitted"
    a.refresh_from_db()
    assert a.status == Status.LIVE
    assert a.submit_requested_at is None
    assert Notification.objects.filter(user=seller, type="auction_published").exists()


def test_waits_for_video_processing(seller: User) -> None:
    a = draft_with_media(seller, video=False)
    video = AuctionMedia.objects.create(
        auction=a,
        capture_session=a.capture_sessions.get(),
        kind="video",
        status="processing",
        original_path="x",
    )
    services.request_submit(a.id, seller, photos=4, videos=1)
    assert services.try_requested_submit(a.id) == "waiting"
    assert Auction.objects.get(id=a.id).status == Status.DRAFT

    video.status = "ready"
    video.file_path = "v.mp4"
    video.save()
    assert services.try_requested_submit(a.id) == "submitted"
    assert Auction.objects.get(id=a.id).status == Status.LIVE


def test_waits_for_files_still_on_the_phone(seller: User) -> None:
    a = draft_with_media(seller, photos=3)
    services.request_submit(a.id, seller, photos=4, videos=1)
    assert services.try_requested_submit(a.id) == "waiting"

    session = services.open_capture_session(a.id, seller)
    services.add_media(a.id, seller, photo(999), "photo", session.id, {})
    assert services.try_requested_submit(a.id) == "submitted"
    assert Auction.objects.get(id=a.id).status == Status.LIVE


def test_request_expires_with_a_notification(seller: User) -> None:
    a = draft_with_media(seller, photos=3)
    services.request_submit(a.id, seller, photos=4, videos=1)
    with time_machine.travel(timezone.now() + timedelta(hours=25)):
        assert services.try_requested_submit(a.id) == "expired"
    a.refresh_from_db()
    assert a.status == Status.DRAFT
    assert a.submit_requested_at is None
    n = Notification.objects.get(user=seller, type="auction_submit_failed")
    assert n.link == f"/sell/{a.id}?step=media"


def test_failed_checks_reject_and_tell_the_seller(seller: User) -> None:
    a = draft_with_media(seller, description="Telefon: +998 90 123 45 67")
    services.request_submit(a.id, seller, photos=4, videos=1)
    assert services.try_requested_submit(a.id) == "submitted"
    a.refresh_from_db()
    assert a.status == Status.REJECTED
    n = Notification.objects.get(user=seller, type="auction_rejected")
    assert n.link == f"/sell/{a.id}?step=review"


def test_incomplete_draft_fails_with_a_notification(seller: User) -> None:
    a = draft_with_media(seller, asking_price=None)
    services.request_submit(a.id, seller, photos=4, videos=1)
    assert services.try_requested_submit(a.id) == "failed"
    assert Auction.objects.get(id=a.id).status == Status.DRAFT
    assert Notification.objects.filter(user=seller, type="auction_submit_failed").exists()


def test_tick_submits_requested_auctions(seller: User) -> None:
    a = draft_with_media(seller)
    services.request_submit(a.id, seller, photos=4, videos=1)
    counts = services.tick()
    assert counts["submitted"] == 1
    assert Auction.objects.get(id=a.id).status == Status.LIVE


def test_order_chosen_on_the_phone_is_applied_before_submit(seller: User) -> None:
    """The gallery order may name files by their phone id (client_id) before they arrived."""
    a = draft_with_media(seller, photos=4)
    photos = list(a.media.filter(kind="photo").order_by("position"))
    video = a.media.get(kind="video")
    # The last photo arrived from the phone as "phone-4": the seller made it the cover.
    photos[3].client_meta = {"client_id": "phone-4"}
    photos[3].save()
    order = ["phone-4", str(video.id), str(photos[0].id)]
    services.request_submit(a.id, seller, photos=4, videos=1, order=order)
    assert services.try_requested_submit(a.id) == "submitted"
    ranked = list(a.media.order_by("position").values_list("id", flat=True))
    assert ranked[:3] == [photos[3].id, video.id, photos[0].id]
    assert set(ranked[3:]) == {photos[1].id, photos[2].id}


def test_tick_survives_a_broken_requested_submit(seller: User) -> None:
    """One auction failing must not stop the others, nor the start/end of live auctions."""
    broken = draft_with_media(seller, seed=2)
    ok = draft_with_media(seller, seed=3)
    services.request_submit(broken.id, seller, photos=4, videos=1)
    services.request_submit(ok.id, seller, photos=4, videos=1)
    real = services.try_requested_submit

    def flaky(auction_id: uuid.UUID) -> str:
        if auction_id == broken.id:
            raise RuntimeError("boom")
        return real(auction_id)

    with patch.object(services, "try_requested_submit", flaky):
        counts = services.tick()
    assert counts["submitted"] == 1
    assert Auction.objects.get(id=ok.id).status == Status.LIVE


def test_submit_request_api(seller: User) -> None:
    a = draft_with_media(seller, photos=3)
    other = make_user("+998901000012")
    url = f"/api/v1/auctions/{a.id}/submit-request"

    assert client_for(other).post(url, {"photos": 4, "videos": 1}, format="json").status_code in (403, 404)

    r = client_for(seller).post(url, {"photos": 4, "videos": 1}, format="json")
    assert r.status_code == 202, r.content
    assert r.json()["owner"]["submit_requested_at"] is not None

    r = client_for(seller).delete(url)
    assert r.status_code == 200
    assert r.json()["owner"]["submit_requested_at"] is None


def test_create_draft_with_client_id_is_idempotent(seller: User) -> None:
    new_id = str(uuid.uuid4())
    c = client_for(seller)
    first = c.post("/api/v1/auctions", {"id": new_id, "asking_price": 1_000_000}, format="json")
    assert first.status_code == 201, first.content
    assert first.json()["id"] == new_id
    again = c.post("/api/v1/auctions", {"id": new_id}, format="json")
    assert again.status_code == 201
    assert Auction.objects.filter(id=new_id).count() == 1

    other = make_user("+998901000013")
    taken = client_for(other).post("/api/v1/auctions", {"id": new_id}, format="json")
    assert taken.status_code == 409
