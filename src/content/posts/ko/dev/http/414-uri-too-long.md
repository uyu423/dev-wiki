---
title: "414 URI Too Long 대응 — nginx와 Reactor Netty 양쪽 확인"
description: "리버스 프록시(nginx)와 Reactor Netty(Spring WebFlux) 양쪽의 요청 라인 길이 한계를 점검하는 414 Request-URI Too Long 트러블슈팅 가이드. nginx 버퍼만으로는 부족한 이유와 레이어 판별법."
createdAt: 2026-06-04T06:18:30.115Z
updatedAt: 2026-06-04T06:45:16.982Z
tags: ["http","troubleshooting","netty","reactor-netty","spring-boot","webflux","414","reverse-proxy","nginx"]
---

> [!NOTE]
> 리버스 프록시(nginx) 뒤에 Spring WebFlux/Reactor Netty 같은 WAS가 있는 구조에서 414 (Request-URI Too Long)가 발생하면, nginx 버퍼만 키워서는 해결되지 않을 수 있다. 요청 라인(request line) 길이 한계가 **프록시와 WAS 양쪽에 독립적으로** 존재하기 때문이다.

## 414는 왜 발생하나

414 Request-URI Too Long은 요청 라인(`GET /path?query HTTP/1.1`)의 길이가 서버가 허용하는 한계를 초과할 때 반환된다. 직렬화된 JSON을 URL-encode해서 쿼리 파라미터로 싣는 경우처럼, 쿼리 길이가 누적으로 늘어나는 상황이 대표적이다.

핵심은 이 한계가 **요청을 거치는 각 레이어마다 따로** 존재한다는 점이다. `nginx → WAS` 구조라면 nginx의 한계와 WAS의 한계가 별개이고, **둘 중 더 작은 쪽**이 실질 한계가 된다. 실제 배포에서는 `CDN / L7 로드밸런서 / API 게이트웨이 → nginx → WAS`처럼 앞단이 더 있을 수 있고, 이들도 각자 URL·헤더 길이 한계를 가지므로 nginx보다 **더 앞단에서** 414를 낼 수도 있다 — 414를 만나면 어느 레이어든 후보다.

> [!NOTE]
> 이 문서의 "요청 라인" 개념은 **HTTP/1.1 기준**이다. HTTP/2에는 요청 라인이 없고 URI가 `:path` 의사 헤더(HPACK 압축)로 전달되므로, 한계가 `maxInitialLineLength`가 아니라 헤더 목록/프레임 크기 설정(`SETTINGS_MAX_HEADER_LIST_SIZE` 등)의 영향을 받는다. HTTP/2 경로에서 414를 만나면 점검 대상이 달라진다.

## nginx에서 확인할 부분

nginx는 요청 라인과 헤더를 두 가지 버퍼 설정으로 제한한다.

| 지시어 | 기본값 | 역할 |
|--------|--------|------|
| `client_header_buffer_size` | `1k` | 요청 라인 + 헤더를 처음 읽는 버퍼 |
| `large_client_header_buffers` | `4 8k` | 위 버퍼를 넘으면 사용하는 큰 버퍼 (개수 / 1개 크기) |

- 요청 라인은 `large_client_header_buffers`의 **버퍼 1개 크기** 안에 들어가야 한다. 넘으면 414.
- 헤더 한 줄도 마찬가지로 버퍼 1개 크기를 넘으면 400.

상향 예시:

```nginx
client_header_buffer_size 16k;
large_client_header_buffers 8 32k;
```

확인 방법:

```bash
# 실행 중인 인스턴스의 실효 설정 확인
nginx -T | grep -E 'client_header_buffer_size|large_client_header_buffers'
```

- access log에 414가 기록되는지 확인 → nginx가 자체적으로 414를 낸 것인지 판단하는 1차 근거.

변경 적용:

```bash
nginx -t         # 설정 문법 검증
nginx -s reload  # 무중단 반영
```

> [!WARNING]
> `server_tokens off`이면 응답 `Server` 헤더에 버전이 표기되지 않는다. 또한 프록시가 상위(upstream) 응답을 relay할 때도 자신의 `Server: nginx`를 붙이므로, **`Server: nginx`만 보고 414를 nginx가 냈다고 단정하면 안 된다.**

## application(Reactor Netty)에서 확인할 부분

Spring WebFlux의 기본 내장 서버인 Reactor Netty도 요청 라인/헤더 한계를 독립적으로 가진다.

| 항목 | 기본값 | 의미 |
|------|--------|------|
| `maxInitialLineLength` | `4096` (4KB) | 요청 라인(메서드 + URI + 버전) 최대 길이 → 초과 시 414 |
| `maxHeaderSize` | `8192` (8KB) | 헤더 블록 총량 |

함정: Spring Boot의 `server.max-http-request-header-size` 속성은 **`maxHeaderSize`만** 설정한다. URI는 요청 라인에 들어가므로, 이 값을 키워도 **`maxInitialLineLength`(요청 라인 한계)는 그대로 4096**이다. 즉 "헤더 크기는 키웠는데 긴 URL은 여전히 414"인 상황이 벌어진다.

Spring Boot 3.x는 요청 라인 한계를 별도 속성으로 노출한다:

```yaml
server:
  netty:
    max-initial-line-length: 32KB    # 요청 라인 한계 (기본 4KB)
  max-http-request-header-size: 32KB  # 헤더 총량 (별개 설정)
```

이 속성은 프레임워크가 내부적으로 Reactor Netty의 `httpRequestDecoder().maxInitialLineLength(...)`로 직접 배선하므로, 별도 코드가 필요 없다.

> [!NOTE]
> 속성이 없던 구버전에서는 `WebServerFactoryCustomizer`로 `maxInitialLineLength`를 직접 설정해야 했고, 이때 프레임워크 기본 커스터마이저가 사용자 설정을 덮어쓰는 이슈가 알려져 있었다. 최신 버전에서는 속성 한 줄로 충분하므로, **먼저 사용 중인 버전이 속성을 지원하는지 확인**하는 편이 안전하다.

## "nginx만 키우면 된다"가 틀리는 이유

> [!CAUTION]
> nginx 버퍼를 32k로 키워도, 그 뒤 WAS의 `maxInitialLineLength`가 4096이면 **WAS가 414를 반환**한다. nginx는 이 응답을 그대로 클라이언트에 relay하면서 자기 `Server: nginx`를 붙일 뿐이다. 겉보기엔 nginx가 낸 414처럼 보이지만 실제 원인은 WAS다.

따라서 414를 만나면 **양쪽을 모두** 점검해야 한다. nginx만 고치면 "분명히 버퍼를 키웠는데 여전히 414"라는 함정에 빠진다. 반대로 WAS만 키우고 nginx가 더 작은 한계를 가지면 nginx에서 막힌다 — 결국 **두 레이어의 한계를 함께 정렬**하는 것이 정답이다.

## 어느 레이어가 414를 내는지 판별하기

프록시를 우회해 WAS를 직접 호출해 비교한다.

```bash
# 1) 프록시 경유 (예: 80 포트)
curl -sI 'http://<host>/<긴 URL>'
#   → 414 / Server: nginx / Connection: keep-alive

# 2) WAS 직접 호출 (프록시 우회, 애플리케이션 포트)
curl -sI 'http://localhost:<app-port>/<긴 URL>'
#   → 414 / (Server 헤더 없음) / connection: close
```

판별 포인트:

- WAS 직접 호출(2)에서도 414가 나면 → **원인은 WAS의 요청 라인 한계**. nginx 버퍼와 무관하다.
- Reactor Netty는 기본적으로 `Server` 헤더를 붙이지 않고, 요청 라인 프레이밍 에러 시 연결을 닫는다(`connection: close`). 프록시 경유 응답의 `Server: nginx` / `keep-alive`와 대비된다.
- nginx access log에 414가 없는데 클라이언트는 414를 받는다면 → 상위(WAS 또는 더 앞단)에서 relay된 것이다.

## 근본 해결: URL 길이 자체를 줄이기

한계 상향은 임시방편이다. 데이터가 계속 늘면 다시 한계에 부딪힌다.

- 긴 데이터를 쿼리 파라미터 대신 **요청 본문(POST body)** 으로 전달한다.
- 쿼리에 불필요하게 실리는 필드를 제거한다.
- 헤더로 옮기는 방법은, 프록시/WAS가 헤더 라인 크기를 제한하면 동일하게 막힐 수 있어(414 대신 nginx는 400, Netty는 431) 본문 전환이 더 견고하다.

> [!TIP]
> 한계 상향(버퍼 / 요청 라인)으로 **즉시 unblock**하고, URL 구조 개선으로 **재발을 막는** 2단계 접근이 현실적이다.

## 참고 자료

- [nginx — ngx_http_core_module (large_client_header_buffers)](https://nginx.org/en/docs/http/ngx_http_core_module.html): nginx.org
- [Reactor Netty — HttpRequestDecoderSpec](https://projectreactor.io/docs/netty/release/api/reactor/netty/http/server/HttpRequestDecoderSpec.html): projectreactor.io

## 관련 문서

- [코틀린 Spring Boot에서 suspend 함수를 사용한 비동기 API 구현](/ko/dev/Kotlin/Coroutine/suspend-function-with-spring-boot-rest-api): dev/Kotlin/Coroutine/suspend-function-with-spring-boot-rest-api\
Spring Boot WebFlux(Reactor Netty) 기반 비동기 API 구현 맥락
