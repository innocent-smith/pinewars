# Pine Wars server: serves the prebuilt client from dist/ and runs rooms over WebSockets.
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3008
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
# Fails the build here, not in play, if the direct-line library doesn't suit this image.
RUN node -e "require('node-datachannel').cleanup()"
COPY shared ./shared
COPY server ./server
COPY dist ./dist
USER node
EXPOSE 3008
HEALTHCHECK --interval=30s --timeout=4s --retries=3 CMD wget -qO- http://127.0.0.1:3008/health || exit 1
CMD ["node", "server/index.js"]
