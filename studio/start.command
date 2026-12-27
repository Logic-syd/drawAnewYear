#!/bin/bash
cd "$(dirname "$0")/.." || exit 1
if ! command -v node >/dev/null; then echo '请安装 Node.js 24'; exit 1; fi
if [ -z "$DANQING_API_KEY" ]; then
  read -rs -p 'OpenAI API Key (hidden): ' DANQING_API_KEY
  echo
  export DANQING_API_KEY
fi
if [ -f studio/screening/service.mjs ]; then
  node studio/screening/service.mjs
else
  node studio/vision.mjs
fi
