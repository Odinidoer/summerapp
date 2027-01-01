# 把 nginx 的结构化访问日志转成 [access] 行并按 IP 稳定上色，输出到容器 stdout
# 输入字段（tab 分隔）：$time_iso8601 $remote_addr $request_method $request_uri $status $request_time
# 颜色池与 IP 哈希算法和原 vite 开发服务器插件保持一致（同一访客永远同色）
BEGIN {
  FS = "\t"
  for (i = 0; i < 128; i++) ORD[sprintf("%c", i)] = i
  NCOL = split("36 33 35 32 34 31", COLORS, " ")
}

{
  ts = substr($1, 1, 10) " " substr($1, 12, 8)
  ip = $2
  method = $3
  url = $4
  status = $5
  ms = int($6 * 1000 + 0.5)

  # 静态资源（带 hash、长缓存）不刷屏，保持和开发模式相近的日志密度
  if (url ~ /^\/assets\//) next

  # 凭据不进日志：飞书卡片回调的 action_token 在 query 里，打码后再输出
  gsub(/token=[^&]*/, "token=***", url)

  printf "[access] %s \033[1;%dm%s\033[0m %s %s %s %dms\n", ts, ip_color(ip), ip, method, url, status, ms
  fflush()
}

function ip_color(ip,  sum, i, ch) {
  sum = 0
  for (i = 1; i <= length(ip); i++) {
    ch = substr(ip, i, 1)
    # 等价 JS 的 (sum * 31 + code) >>> 0
    sum = (sum * 31 + ORD[ch]) % 4294967296
  }
  return COLORS[(sum % NCOL) + 1]
}
