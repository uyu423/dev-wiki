---
title: "Part 05: 스크립트/MCP로 컨텍스트를 “코드로 치환”하기 (Monet 파이프라인 해부)"
description: "대량 스크린샷/리소스/JSON을 LLM 대화로 흘리지 말고, 스크립트/MCP 결과물로 남겨 컨텍스트를 절약하는 실전 패턴."
createdAt: 2026-02-16T21:04:05.862Z
updatedAt: 2026-02-17T10:15:18.280Z
tags: ["claude-code","context-engineering","workflow","automation","mcp"]
series: { id: "claude-code-agent-factory", order: 5 }
---

> [!NOTE]
> 대담에서 반복되는 메시지는 단순합니다: “모든 것을 LLM에게 맡기지 말고, 코드로 할 수 있는 것은 코드로 처리하라.”
> 
> 이 파트는 그 원칙을 `Monet Registry`의 URL 스크래핑 파이프라인으로 해부합니다.

## 1) 왜 스크립트로 빼야 하는가

이미지/HTML/대규모 JSON을 툴 결과로 그대로 대화에 쌓으면:

- 컨텍스트가 이미지 payload로 잠식됨
- 결국 요약/압축이 필요해지고(추가 비용)
- 맥락 오염으로 재작업이 늘어남

대신:

- 스크립트로 파일을 생성하고
- 에이전트는 “파일 경로 + 요약된 인사이트”만 다루도록 설계합니다.

관련: 

- [Claude Code 토큰 효율화 실전 플레이북](/ko/tips/claude-code-token-optimization-playbook): tips/claude-code-token-optimization-playbook

## 2) Monet: URL → Registry 컴포넌트 파이프라인

`Monet Registry`의 `docs/url-to-registry-pipeline.md`는 URL을 입력하면 스크래핑→섹션분해→컴포넌트 생성까지 이어지는 파이프라인을 문서로 고정합니다.

핵심 단계:

1. 스크래핑(스크린샷/HTML/CSS/DOM/리소스)
2. 섹션 분할(HTML 구조 + AI 검증)
3. 섹션별 registry section 컴포넌트 생성
4. 전체 페이지를 page 컴포넌트로 생성

출처: 

- [URL-to-Registry Pipeline](https://github.com/monet-design/monet-registry/blob/main/docs/url-to-registry-pipeline.md): github.com

### 스크래핑 실행

```bash
pnpm scrape:url --url "https://example.com"
```

스크래핑 결과는 `public/scraped/{domain}-{date}/` 아래에 파일로 남습니다.

- `full-page.png`
- `page.html`
- `styles.json`
- `sections.json`
- `images.json`
- `fonts.json`
- `videos.json`

(문서에 상세 예시가 포함되어 있습니다)

## 3) Framer 특화 파이프라인: 애니메이션까지 구조화

Framer 사이트는 `data-framer-*` 속성을 활용해 더 정확하게 추출합니다.

- `framer.json` 생성
- 애니메이션 패턴을 `motion/react`로 변환할 수 있게 구조화

출처: 

- [Framer Site Scraping Pipeline](https://github.com/monet-design/monet-registry/blob/main/docs/framer-scrape-pipeline.md): github.com

## 4) 프롬프트는 파이프라인 스펙, 스크립트는 실행 엔진

`prompt/url-to-page.md`는 “프롬프트 파일이 파이프라인 스펙”인 대표 예시입니다.

- 먼저 스크래핑 스크립트를 실행
- 결과 파일을 검증
- 섹션별 작업을 병렬로 호출

출처: 

- [prompt/url-to-page.md](https://github.com/monet-design/monet-registry/blob/main/prompt/url-to-page.md): github.com

## 5) MCP는 ‘외부 능력’을 컨텍스트로 주입하는 인터페이스다

Monet은 MCP로 “컴포넌트 탐색/통합”을 에이전트에 붙이는 사용 흐름을 제공합니다.

- Claude Code에서 MCP 서버 추가:

```bash
claude mcp add monet -- npx -y @anthropic/monet-mcp
```

- `MONET_API_KEY`를 환경 변수로 제공

출처: 

- [Monet Guide: Two Ways to Build](https://www.monet.design/guide): monet.design

> [!TIP]
> MCP를 붙일 때 중요한 건 ‘도구를 추가’하는 게 아니라,\
> “내가 찾고 싶은 지식/코드/리소스”를 **검색 가능하고 호출 가능하게 만드는 것**입니다.

## 6) 일반화 규칙: 무엇을 스크립트/MCP로 빼야 하나

다음 항목은 스크립트/MCP로 빼면 효과가 큽니다.

- 스크린샷/이미지 다운로드/변환
- HTML/CSS 파싱, AST 파싱
- 리포지토리 스캐닝/인덱싱
- 체크리스트 생성(파일 목록 기반)

예: Monet의 `prompt/create-check-list.md`는 체크리스트 파일을 스크립트로 생성하고 “성공하면 스크립트를 제거”하도록 지시합니다.

출처: 

- [prompt/create-check-list.md](https://github.com/monet-design/monet-registry/blob/main/prompt/create-check-list.md): github.com

## 다음

스크립트/MCP로 입출력을 빼면, 이제 남는 문제는 “대량 작업을 어떻게 상태 관리하면서 굴리느냐”입니다.

- [Part 06: 체크리스트 배치 실행(125~200개 작업을 한 번에 굴리는 법)](/ko/dev/ai-agent/claude-code-agent-factory/06-checklist-batch-processing): dev/ai-agent/claude-code-agent-factory/06-checklist-batch-processing

## 관련 문서

- [Part 3: Tool 설계와 Agent Skills](/ko/dev/ai-agent/claude-agent-guide/03-tool-design-skills): dev/ai-agent/claude-agent-guide/03-tool-design-skills
- [requarks-wiki-mcp — Wiki.js MCP Server](/ko/dev/ai-agent/requarks-wiki-mcp): dev/ai-agent/requarks-wiki-mcp
