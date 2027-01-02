---
title: ".dev 도메인은 GitHub Pages 인증서가 나와야 열린다"
description: "HSTS preload에 든 .dev는 인증서가 나오기 전까지 열리지 않는다. wiki.yowu.dev의 DNS를 GitHub Pages로 옮겼을 때는 HTTPS로 열리기까지 약 10분 걸렸다."
createdAt: 2026-12-31T01:21:41.364Z
updatedAt: 2027-01-02T09:52:36.602Z
tags: ["github-pages", "hsts", "dns", "ssl"]
---

> [!WARNING]
> 운영 중인 `.dev` 사이트의 DNS를 GitHub Pages로 바꾸면, 바뀐 DNS를 받은 방문자는 GitHub Pages의 인증서가 나올 때까지 사이트를 볼 수 없다. GitHub 문서에는 HTTPS로 열리기까지 최대 한 시간이 걸릴 수 있다고 적혀 있다. 2027-01-02에 `wiki.yowu.dev`를 옮겼을 때는 약 10분 걸렸다.

문서와 HSTS preload 상태는 2026-12-31에 확인했다. 걸린 시간은 2027-01-02에 `wiki.yowu.dev`를 Wiki.js 서버에서 GitHub Pages로 옮기면서 쟀다.

## `.dev`와 HSTS preload

HSTS(HTTP Strict Transport Security)는 브라우저가 어떤 도메인에 HTTPS로만 접속하게 하는 정책이다. preload 목록은 브라우저에 미리 들어 있는 HSTS 도메인 목록이다.

`.dev`는 최상위 도메인 전체가 preload 목록에 들어 있다. [상태 조회 API](https://hstspreload.org/api/v2/status?domain=dev)를 호출하면 `preloaded`라고 나온다.

```json
{
  "name": "dev",
  "status": "preloaded",
  "bulk": false,
  "preloadedDomain": "dev"
}
```

그래서 `.dev` 사이트에는 아래 제한이 있다.

- 브라우저에서 HTTP로 열리지 않는다.
- 인증서가 맞지 않을 때 브라우저 경고를 넘기고 들어갈 수 없다.

## GitHub Pages의 인증서 발급 순서

GitHub Pages에 사용자 도메인을 설정하면 [다음 순서로 인증서가 발급된다](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https).

1. GitHub가 DNS를 자동으로 확인한다.
2. 확인에 성공하면 GitHub가 [Let's Encrypt](/ko/dev/WAS/setting-certbot-ssl-on-apache2-nginx)에 TLS 인증서를 요청한다.

GitHub 문서에 따르면 [사용자 도메인을 설정한 뒤 HTTPS로 열리기까지 최대 한 시간](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/troubleshooting-custom-domains-and-github-pages)이 걸릴 수 있다. 인증서가 나오기 전에는 HTTP로 임시 접속하거나 브라우저 경고를 넘기는 방법을 `.dev`에서 쓸 수 없다. 이미 운영 중인 사이트를 옮긴다면 접속이 끊기는 시간을 감안해 전환 시점을 정해야 한다.

## `wiki.yowu.dev`를 옮길 때 걸린 시간

GitHub Pages에 사용자 도메인을 등록해 둔 상태에서 DNS를 바꿨다. `wiki` 레코드를 `uyu423.github.io`로 가는 CNAME으로 바꾸고 Cloudflare 프록시는 쓰지 않았다(DNS only).

| 시각(2027-01-02, KST) | 확인한 것 |
|---|---|
| 18:34:08 | DNS 조회 결과가 GitHub Pages의 IP로 바뀜 |
| 18:38:24 | 인증서가 나오지 않아 GitHub Pages에 같은 도메인을 다시 저장함 |
| 18:44:09 | HTTPS 접속 성공 |

DNS가 바뀐 것을 확인하고 HTTPS로 열리기까지 601초, 약 10분이 걸렸다. DNS는 20초, HTTPS는 15초 간격으로 확인했으므로 수십 초의 오차가 있다. 한 번 옮기면서 잰 값이라 다른 도메인에서는 달라질 수 있다. 도메인을 다시 저장한 것이 발급을 앞당겼는지는 확인하지 못했다.

인증서가 나온 뒤 GitHub Pages의 HTTPS 강제 설정을 켰다.

## CAA 레코드 확인

CAA 레코드는 도메인의 인증서를 발급할 수 있는 인증 기관을 지정하는 DNS 레코드다. CAA 레코드를 쓰는 도메인이라면 값이 `letsencrypt.org`인 레코드가 하나 이상 있어야 GitHub Pages 사이트가 HTTPS로 열린다. DNS를 바꾸기 전에 확인한다.

## 관련 문서

- [certbot으로 Apache2, nginx에 SSL 설정하기](/ko/dev/WAS/setting-certbot-ssl-on-apache2-nginx)

## 참고

- [Troubleshooting custom domains and GitHub Pages](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/troubleshooting-custom-domains-and-github-pages): docs.github.com
- [Securing your GitHub Pages site with HTTPS](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https): docs.github.com
- [HSTS Preload List Submission](https://hstspreload.org/): hstspreload.org
- [RFC 6797: HTTP Strict Transport Security](https://www.rfc-editor.org/rfc/rfc6797): rfc-editor.org
