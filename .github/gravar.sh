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
antes=$(git rev-parse HEAD~1)
git pull --rebase -X theirs origin main
# se nesse meio-tempo mudaram as leituras das inscrições, refaz a lista com elas para não desfazer o acerto
if ! git diff --quiet "$antes" origin/main -- dados/inscricoes.json; then
  if python -u coletar.py --max-detalhes=0 --max-inscricoes=0; then
    git add dados/
    git diff --cached --quiet || git commit -m "$1 ($(date -u +%Y-%m-%d))"
  else
    git checkout -- dados/
  fi
fi
git push
