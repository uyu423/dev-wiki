---
title: "Handling 414 URI Too Long — Check Both nginx and Reactor Netty"
description: "414 Request-URI Too Long troubleshooting: the request-line limit exists on both nginx and Reactor Netty (Spring WebFlux). Why raising nginx buffers alone isn't enough, and how to tell which layer returns the 414."
createdAt: 2026-06-04T06:46:38.668Z
updatedAt: 2026-06-04T06:46:39.830Z
tags: ["reverse-proxy","webflux","spring-boot","reactor-netty","netty","troubleshooting","http","nginx","414"]
---

> [!NOTE]
> When a 414 (Request-URI Too Long) happens in a setup where a WAS such as Spring WebFlux/Reactor Netty sits behind a reverse proxy (nginx), enlarging the nginx buffers alone may not fix it. The request-line length limit exists **independently on both the proxy and the WAS**.

## Why does a 414 happen

414 Request-URI Too Long is returned when the request line (`GET /path?query HTTP/1.1`) exceeds the length the server allows. A typical trigger is a query string that keeps growing — for example serializing JSON and carrying it URL-encoded as a query parameter.

The key point is that this limit exists **separately at each layer the request passes through**. In an `nginx → WAS` setup, the nginx limit and the WAS limit are distinct, and the **smaller of the two** becomes the effective limit. Real deployments often have more in front, like `CDN / L7 load balancer / API gateway → nginx → WAS`, and each of those has its own URL/header length limit — so a 414 can be returned **further upstream** than nginx. When you hit a 414, any layer is a suspect.

> [!NOTE]
> The "request line" concept in this document is **HTTP/1.1-specific**. HTTP/2 has no request line; the URI travels in the `:path` pseudo-header (HPACK-compressed), so the limit is governed by header-list/frame size settings (`SETTINGS_MAX_HEADER_LIST_SIZE`, etc.) rather than `maxInitialLineLength`. If you hit a 414 on an HTTP/2 path, the things to inspect change.

## What to check on nginx

nginx limits the request line and headers through two buffer settings.

| Directive | Default | Role |
|-----------|---------|------|
| `client_header_buffer_size` | `1k` | Buffer used to first read the request line + headers |
| `large_client_header_buffers` | `4 8k` | Larger buffers used when the above is exceeded (count / size of one) |

- The request line must fit within the size of **one** `large_client_header_buffers` buffer. Exceeding it yields 414.
- A single header line likewise yields 400 if it exceeds the size of one buffer.

Raising the limits:

```nginx
client_header_buffer_size 16k;
large_client_header_buffers 8 32k;
```

How to verify:

```bash
# Check the effective config of the running instance
nginx -T | grep -E 'client_header_buffer_size|large_client_header_buffers'
```

- Check whether the 414 is recorded in the access log → the first piece of evidence for whether nginx itself produced the 414.

Applying the change:

```bash
nginx -t         # validate config syntax
nginx -s reload  # reload with zero downtime
```

> [!WARNING]
> With `server_tokens off`, the version is not shown in the response `Server` header. Also, when the proxy relays an upstream response it still stamps its own `Server: nginx`, so **you must not conclude that nginx produced the 414 just because you see `Server: nginx`.**

## What to check on the application (Reactor Netty)

Reactor Netty, the default embedded server for Spring WebFlux, also has its own request-line/header limits.

| Item | Default | Meaning |
|------|---------|---------|
| `maxInitialLineLength` | `4096` (4KB) | Max length of the request line (method + URI + version) → exceeding it yields 414 |
| `maxHeaderSize` | `8192` (8KB) | Total size of the header block |

The trap: Spring Boot's `server.max-http-request-header-size` property sets **only `maxHeaderSize`**. The URI lives in the request line, so raising this value leaves **`maxInitialLineLength` (the request-line limit) at 4096**. That produces the "I raised the header size but the long URL still 414s" situation.

Spring Boot 3.x exposes the request-line limit as a separate property:

```yaml
server:
  netty:
    max-initial-line-length: 32KB    # request-line limit (default 4KB)
  max-http-request-header-size: 32KB  # header total (separate setting)
```

The framework wires this property directly to Reactor Netty's `httpRequestDecoder().maxInitialLineLength(...)` internally, so no extra code is needed.

> [!NOTE]
> On older versions without the property, you had to set `maxInitialLineLength` directly via a `WebServerFactoryCustomizer`, and there was a known issue where the framework's default customizer overrode the user setting. On recent versions a single property line is enough, so it is safest to **first confirm whether your version supports the property**.

## Why "just raise nginx" is wrong

> [!CAUTION]
> Even if you raise the nginx buffer to 32k, if the WAS behind it has `maxInitialLineLength` at 4096, **the WAS returns the 414**. nginx merely relays that response to the client while stamping its own `Server: nginx`. It looks like nginx produced the 414, but the real cause is the WAS.

So when you hit a 414, you must inspect **both sides**. Fixing only nginx leads to the "I clearly raised the buffer but it still 414s" trap. Conversely, if you raise only the WAS but nginx has the smaller limit, nginx blocks it — ultimately the answer is to **align the limits of both layers together**.

## Identifying which layer returns the 414

Bypass the proxy and call the WAS directly, then compare.

```bash
# 1) Through the proxy (e.g. port 80)
curl -sI 'http://<host>/<long URL>'
#   → 414 / Server: nginx / Connection: keep-alive

# 2) WAS directly (bypassing the proxy, application port)
curl -sI 'http://localhost:<app-port>/<long URL>'
#   → 414 / (no Server header) / connection: close
```

What to look for:

- If the direct WAS call (2) also returns 414 → **the cause is the WAS request-line limit**, unrelated to the nginx buffers.
- Reactor Netty does not add a `Server` header by default, and on a request-line framing error it closes the connection (`connection: close`). This contrasts with the through-proxy response's `Server: nginx` / `keep-alive`.
- If there is no 414 in the nginx access log but the client receives a 414 → it was relayed from upstream (the WAS or something further in front).

## Root fix: reduce the URL length itself

Raising limits is a stopgap. If the data keeps growing, you will hit the limit again.

- Send long data in the **request body (POST body)** instead of query parameters.
- Remove fields that are needlessly carried in the query.
- Moving data into headers can hit the same wall if the proxy/WAS limits header line size (instead of 414 you get 400 from nginx, 431 from Netty), so switching to the body is more robust.

> [!TIP]
> The pragmatic two-step approach: **unblock immediately** by raising the limits (buffer / request line), then **prevent recurrence** by improving the URL structure.

## References

- [nginx — ngx_http_core_module (large_client_header_buffers)](https://nginx.org/en/docs/http/ngx_http_core_module.html): nginx.org
- [Reactor Netty — HttpRequestDecoderSpec](https://projectreactor.io/docs/netty/release/api/reactor/netty/http/server/HttpRequestDecoderSpec.html): projectreactor.io

## Related documents

- [Implementing async APIs with suspend functions in Kotlin Spring Boot](/ko/dev/Kotlin/Coroutine/suspend-function-with-spring-boot-rest-api): dev/Kotlin/Coroutine/suspend-function-with-spring-boot-rest-api\
Context on building async APIs on Spring Boot WebFlux (Reactor Netty) — Korean
