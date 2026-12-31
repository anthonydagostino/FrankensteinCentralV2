# What Spotify's player needs around it. The player needs glibc 2.38, newer than Ubuntu 22.04 has, so it runs in here
# instead of asking for a system upgrade. It is mounted, never copied in: Spotify does not allow copies to be passed on.
FROM ubuntu:24.04
RUN apt-get update -q && apt-get install -y -q --no-install-recommends ca-certificates libatomic1 libpulse0 && rm -rf /var/lib/apt/lists/*
ENV HOME=/tmp XDG_DATA_HOME=/data XDG_CACHE_HOME=/cache
ENTRYPOINT ["/player/soloist"]
