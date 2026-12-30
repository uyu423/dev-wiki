---
title: "컨테이너에서 gh를 실행할 때마다 dbus-daemon이 남는 문제"
description: "GitHub CLI가 토큰 저장소를 찾으려고 세션 버스를 띄우고 끝낼 때 정리하지 않는다. DBUS_SESSION_BUS_ADDRESS=disabled:로 막는다."
createdAt: 2026-12-30T18:52:02.782Z
updatedAt: 2026-12-30T18:52:02.782Z
tags: ["github", "cli", "docker", "dbus", "troubleshooting"]
---

> [!NOTE]
> D-Bus 세션 버스가 없는 컨테이너에서 GitHub CLI(`gh`)를 실행하면 명령 하나마다 `dbus-daemon`이 하나씩 남는다. `gh`에 환경 변수 `DBUS_SESSION_BUS_ADDRESS=disabled:`를 넘기면 남지 않는다.

## 증상

오래 켜 둔 개발용 컨테이너에서 브라우저 테스트가 실행할 때마다 다른 곳에서 시간 초과로 실패했다. Chromium 로그에는 스레드를 만들지 못했다는 오류가 있었다.

```text
pthread_create: Resource temporarily unavailable (11)
```

컨테이너의 프로세스 제한에 가까워진 것이 이유였다. cgroup v2에서는 두 파일로 확인한다. 이 값은 스레드도 하나씩 센다.

```sh
cat /sys/fs/cgroup/pids.current   # 1887
cat /sys/fs/cgroup/pids.max       # 2048
```

이 중 872개가 연결된 클라이언트가 없는 `dbus-daemon`이었고, 가장 오래된 것은 47시간 전에 시작됐다.

```text
/usr/bin/dbus-daemon --syslog --fork --print-pid 4 --print-address 6 --session
```

## 원인

`gh`는 토큰을 운영체제의 키링에 보관한다. 리눅스에서는 D-Bus로 키링과 통신하는데, 세션 버스 주소가 없으면 `dbus-launch`로 새 버스를 띄운다. 이때 생긴 `dbus-daemon`은 `gh`가 끝나도 종료되지 않는다. GitHub CLI 저장소에도 [같은 문제가 2023년에 보고됐다](https://github.com/cli/cli/issues/7582).

명령을 5번씩 실행하고 남은 `dbus-daemon`을 세었다.

| 명령 | 변수 없음 | `disabled:` |
|---|---:|---:|
| `gh auth token` (로그인하지 않음) | 5개 | 0개 |
| `gh auth token` (로그인함) | 5개 | 0개 |
| `gh auth status` | 5개 | 0개 |
| `gh issue list` | 5개 | 0개 |

측정 환경은 Debian 13 컨테이너, `gh` 2.108.0이다(2026-12-31).

쌓여 있던 872개는 부모 프로세스가 이미 끝나서 무엇이 띄웠는지 직접 확인하지 못했다. 실행 인자의 형태가 `gh`가 남긴 것과 같아서 같은 원인으로 판단했다.

처음에는 테스트에 쓰던 헤드리스 Chromium을 의심했다. 같은 컨테이너에서 변수 없이 반복해서 실행해도 `dbus-daemon`은 늘지 않았다. Chromium은 프로세스가 부족해져 먼저 실패한 쪽이었다.

## 해결

세션 버스를 쓰지 않는 컨테이너라면 이미지에 변수를 넣는다.

```dockerfile
ENV DBUS_SESSION_BUS_ADDRESS=disabled:
```

컨테이너에서 데스크톱 프로그램도 함께 쓴다면 전체에 적용하지 않고 `gh`에만 넘긴다.

```sh title="~/bin/gh"
#!/bin/sh
export DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-disabled:}"
exec /usr/bin/gh "$@"
```

`gh`가 키링을 쓰지 못하므로 토큰을 키링에만 저장했다면 로그인이 풀린 것처럼 보인다. 이때는 `GH_TOKEN` 환경 변수로 토큰을 넘기거나 `gh auth login --insecure-storage`로 설정 파일에 저장한다. 설정 파일에는 토큰이 평문으로 남는다.

## 이미 쌓인 프로세스 정리

`gh`가 띄운 데몬은 실행 인자가 `--syslog --fork`로 시작한다. 데스크톱 세션이 쓰는 버스를 종료하지 않도록 인자를 확인하고 종료한다.

```sh
for pid in $(pgrep -x dbus-daemon); do
  tr '\0' ' ' < /proc/$pid/cmdline | grep -q -- '--syslog --fork' && kill "$pid"
done
```

정리한 뒤 `pids.current`는 1505에서 534로 줄었다. 줄어든 수에는 그사이 끝난 다른 프로세스도 들어 있다. 이후 브라우저 테스트는 3번 연속 통과했다.

## 관련 문서

- [Docker 설치, 빌드, ECR 로그인 핸드북](/ko/dev/Docker/docker-handbook)
- [Docker Engine 대신 colima 쓰기](/ko/dev/Docker/docker-engine-alternative-colima)
