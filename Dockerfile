FROM oven/bun:1.3.14-alpine AS build

WORKDIR /app

COPY package.json bun.lock tsconfig.base.json tsconfig.json ./
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY proxy/package.json proxy/tsconfig.json ./proxy/

RUN bun install --frozen-lockfile

COPY packages/shared/src ./packages/shared/src
COPY proxy/src ./proxy/src

RUN bun run build:shared && bun run --cwd proxy build
RUN bun install --frozen-lockfile --production

FROM node:22.22.0-alpine AS runtime

WORKDIR /app

ENV NODE_ENV=production

COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=build /app/packages/shared/dist ./packages/shared/dist
COPY --from=build /app/proxy/package.json ./proxy/package.json
COPY --from=build /app/proxy/dist ./proxy/dist

USER node

EXPOSE 8787

CMD ["node", "proxy/dist/index.js"]
