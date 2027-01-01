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

# 访问日志时间统一按北京时间输出（POSIX TZ 写法，alpine 无需额外装 tzdata）
ENV TZ=CST-8

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
# 入口脚本 + 日志着色器：nginx 写结构化访问日志，按 IP 着色后转发到容器 stdout
COPY entrypoint.sh /usr/local/bin/entrypoint.sh
COPY access-log.awk /usr/local/bin/access-log.awk
RUN chmod +x /usr/local/bin/entrypoint.sh

EXPOSE 80

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["nginx", "-g", "daemon off;"]
