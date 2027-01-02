---
title: "글을 AI로 올리면서 Wiki.js를 떠나 Astro로 옮겼다"
description: "몇 년간 개인 서버에서 운영한 Wiki.js를 끝내고 GitHub Pages의 정적 사이트로 옮겼다. 혼자 쓰는 위키에 남길 기능과 서버를 지키는 부담을 따져 정했다."
createdAt: 2027-01-02T10:07:03.524Z
updatedAt: 2027-01-02T10:07:03.524Z
tags: ["wikijs", "astro", "github-pages", "ai-agent", "migration"]
---

2027년 1월 2일에 `wiki.yowu.dev`에서 Wiki.js를 내렸다. 몇 년 동안 개인 서버에서 직접 운영한 위키다. 지금 이 주소에는 Astro로 만든 정적 사이트가 있고 호스팅은 GitHub Pages가 맡는다.

Wiki.js는 지금도 매력적인 오픈소스 위키다. 그런데 내가 글을 올리는 방법이 바뀌었다. 그러고 나니 위키에서 쓰는 기능이 얼마 남지 않았다.

## 4년 가까이 지나 나온 3.0

이 위키에 남은 Wiki.js 글 중 가장 오래된 것은 2022년 12월 1일에 썼다. 그중 하나가 [sitemap.xml을 직접 만드는 방법](/ko/dev/Wiki-js/How-to-add-temporary-sitemap-xml-to-Wiki-js)인데 첫 줄이 이렇다.

> Wiki.js 3.0 에서 sitemap 기능을 공식적으로 지원할 예정이라 임시로 사용하는 방법이다.

내가 쓰던 2.x는 그 뒤로 큰 변화가 없었다. [3.0 정식 버전](https://js.wiki/blog/2026-wiki-js-3-release)은 2026년 11월 1일에 나왔다. 백엔드와 프런트엔드를 모두 새로 작성한 버전이다. 그래서 2.x에서 바로 업그레이드할 수 없다. [공식 이전 도구](https://docs.js.wiki/setup/upgrade)로 데이터를 내보내고 새로 설치한 3.x에서 가져와야 한다.

내게는 이 이전 과정이 허들이었다. 새 기능도 살펴봤다. 여러 사이트 운영, 실시간 공동 편집, 고가용성 구성이 들어왔다. 그런데 나는 이 위키를 혼자 쓴다. 대부분 쓰지 않을 기능이었다.

## 쓸 일이 줄어든 에디터

Wiki.js의 강점은 브라우저에서 바로 쓰는 Markdown 에디터다. 불편한 점도 있었다. 한국어를 입력하거나 이미지를 바로 붙여 넣을 때 쓰기 어려웠다. 3.x에서 나아졌는지는 확인하지 않았다.

그런데 이 에디터로 글을 쓸 일이 줄었다. 브런치에 올리는 글을 빼면 기술 포스트와 메모는 모두 AI를 통해 등록한다. 2026년 2월에는 AI 에이전트가 Wiki.js의 글을 찾고 쓰고 고칠 수 있게 [MCP 서버](/ko/dev/ai-agent/requarks-wiki-mcp)도 만들었다. 이 위키에 남은 한국어 글은 2025년에 쓴 것이 5편이고 2026년에 쓴 것이 99편이다.

그래서 Wiki.js의 에디터와 글 관리 화면을 포기하기로 했다. 필요한 기능만 넣은 사이트를 직접 만들었다. 글은 Git 저장소에 Markdown 파일로 두고 AI가 저장소의 규칙을 읽어 쓰고 검사한다.

## 개인 서버에 두는 부담

Wiki.js를 쓰려면 서버가 있어야 한다. 몇 년 동안은 내 개인 서버가 그 일을 했다.

AI 때문에 보안 위험이 커지면서 이 구성이 부담스러워졌다. Docker로 격리했어도 글을 만들고 고치고 지울 수 있는 애플리케이션이 개인 서버에서 외부에 열려 있었다. 정적 사이트로 바꾸면서 로그인 화면과 데이터베이스가 없어졌다. 위키를 보려고 들어온 요청이 내 서버까지 오지도 않는다.

글을 직접 고칠 편집기는 따로 만들고 있다. 위키와 분리하고 나만 접근할 수 있게 할 계획이다.

## 사흘 걸린 이전

이전 작업도 AI에 맡겼다. 새 저장소의 첫 커밋이 2026년 12월 31일이고 도메인을 바꾼 날이 1월 2일이다. 옛 위키의 문서 382건 중 369건을 옮겼고 처음 쓴 날짜와 주소를 유지했다. 옮기지 않은 13건의 주소도 404가 나지 않게 처리했다. 도메인을 바꿀 때는 [HTTPS로 열리기까지 약 10분](/ko/dev/WAS/dev-domain-github-pages-certificate)이 걸렸다.

요즘 AI 모델은 성능이 좋아져서 기존 글을 옮기는 일이 크게 어렵지 않았다.

## 그대로 두는 이름

"요우데브위키"라는 이름은 우선 유지한다. 이곳은 개인 기술 블로그이면서 위키인 사이트가 될 것 같다. 그래도 지난 `wiki.yowu.dev`를 이어 가는 곳이라 이름을 바꾸지 않았다.

Wiki.js 원작자에게 보내던 후원은 2027년 1월 2일을 기점으로 끝낸다. 3.0이 나온 지 두 달 만에 떠나게 됐지만 나는 여전히 Wiki.js가 잘되기를 바란다.

## 관련 문서

- [requarks-wiki-mcp: Wiki.js MCP 서버](/ko/dev/ai-agent/requarks-wiki-mcp)
- [.dev 도메인은 GitHub Pages 인증서가 나와야 열린다](/ko/dev/WAS/dev-domain-github-pages-certificate)
- [Wiki.js에 임시로 sitemap.xml 추가하기](/ko/dev/Wiki-js/How-to-add-temporary-sitemap-xml-to-Wiki-js)

## 참고

- [Wiki.js 3.0 Release](https://js.wiki/blog/2026-wiki-js-3-release): js.wiki
- [Upgrade from 2.x](https://docs.js.wiki/setup/upgrade): docs.js.wiki
- [uyu423/dev-wiki](https://github.com/uyu423/dev-wiki): 새 사이트의 저장소
