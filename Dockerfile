# syntax=docker/dockerfile:1

# The MusicBrainz Picard version whose engine Discern runs (a commit of metabrainz/picard).
ARG PICARD_REF=2a78247066ced90019fee1d26d99f099d280a934

# ---- web UI ----
FROM node:22-bookworm-slim AS ui
WORKDIR /ui
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-fund --no-audit
COPY frontend/ ./
RUN npm run build

# ---- Picard's source, with its C speed-up for string similarity built ----
FROM python:3.13-slim AS picard
ARG PICARD_REF
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev \
    && rm -rf /var/lib/apt/lists/*
ADD https://github.com/metabrainz/picard/archive/${PICARD_REF}.tar.gz /tmp/picard.tar.gz
RUN mkdir /src && tar -xzf /tmp/picard.tar.gz -C /src --strip-components=1 \
    && cd /src && gcc -shared -fPIC -O2 $(python3-config --includes) \
        -o picard/util/_astrcmp$(python3-config --extension-suffix) picard/util/_astrcmp.c \
    && mkdir /opt/picard && cp -r picard /opt/picard/ && cp COPYING.txt /opt/picard/

# ---- the GL dispatch libraries Qt's GUI module links to ----
# Discern never draws anything, but QtGui won't load without libGL/libEGL. Debian's packages
# would also pull in Mesa and LLVM (~180 MB), so only the small dispatch libraries are kept.
FROM python:3.13-slim AS gl
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libegl1 \
    && mkdir /glvnd && cp -a /usr/lib/*-linux-gnu/libGL.so.1* /usr/lib/*-linux-gnu/libEGL.so.1* \
        /usr/lib/*-linux-gnu/libGLX.so.0* /usr/lib/*-linux-gnu/libGLdispatch.so.0* /glvnd/

# ---- runtime ----
FROM python:3.13-slim
ARG PICARD_REF
# fpcalc for AcoustID scanning; libdiscid for disc IDs; the rest are libraries Qt loads
# even without a display.
RUN apt-get update && apt-get install -y --no-install-recommends \
        libchromaprint-tools libdiscid0 tini \
        libglib2.0-0 libdbus-1-3 libfontconfig1 libfreetype6 libxkbcommon0 libx11-6 libgssapi-krb5-2 \
    && rm -rf /var/lib/apt/lists/*
COPY --from=gl /glvnd /usr/local/lib/glvnd
RUN echo /usr/local/lib/glvnd > /etc/ld.so.conf.d/glvnd.conf && ldconfig

WORKDIR /app
COPY backend/requirements.txt docker/slim-qt.sh ./
RUN pip install --no-cache-dir -r requirements.txt && ./slim-qt.sh && rm slim-qt.sh

COPY --from=picard /opt/picard /opt/picard
COPY backend/discern ./discern
COPY --from=ui /ui/dist ./ui
COPY docker/entrypoint.sh /entrypoint.sh

ENV PYTHONPATH=/opt/picard:/app \
    PYTHONUNBUFFERED=1 \
    DISCERN_MUSIC_DIRS=/music \
    DISCERN_CONFIG_DIR=/config \
    DISCERN_STATIC_DIR=/app/ui \
    DISCERN_PORT=8080 \
    HOME=/config \
    QT_QPA_PLATFORM=offscreen \
    PICARD_REF=${PICARD_REF}

EXPOSE 8080
VOLUME ["/config"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
    CMD python -c "import os,urllib.request; urllib.request.urlopen('http://127.0.0.1:%s/api/health' % os.environ.get('DISCERN_PORT','8080'), timeout=4)"
ENTRYPOINT ["/usr/bin/tini", "--", "/entrypoint.sh"]
CMD ["python", "-m", "discern"]
