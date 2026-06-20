# Dev image: runs the Vite dev server with HMR under compose watch.
FROM node:20-alpine

WORKDIR /app

COPY package.json package-lock.json* ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY client/package.json ./client/
RUN npm install

COPY tsconfig.base.json ./
COPY shared ./shared
COPY client ./client

WORKDIR /app/client
EXPOSE 5173
CMD ["npm", "run", "dev"]
