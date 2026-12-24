#!/bin/sh
# 이어온 한 줄 설치(리눅스 서버, Docker). 묻지 않고 기본값으로 끝낸다. 다시 실행하면 업데이트(설정·기록은 그대로).
#   curl -fsSL https://raw.githubusercontent.com/cyhuh7950/ieon-gateway/main/scripts/setup.sh | sh
# 바꾸고 싶을 때만: IEON_DIR(폴더) · IEON_REF(판). 포트·주소 등은 설치 폴더의 .env에서 고친다.
set -eu
main() {
  [ "$(uname -s)" = Linux ] || { echo "이 설치는 리눅스 서버용이에요. Windows는 scripts/setup.ps1을 쓰세요." >&2; exit 1; }
  dir=${IEON_DIR:-$HOME/ieon-gateway}; ref=${IEON_REF:-main}
  if [ -d "$dir" ] && [ -n "$(ls -A "$dir")" ] && [ ! -f "$dir/deploy/server/install.sh" ]; then echo "$dir 에 다른 파일이 있어요. IEON_DIR로 다른 폴더를 정하세요." >&2; exit 1; fi
  echo "이어온 폴더: $dir"
  if [ -d "$dir/.git" ]; then echo "프로그램 파일: git으로 받은 폴더라 그대로 둬요"
  else
    tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
    curl -fsSL --retry 3 "https://github.com/cyhuh7950/ieon-gateway/archive/$ref.tar.gz" -o "$tmp/ieon.tgz"
    mkdir -p "$dir"; tar xzf "$tmp/ieon.tgz" -C "$dir" --strip-components 1
    echo "프로그램 파일: 준비됨($ref)"
  fi
  sh "$dir/deploy/server/install.sh" </dev/null
}
main
