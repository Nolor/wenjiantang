FROM node:22-alpine
WORKDIR /app
COPY shared ./shared
COPY server ./server
COPY client ./client
RUN mkdir -p /app/data
ENV PORT=3210 WJT_DB=/app/data/db.json
EXPOSE 3210
CMD ["node", "server/server.mjs"]
