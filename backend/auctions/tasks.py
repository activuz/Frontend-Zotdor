import logging
import uuid

from procrastinate.contrib.django import app

from auctions import media as media_store
from auctions import services
from auctions.models import AuctionMedia
from core.models import PlatformSettings

logger = logging.getLogger(__name__)


@app.periodic(cron="* * * * *")
@app.task(queue="default", queueing_lock="auction_tick")
def auction_tick(timestamp: int) -> None:
    counts = services.tick()
    if any(counts.values()):
        logger.info("auction tick: %s", counts)


@app.task(queue="media")
def process_video(media_id: str) -> None:
    item = AuctionMedia.objects.filter(id=media_id, status=AuctionMedia.MediaStatus.PROCESSING).first()
    if item is not None:
        media_store.process(item, PlatformSettings.load().video_max_s)
        services.submit_requested_after_media(item.auction_id)


@app.task(queue="default")
def submit_when_ready(auction_id: str) -> None:
    """A seller pressed "Eʼlon qilish" before every file was in (D-14); see services."""
    outcome = services.try_requested_submit(uuid.UUID(auction_id))
    logger.info("requested submit %s: %s", auction_id, outcome)
