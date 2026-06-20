# Dev image: runs the server with tsx watch for hot reload under compose watch.
FROM node:20-alpine

WORKDIR /app

# Install workspace dependencies. The build context is the app/ root so that the
# shared workspace package resolves through npm workspaces.
COPY package.json package-lock.json* ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY client/package.json ./client/
RUN npm install

COPY tsconfig.base.json ./
COPY shared ./shared
COPY server ./server

WORKDIR /app/server
EXPOSE 8000
CMD ["npm", "run", "dev"]
