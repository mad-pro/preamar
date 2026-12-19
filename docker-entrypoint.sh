#!/bin/sh
set -e
# O EasyPanel monta o volume como root. O sistema roda como node, então a pasta do banco precisa ser dele.
if [ "$(id -u)" = "0" ]; then
  pasta="$(dirname "${BANCO:-/dados/preamar.db}")"
  mkdir -p "$pasta"
  chown -R node:node "$pasta"
  exec setpriv --reuid=node --regid=node --init-groups "$@"
fi
exec "$@"
