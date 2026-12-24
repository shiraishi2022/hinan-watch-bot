#!/usr/bin/env bash
# DMDATA.JP の電文を60日分ずつ取り、そのつど archive-dmdata ブランチに足す。途中で止まっても、次は続きから始まる。
set -euo pipefail
branch="archive-dmdata"
# 「outlook」を選んだときは時系列予想（VPWP50）を outlook フォルダに、それ以外は警報などを telegrams フォルダに控える
if [ "${DM_MODE:-}" = outlook ]; then export DM_SET=outlook; else export DM_SET=telegrams; fi
export DM_HAVE="$(mktemp)" DM_LEFT="$(mktemp)"
while :; do
  : > "$DM_HAVE"
  if git ls-remote --exit-code --heads origin "$branch" >/dev/null 2>&1; then
    git fetch --quiet --depth=1 --filter=blob:none origin "$branch"
    git ls-tree -r --name-only FETCH_HEAD | sed -n "s#^$DM_SET/.*/\([0-9-]*\)\.tar\.xz\$#\1#p" > "$DM_HAVE"
  fi
  rm -rf dmdata-new
  node tools/dmdata/fetch.mjs
  left="$(cat "$DM_LEFT")"
  if [ -d dmdata-new ]; then
    echo dmdata > dmdata-new/.month
    env -u DMDATA_API_KEY ARCHIVE_DIR=dmdata-new bash tools/archive-branch.sh
    if [ -d dmdata-new ]; then echo "::error::$branch に保存できませんでした"; exit 1; fi
  fi
  [ "$left" -gt 0 ] || break
done
echo "終わりました"
