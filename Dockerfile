FROM node:26-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM dependencies AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:26-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
RUN addgroup -S cueflow && adduser -S cueflow -G cueflow
COPY --from=build --chown=cueflow:cueflow /app/.next/standalone ./
COPY --from=build --chown=cueflow:cueflow /app/.next/static ./.next/static
COPY --from=build --chown=cueflow:cueflow /app/public ./public
USER cueflow
EXPOSE 3000
CMD ["node", "server.js"]

FROM dependencies AS setup
COPY lib ./lib
COPY scripts ./scripts
COPY tsconfig.json ./
CMD ["npm", "run", "db:init"]
