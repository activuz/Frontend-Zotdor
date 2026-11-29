"""Video processing must fit a small worker (Render starter: 512 MB) and recover from a crash."""

from __future__ import annotations

import io
import subprocess
from collections.abc import Callable
from datetime import timedelta
from pathlib import Path
from typing import Any
from unittest.mock import patch

import pytest
from django.utils import timezone

from accounts.models import User
from auctions import media, services, storage
from auctions import tasks as auction_tasks
from auctions.models import AuctionMedia
from auctions.tests.test_auctions import draft_with_media, make_user

pytestmark = pytest.mark.django_db

Runner = Callable[[list[str], int], "subprocess.CompletedProcess[bytes]"]


@pytest.fixture(autouse=True)
def _media_root(settings: Any, tmp_path: Any, load_reference_data: None) -> None:
    settings.MEDIA_ROOT = str(tmp_path)


@pytest.fixture
def seller() -> User:
    return make_user("+998901000021")


def _fake_run(calls: list[list[str]], width: int, height: int) -> Runner:
    probe = (
        '{"format": {"duration": "5.0"}, "streams": [{"codec_type": "video", '
        f'"width": {width}, "height": {height}}}]}}'
    ).encode()

    def run(cmd: list[str], timeout: int) -> subprocess.CompletedProcess[bytes]:
        calls.append(cmd)
        if "-print_format" in cmd:
            return subprocess.CompletedProcess(cmd, 0, probe, b"")
        Path(cmd[-1]).write_bytes(b"x")
        return subprocess.CompletedProcess(cmd, 0, b"", b"")

    return run


def test_ffmpeg_is_limited_to_few_threads_and_size(seller: User, tmp_path: Path) -> None:
    a = draft_with_media(seller, video=False)
    item = AuctionMedia.objects.create(
        auction=a,
        capture_session=a.capture_sessions.get(),
        kind="video",
        status="processing",
        original_path="x",
    )
    calls: list[list[str]] = []
    source = tmp_path / "in.webm"
    source.write_bytes(b"x")
    with patch.object(media, "_run", _fake_run(calls, 1080, 1920)):
        media.process_video(item, 30, source, tmp_path)
    encode = next(c for c in calls if "libx264" in c)
    # Decoder and encoder threads are capped; x264's lookahead (frame buffers) is small.
    assert encode.count("-threads") == 2
    assert all(encode[i + 1] in ("1", "2") for i, v in enumerate(encode) if v == "-threads")
    assert "rc-lookahead=10" in encode[encode.index("-x264-params") + 1]
    # The longer side is capped, so an upright phone video is not kept at 1080x1920.
    scale = encode[encode.index("-vf") + 1]
    assert "gt(iw,ih)" in scale and "1280" in scale
    assert item.status == "ready"


def test_original_is_streamed_to_disk_not_read_into_memory(settings: Any) -> None:
    settings.STORAGE_BACKEND = "nhost"
    settings.NHOST_STORAGE_URL = "https://example.storage.nhost.run"
    payload = b"v" * (3 * 1024 * 1024 + 17)

    class FakeResponse(io.BytesIO):
        def __enter__(self) -> FakeResponse:
            return self

        def __exit__(self, *args: object) -> None:
            self.close()

        def read(self, size: int | None = -1) -> bytes:
            # A whole-file read (no size) is what used to fill the memory.
            assert size not in (None, -1), "the download must be read in chunks"
            return super().read(size)

    with (
        patch("urllib.request.urlopen", lambda *a, **k: FakeResponse(payload)),
        storage.local_copy(f"{storage.NHOST_PREFIX}abc") as path,
    ):
        assert path.read_bytes() == payload


def test_videos_are_processed_one_at_a_time() -> None:
    assert auction_tasks.process_video.lock == "media-processing"


def test_stuck_processing_media_fails_after_half_an_hour(seller: User) -> None:
    a = draft_with_media(seller, video=False)
    session = a.capture_sessions.get()
    old = AuctionMedia.objects.create(
        auction=a, capture_session=session, kind="video", status="processing", original_path="x"
    )
    fresh = AuctionMedia.objects.create(
        auction=a, capture_session=session, kind="video", status="processing", original_path="y"
    )
    AuctionMedia.objects.filter(id=old.id).update(received_at=timezone.now() - timedelta(minutes=31))

    counts = services.tick()

    old.refresh_from_db()
    fresh.refresh_from_db()
    assert counts["media_failed"] == 1
    assert old.status == "failed" and "qaytadan" in old.error
    assert fresh.status == "processing"
