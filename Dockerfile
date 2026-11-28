# Janani web prototype — pure React + Vite, no API keys needed.
# docker compose up --build  →  http://localhost:8080

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
# Stub out other workspaces so npm ci doesn't fail on missing packages
RUN mkdir -p apps/mobile apps/backend && \
    echo '{"name":"@matrivani/mobile","version":"0.0.0"}' > apps/mobile/package.json && \
    echo '{"name":"@matrivani/backend","version":"0.0.0"}' > apps/backend/package.json
RUN npm ci --workspace @janani/web --include-workspace-root
COPY apps/web apps/web
RUN npm run build -w @janani/web

FROM nginx:1.27-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
