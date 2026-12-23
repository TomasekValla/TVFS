FROM node:20-alpine

# ffmpeg/ffprobe: thumbnails, audio analysis and the file check. su-exec: drop to the node user after fixing ./data.
RUN apk add --no-cache ffmpeg su-exec

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY . .

EXPOSE 14150
ENTRYPOINT ["sh", "/app/docker-entrypoint.sh"]
