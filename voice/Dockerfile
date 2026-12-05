# Build from the repository root: docker build -f voice/Dockerfile .
FROM node:26-slim
WORKDIR /app
COPY voice/package.json voice/package-lock.json voice/
RUN cd voice && npm ci --omit=dev
COPY voice/*.ts voice/
COPY web/lib web/lib
# web/lib/schema.ts needs zod; it is installed with the voice packages.
RUN ln -s /app/voice/node_modules /app/web/node_modules
WORKDIR /app/voice
CMD ["node", "server.ts"]
