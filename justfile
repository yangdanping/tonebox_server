remote := "aws"
remote_dir := "/root/tonebox_server"

# 交互式升级所有包到最新版本
up:
    pnpm up -i --latest

# 安装/升级依赖
i:
    pnpm i

# 开发服务器
dev:
    pnpm dev

# 测试
test:
    pnpm test

# 构建
build:
    pnpm build

# 推送 ToneBox 后端环境配置到生产服务器
push-env:
    #!/usr/bin/env bash
    set -euo pipefail
    test -f .env.production || (echo "缺少 .env.production，请先从 .env.production.example 复制并填入真实值" && exit 1)
    test -f .env.development || (echo "缺少 .env.development，请先从 .env.development.example 复制并填入真实值" && exit 1)
    ssh {{remote}} "mkdir -p {{remote_dir}}"
    scp .env.production .env.development {{remote}}:{{remote_dir}}/
    echo "ToneBox 后端环境配置已推送到 {{remote}}:{{remote_dir}}/"
