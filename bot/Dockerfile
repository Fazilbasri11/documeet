FROM node:22-bookworm-slim

# Install LibreOffice Writer + font kompatibel Windows (Times New Roman / Arial / Bookman)
RUN apt-get update && apt-get install -y --no-install-recommends \
    libreoffice-writer \
    fonts-liberation \
    fonts-dejavu-core \
    fonts-urw-base35 \
    fontconfig \
    && fc-cache -f -v \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy template resmi dari repo DocuMeet
COPY templates ./templates

# Install dependency bot
COPY bot/package*.json ./bot/
WORKDIR /app/bot
RUN npm ci --omit=dev || npm install --omit=dev

# Copy source code bot
COPY bot/src ./src

ENV NODE_ENV=production

CMD ["npm", "start"]
