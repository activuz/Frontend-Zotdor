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


# One video at a time on a worker (lock): two ffmpeg runs side by side do not fit in 512 MB.
@app.task(queue="media", lock="media-processing")
def process_video(media_id: str) -> None:
    item = AuctionMedia.objects.filter(id=media_id, status=AuctionMedia.MediaStatus.PROCESSING).first()
    if item is not None:
        media_store.process(item, PlatformSettings.load().video_max_s)
        services.submit_requested_after_media(item.auction_id)


@app.periodic(cron="*/5 * * * *")
@app.task(queue="default", queueing_lock="retry_stalled_jobs")
async def retry_stalled_jobs(timestamp: int) -> None:
    """A worker killed mid-job (e.g. out of memory) leaves the job "doing" for ever. Jobs of
    workers that stopped sending heartbeats are put back in the queue (procrastinate docs)."""
    for job in await app.job_manager.get_stalled_jobs():
        logger.warning("retrying stalled job %s (%s)", job.id, job.task_name)
        await app.job_manager.retry_job(job)


@app.task(queue="default")
def submit_when_ready(auction_id: str) -> None:
    """A seller pressed "Eʼlon qilish" before every file was in (D-14); see services."""
    outcome = services.try_requested_submit(uuid.UUID(auction_id))
    logger.info("requested submit %s: %s", auction_id, outcome)
