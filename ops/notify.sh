# 실패하면 이슈를 하나 열고, 이미 열려 있으면 더 만들지 않는다. 다시 성공하면 닫는다. GitHub가 이슈를 메일로 알린다.
# 환경변수: GH_TOKEN TITLE STATE(success 또는 그 밖) GITHUB_REPOSITORY GITHUB_RUN_ID. 자료나 키는 적지 않는다.
set -eu
url="https://github.com/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID"
open=$(gh issue list -R "$GITHUB_REPOSITORY" --state open --limit 100 --json number,title --jq "[.[] | select(.title == \"$TITLE\")][0].number // empty")
if [ "$STATE" = success ]; then
  if [ -n "$open" ]; then gh issue close "$open" -R "$GITHUB_REPOSITORY" --comment "다시 정상입니다. $url"; fi
elif [ -z "$open" ]; then
  gh issue create -R "$GITHUB_REPOSITORY" --title "$TITLE" --body "실행 기록: $url

화면에는 마지막 정상 자료가 그대로 보입니다. 할 일은 research/phase8.5-development/13_BACKUP_AND_RECOVERY.md의 '실패 알림을 받았을 때'에 있습니다."
fi
