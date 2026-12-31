#!/bin/bash
cd "$(dirname "$0")"
echo "正在启动 HTML CS 运输船局域网房主服务..."
(sleep 1 && open "http://localhost:3000/?action=host") &
node server.js
