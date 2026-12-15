# Debian bookworm-slim already includes libseccomp2. The guest refuses to
# accept Python input until the kernel has loaded its filter.
FROM python:3.12-slim-bookworm
WORKDIR /arena
COPY config.py creature.py evolvable.py food.py combat.py world.py ./
COPY online/runner/ ./online/runner/
USER 65534:65534
EXPOSE 8080
CMD ["python", "-B", "-m", "online.runner.server"]
