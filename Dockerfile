# The app, with a Chromium to read web pages with. Start it with
# "docker compose up -d", see README.md.

FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# There is no lock file in this repository, so this is not "npm ci".
COPY package.json ./
RUN npm install --no-audit --no-fund

COPY . .

# Next.js fixes the names that the app opens under while it builds.
ARG ALLOWED_HOSTS=
ENV ALLOWED_HOSTS=$ALLOWED_HOSTS
RUN npm run build && rm -rf .next/cache && npm prune --omit=dev --no-audit --no-fund


FROM node:24-bookworm-slim
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends chromium \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    WEB_BROWSER_PATH=/usr/bin/chromium

COPY --from=build /app ./

# Not root.
USER node
EXPOSE 3000

# Inside the container only. docker-compose.yml says who can reach it.
CMD ["node_modules/.bin/next", "start", "-H", "0.0.0.0"]
