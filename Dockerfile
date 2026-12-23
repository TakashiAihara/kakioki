# syntax=docker/dockerfile:1

# Build stage: compile the server into a single binary so the runtime image
# carries no readable TypeScript source.
FROM oven/bun:1.3.13 AS build
WORKDIR /app

COPY package.json bun.lock ./
COPY apps/cli/package.json apps/cli/package.json
COPY apps/extension/package.json apps/extension/package.json
COPY apps/server/package.json apps/server/package.json
COPY packages/shared/package.json packages/shared/package.json
# --ignore-scripts: the root prepare hook (lefthook install) needs git, and the
# extension postinstall (wxt prepare) is irrelevant to the server image.
RUN bun install --frozen-lockfile --ignore-scripts

COPY packages/shared ./packages/shared
COPY apps/server ./apps/server

RUN bun run --filter @kakioki/server build

FROM oven/bun:1.3.13
WORKDIR /app

COPY --from=build /app/apps/server/kakioki-server ./kakioki-server

ENV NODE_ENV=production
ENV PORT=3000
ENV KAKIOKI_DATA_DIR=/data
VOLUME /data

EXPOSE 3000

CMD ["./kakioki-server"]
