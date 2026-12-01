FROM python:3.13-alpine

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

RUN apk update && \
    apk add gcc build-base libffi-dev mariadb-dev curl ca-certificates

ADD https://astral.sh/uv/0.11.3/install.sh /uv-installer.sh
RUN UV_UNMANAGED_INSTALL=/usr/local/bin sh /uv-installer.sh && rm /uv-installer.sh

RUN uv pip install --system supervisor

ARG ENVIRONMENT=prod

COPY --link pyproject.toml uv.lock /app/
RUN if [ "$ENVIRONMENT" = "dev" ]; then \
        uv sync --frozen --no-install-project; \
    else \
        uv sync --frozen --no-install-project --no-dev; \
    fi

COPY . /app/
RUN uv pip install hatchling && \
    if [ "$ENVIRONMENT" = "dev" ]; then \
        uv sync --frozen --no-editable --no-build-isolation; \
    else \
        uv sync --frozen --no-editable --no-build-isolation --no-dev; \
    fi
# --no-dev
# COPY ./entrypoint.sh /app/entrypoint.sh

# ENV PYTHONPATH="$PYTHONPATH:/app/src"
ENV PATH="/app/.venv/bin:$PATH"

# Must match the host user that owns ./images so uploads aren't root-owned
ARG APP_UID=1000
ARG APP_GID=1000
RUN addgroup -g ${APP_GID} app && adduser -D -u ${APP_UID} -G app app
USER app

# ENTRYPOINT ["/app/entrypoint.sh"]

WORKDIR /app/src/app
CMD [ "uvicorn", "--factory", "main:create_app", "--host", "0.0.0.0", "--port", "8000" ]
# CMD ["sleep","infinity"]
