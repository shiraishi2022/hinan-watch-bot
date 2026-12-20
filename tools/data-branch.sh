#!/usr/bin/env bash
# 状態と記録を置く「data ブランチ」を、data フォルダとして取り出す（open）／書き戻す（save）。
# プログラム本体（main ブランチ）とは別の枝にしておくことで、5分ごとの記録で本体の履歴が埋まらないようにしている。
set -euo pipefail
cmd="${1:-}"
who=(-c user.name=hinan-watch-bot -c user.email=hinan-watch-bot@users.noreply.github.com)

if [ "$cmd" = open ]; then
  if git ls-remote --exit-code --heads origin data >/dev/null 2>&1; then
    git fetch --quiet --depth=1 origin data
    git worktree add --quiet --detach data FETCH_HEAD
  else   # はじめて：空の枝を作る
    git worktree add --quiet --detach data
    git -C data checkout --quiet --orphan data
    git -C data rm -rfq . >/dev/null 2>&1 || true
    printf '%s\n' 'このブランチは、ひなんウォッチ 自動投稿の状態と記録の置き場です（自動で書き換わります）。' > data/README.md
  fi
elif [ "$cmd" = save ]; then
  [ -e data/.git ] || exit 0
  cd data
  git add -A
  if git diff --cached --quiet; then exit 0; fi
  git "${who[@]}" commit --quiet -m "状態と記録（自動）"
  for i in 1 2 3; do
    if git push --quiet origin HEAD:refs/heads/data; then exit 0; fi
    sleep 3   # ほかの処理が先に書いていたら、その上に載せ直してもう一度
    git fetch --quiet origin data && git "${who[@]}" rebase --quiet FETCH_HEAD
  done
  echo "data ブランチに保存できませんでした" >&2; exit 1
else
  echo "使い方: data-branch.sh open|save" >&2; exit 2
fi
