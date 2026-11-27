# stage 1: Build image
FROM node:18-alpine AS build

# set working directory
WORKDIR /app

# ffmpeg transcodes voice intros to m4a so they play on every browser
RUN apk add --no-cache ffmpeg

# copy package.json and install dependencies
COPY package*.json ./
RUN npm install --legacy-peer-deps

# copy the rest of the application code
COPY . .

# cap V8 heap below the container memory limit (override per deployment)
ENV NODE_OPTIONS=--max-old-space-size=460

# expose the application port
EXPOSE 5000

# orchestrators route traffic only when /healthz (DB + Redis) answers
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 CMD wget -qO- http://127.0.0.1:5000/healthz || exit 1

# start the application
CMD ["npm", "start"]