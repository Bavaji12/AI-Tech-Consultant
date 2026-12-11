FROM node:22-slim

WORKDIR /app
COPY package.json ./
RUN npm install

COPY src ./src
COPY evals ./evals
COPY tests ./tests
COPY tsconfig.json ./

EXPOSE 8002
CMD ["npm", "start"]
