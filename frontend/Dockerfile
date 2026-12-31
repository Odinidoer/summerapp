FROM node:22-alpine AS deps

WORKDIR /app

COPY package.json ./
RUN npm install --no-audit --no-fund

# 开发镜像：运行 vite dev server，支持热更新
FROM node:22-alpine AS dev

WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

EXPOSE 5173

CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]

FROM dev AS build

RUN npm run build

# 生产镜像：nginx 托管静态文件并反向代理后端
FROM nginx:1.27-alpine AS prod

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
