FROM node:22-alpine
WORKDIR /app

COPY package.json ./
COPY server ./server
COPY android/app/src/main/assets/companion ./android/app/src/main/assets/companion

RUN node --test server/index.test.mjs

ENV NODE_ENV=production
ENV PORT=8080
ENV HOST=0.0.0.0

EXPOSE 8080
CMD ["node", "server/index.mjs"]
