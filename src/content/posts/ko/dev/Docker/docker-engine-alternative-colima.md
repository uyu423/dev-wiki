---
title: "Docker Engine 대신 colima 쓰기"
description: "라이선스 문제로 docker-engine을 버리고 docker-cli는 그대로 쓰려고 찾은 대안이다. 이름이 자꾸 안 떠올라 적어 둔다."
createdAt: 2024-01-04T02:51:38.909Z
updatedAt: 2024-01-04T02:53:09.276Z
tags: ["docker"]
---

> - 라이센스 이슈로 docker-engine을 더 이상 사용하지 않기로 했고, docker-cli 를 그대로 사용할 수 있으면서 docker-engine만 대체할 수 있는 소프트웨어를 찾게됨
> - colima 라는 이름이 잘 연상이 안되어서 맨날 까먹는 바람에 따로 정리함
> - 참고: https://velog.io/@sblee/install-colima

## Installation

```bash
brew install colima docker docker-compose \
&& mkdir -p ~/.docker/cli-plugins \
&& ln -sfn $(brew --prefix)/opt/docker-compose/bin/docker-compose ~/.docker/cli-plugins/docker-compose
```

## Start

```bash
colima start
```

---

- `docker ps` 해서 정상적으로 빈 컨테이너 출력된다면 colima가 docker-engine 대체로서 정상 동작하고 있는 것

```text
$ docker ps                                                                           

CONTAINER ID   IMAGE     COMMAND   CREATED   STATUS    PORTS     NAMES
```

- [Colima](https://github.com/abiosoft/colima): Github
