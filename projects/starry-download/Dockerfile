FROM denoland/deno:bin-2.6.8 AS deno
FROM python:3.12-slim-bookworm

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1

RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home --uid 10001 downloader
COPY --from=deno /deno /usr/local/bin/deno
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY yt_dlp_plugins/ yt_dlp_plugins/
COPY server/ server/
# 建置時就確認各平台外掛與主程式能載入，避免把壞掉的映像部署上線。
RUN python -c "from server.app import create_app; create_app('x' * 32); \
from yt_dlp_plugins.extractor.dcard import DcardIE; \
from yt_dlp_plugins.extractor.ganjingworld import GanJingWorldIE; \
from yt_dlp_plugins.extractor.savevideo_redirects import SaveVideoShortRedirectIE; \
from yt_dlp_plugins.extractor.threads import ThreadsIE; \
from yt_dlp.extractor.lbry import LBRYIE; \
assert GanJingWorldIE.suitable('https://www.ganjingworld.com/video/1f7srq4ett0373aCVOuRtTA1h1i61c'); \
assert LBRYIE.suitable('https://odysee.com/@demo:1/video:2')"
USER downloader
EXPOSE 8080
# 下載工作存在記憶體裡，因此只能有一個 worker，靠多執行緒同時處理進度查詢與傳檔。
CMD ["gunicorn", "--bind", "0.0.0.0:8080", "--workers", "1", "--threads", "12", "--timeout", "180", "--graceful-timeout", "30", "server.app:main()"]
