#!/usr/bin/env bash
# 検証用の記録（src/record.mjs が archive-new に書いたファイル）を、月ごとの「archive-年-月」ブランチに足す。
# ・ブランチは取り出さない（ファイルの中身は落とさず、フォルダの並びだけを読む）。記録が増えても、毎回の実行は重くならない。
# ・足すだけで、前のファイルは書き換えない。
# ・足せなかったときは、data ブランチの record.json（どこまで控えたか）を元に戻し、次の実行で控え直す。
#   投稿の処理は止めないよう、失敗しても警告だけにする。
set -uo pipefail
dir="${ARCHIVE_DIR:-archive-new}"
who=(-c user.name=hinan-watch-bot -c user.email=hinan-watch-bot@users.noreply.github.com)

[ -d "$dir" ] || exit 0
month="$(cat "$dir/.month" 2>/dev/null || TZ=Asia/Tokyo date +%Y-%m)"
rm -f "$dir/.month"
if [ -z "$(find "$dir" -type f | head -n 1)" ]; then rm -rf "$dir"; exit 0; fi
branch="archive-$month"

undo() {   # 控えた位置を戻す（data ブランチに保存する前に呼ぶ）
  if [ -e data/.git ]; then
    git -C data checkout --quiet -- record.json 2>/dev/null || rm -f data/record.json
  fi
  echo "::warning::検証用の記録を $branch ブランチに足せませんでした。次の実行で控え直します。"
}

for i in 1 2 3; do
  parent=""
  if git ls-remote --exit-code --heads origin "$branch" >/dev/null 2>&1; then
    git fetch --quiet --depth=1 --filter=blob:none origin "$branch" || { sleep 3; continue; }
    parent="$(git rev-parse FETCH_HEAD)"
  fi
  idx="$(mktemp -u)"
  if [ -n "$parent" ]; then GIT_INDEX_FILE="$idx" git read-tree "$parent"; else GIT_INDEX_FILE="$idx" git read-tree --empty; fi
  ok=1
  while IFS= read -r -d '' f; do
    p="${f#"$dir"/}"
    b="$(git hash-object -w -- "$f")" || { ok=0; break; }
    GIT_INDEX_FILE="$idx" git update-index --add --cacheinfo "100644,$b,$p" || { ok=0; break; }
  done < <(find "$dir" -type f -print0)
  if [ "$ok" = 1 ]; then
    tree="$(GIT_INDEX_FILE="$idx" git write-tree --missing-ok)"   # 前のファイルの中身は落としていないので、確かめずに木を作る
    commit="$(git "${who[@]}" commit-tree "$tree" ${parent:+-p "$parent"} -m "検証用の記録（自動）")"
    rm -f "$idx"
    if git push --quiet origin "$commit:refs/heads/$branch"; then
      n="$(find "$dir" -type f | wc -l)"; rm -rf "$dir"
      echo "$branch に $n 件のファイルを足しました"; exit 0
    fi
  fi
  rm -f "$idx"; sleep 3   # ほかの処理が先に書いていたら、その上に載せ直してもう一度
done
undo
exit 0
