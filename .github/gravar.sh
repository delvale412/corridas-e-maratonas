#!/usr/bin/env bash
# Grava e envia dados/ se algo mudou. Uso: bash .github/gravar.sh "mensagem"
set -e
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add dados/
if git diff --cached --quiet; then
  echo "Nada mudou."
  exit 0
fi
git commit -m "$1 ($(date -u +%Y-%m-%d))"
# alguém pode ter mudado o site enquanto a coleta rodava: junta antes de enviar
git pull --rebase -X theirs origin main
git push
