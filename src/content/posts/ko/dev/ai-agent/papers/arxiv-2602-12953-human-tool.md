---
title: "Human Tool: An MCP-Style Framework for Human-Agent Collaboration (arXiv:2602.12953v1) 번역"
description: "arXiv:2602.12953v1 논문 한국어 번역본 (원문 의미 최대 보존, 섹션별 페이지 분할)"
createdAt: 2026-02-20T02:20:44.666Z
updatedAt: 2026-02-20T03:04:43.620Z
tags: []
---

> [!NOTE]
> 이 문서는 arXiv 논문(2602.12953v1) HTML 원문을 기반으로 한 한국어 번역본입니다. 용어/문장 구조는 의미 훼손을 최소화하기 위해 원문에 최대한 가깝게 유지했습니다.

## 미리보는 Yowu's insights

- 핵심 인사이트는 “인간이 AI를 관리(manage)하는 기본값”이 AI 우위 상황에서 병목이 될 수 있다는 재구성입니다. 협업 성과 저하는 AI 성능 부족이 아니라, 오케스트레이션/검증/조정 부담을 인간에게 계속 떠넘기는 설계에서 생길 수 있고, 이를 “AI가 워크플로를 주도하고 인간을 필요할 때 호출 가능한 리소스(Human Tool)로 다루는” 구조로 뒤집자는 주장입니다.
- “Human Tool”을 설계 가능한 인터페이스로 만든 점이 실전적입니다. 사람을 단순히 “사용자 입력”으로 취급하지 않고, (1) Capabilities(인간이 AI보다 강한 기여), (2) Information(인간만 가진 선호/맥락/사적 지식), (3) Authority(승인/책임 경계)라는 스키마로 모델링해 두면, 에이전트가 “언제/무엇을/어떻게” 물어봐야 하는지 일관되게 결정할 수 있습니다. 즉 “사람의 역할을 프롬프트/프로파일로 구조화”하면 협업이 덜 흔들립니다.
- 호출 타이밍과 커뮤니케이션이 성패를 가른다는 관찰이 강합니다. 이 논문은 인간 호출을 “상시 감독”이 아니라 “의사결정 분기점(선호, 트레이드오프, 승인, 지식 확인)”에 집중시키고, 저부가 확인(confirmations) 호출을 줄이는 쪽이 유리하다고 봅니다. 또 대화는 단계(Initial/During/Error handling/Ending)와 가이드라인(Naturalness/Emotionality/Relationship/Transparency/Avoidance)로 운영해야 사용자가 ‘관리’가 아니라 ‘파트너십’을 경험합니다.
- 결과가 말해주는 현실적인 메시지: 성과가 좋아진 이유는 “인간이 더 열심히 해서”가 아니라 “인간이 잘못된 종류의 일을 덜 해서”입니다. Human Tool 조건에서는 에이전트가 분해/진행추적/제약관리 같은 운영 업무를 가져가고, 인간은 고부가 판단(선호, 의도, 창의적 판단, 승인)만 제공하는 쪽으로 노력이 재배치됩니다. 그래서 품질·정확도가 오르고(특히 AI가 강한 과제에서도), 정신적 노력/상호작용 부담(PU-S 등)이 줄었다는 해석이 가능합니다.

### 바로 적용해볼 수 있는 운영 규칙(에이전트/워크플로 관점)

- 사용자 프로필을 “Capabilities/Information/Authority” 3축으로 미리 수집(짧은 설문/설정)  
- 플래너 단계에서 작업을 트리로 쪼개고 각 노드에 “AI 실행 vs Human Tool 호출” 라벨링  
- Human Tool 호출은 “결정 분기점”에만: 선호 확정, 트레이드오프, 승인, 불확실성 해소  
- 호출 템플릿을 고정: 배경(왜 지금 묻는지) + 선택지 + 필요한 입력 형식 + 다음 행동 예고  
- “강한 가이던스에 끌려간다”는 부작용을 막기 위해 체크포인트(승인/요약 확인)를 경량으로 삽입  

### Todo Memos

- **Human Tool를 “MCP Tool”로 모델링:** name/title/description + inputSchema(JSON Schema) + (가능하면) outputSchema + annotations + _meta(x-extensions) 형태로, 일반 도구와 동일한 계약(typed interface)로 취급
- **OMC/Claude Code 관용에 맞춘 스키마 표현:** 내부적으로는 Zod 같은 스키마 → JSON Schema 변환 패턴(OMC가 이미 채택)과 동일하게 “Human Tool도 Zod→JSON Schema”로 일관성 유지
- **Capabilities / Information / Authority를 도구 수준 필드로 분해:** Human Tool 입력에 dimension: "capabilities" | "information" | "authority"(또는 아예 human.info/human.consent로 분리) + question/context/options/urgency 같은 최소 필드 세트
- **Authority는 “승인/권한 그랜트”로 반환:** Human Tool 응답을 info_updates(사실/선호/제약)와 authority_grants(스코프)로 분리해, “정보 제공 = 승인” 혼선을 구조적으로 차단
- **스코프 기반 권한 모델:** git.commit, filesystem.write:/path, network.external, release.publish 같은 scope + TTL/세션 한정(권한 소멸 조건) 개념을 포함
- **Runner(툴 실행기) 레벨에서 권한 강제:** 프롬프트 규칙이 아니라, 각 tool에 required_authority/risk_level 메타를 두고 미충족 시 Human Tool을 강제 호출(“프롬프트 우회” 방지)
- **MCP ToolAnnotations로 리스크 힌트 표준화:** readOnlyHint/destructiveHint/idempotentHint/openWorldHint로 “자동 실행 가능/확인 필요/재시도 안전/외부세계 접촉”을 표현(Authority 게이팅에 연결)
- **명시적 동의 UX는 MCP elicitation과 접합:** “form(구조화 승인)” / “url(자격증명·결제 등 out-of-band)” 같은 elicitation 모드로 동의/민감정보 수집을 분리
- **프롬프트 삽입 패턴(OMC/Claude Code 스타일):** Tools(Schemas) 섹션 근처에 Human Tool 스키마를 함께 노출하고, Tool-Call Guidelines/Write Policy/Investigation Protocol 섹션에 “언제 info vs consent를 호출하는지” 규칙을 배치
- **질문 타이밍 정책을 도구 선택 가이드로 고정:** Information은 “막히거나 비용 큰 오판 가능”일 때만, Authority는 “비가역/외부영향/보안 의미 변경” 경계 직전에만(세션 선승인 옵션은 별도)
- **감사/추적(provenance) 필드:** Human Tool 응답에 actor_id/timestamp/source=human + (선택) consent_receipt(부여 스코프/소비된 호출)을 남겨 multi-agent에서도 추적 가능하게
- **OMC의 컨텍스트 주입(Context Injector)과 결합:** Human Tool 프로필(세 축 스키마)은 “세션 컨텍스트 엔트리”로 상시 주입하고, Authority 그랜트는 “세션 상태(휘발)”로 관리하는 분리 모델
- **프롬프트 스켈레톤 선택지:** “Tool Rules 먼저→Schemas→Role” / “Schemas→Guidelines→Output Contract” / “Read/Write split + Guardrails” 등 기존 OMC 패턴 중 하나에 Human Tool 섹션을 끼워 넣는 방식으로 통일

## 원문
- [arXiv HTML](https://arxiv.org/html/2602.12953v1): arxiv.org
- [arXiv PDF](https://arxiv.org/pdf/2602.12953v1): arxiv.org
- [arXiv Abs](https://arxiv.org/abs/2602.12953v1): arxiv.org

## 이미지(그림) 처리
- 현재 Wiki.js MCP 도구셋에는 "외부 파일을 위키 assets로 업로드"하는 기능이 없어, 논문 HTML에서 제공하는 이미지 URL(`https://arxiv.org/html/2602.12953v1/xN.png`)을 직접 임베드했습니다.
- 저작권/재사용 권한은 arXiv가 아니라 저자/라이선스 정책에 따릅니다. 필요 시 원문 라이선스를 확인하세요.

## 목차
- [01. 초록 + 1. 서론](/ko/dev/ai-agent/papers/arxiv-2602-12953-human-tool/01-abstract-introduction): dev/ai-agent/papers/arxiv-2602-12953-human-tool/01-abstract-introduction
- [02. 관련 연구 (2.1-2.3)](/ko/dev/ai-agent/papers/arxiv-2602-12953-human-tool/02-related-work): dev/ai-agent/papers/arxiv-2602-12953-human-tool/02-related-work
- [03. Human Tool 프레임워크 (3.1-3.4)](/ko/dev/ai-agent/papers/arxiv-2602-12953-human-tool/03-human-tool-framework): dev/ai-agent/papers/arxiv-2602-12953-human-tool/03-human-tool-framework
- [04. 실험 (4장)](/ko/dev/ai-agent/papers/arxiv-2602-12953-human-tool/04-experiments): dev/ai-agent/papers/arxiv-2602-12953-human-tool/04-experiments
- [05. 결과 (5장)](/ko/dev/ai-agent/papers/arxiv-2602-12953-human-tool/05-results): dev/ai-agent/papers/arxiv-2602-12953-human-tool/05-results
- [06. 논의 (6장)](/ko/dev/ai-agent/papers/arxiv-2602-12953-human-tool/06-discussion): dev/ai-agent/papers/arxiv-2602-12953-human-tool/06-discussion
- [07. 결론 (7장)](/ko/dev/ai-agent/papers/arxiv-2602-12953-human-tool/07-conclusion): dev/ai-agent/papers/arxiv-2602-12953-human-tool/07-conclusion
- [부록 A. System Prompt](/ko/dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-a-system-prompt): dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-a-system-prompt
- [부록 B. 상세 실험 결과](/ko/dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-b-detailed-experimental-results): dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-b-detailed-experimental-results
- [부록 C. 과제 상세 (Table 1)](/ko/dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-c-task-detail): dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-c-task-detail
- [부록 D.1 Demographics (Table 2)](/ko/dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-d-1-demographics): dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-d-1-demographics
- [부록 D.2 자기평가 척도](/ko/dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-d-2-self-evaluation-scales): dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-d-2-self-evaluation-scales
- [부록 D.3 시스템 평가용 자체 척도 (Table 3)](/ko/dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-d-3-system-feature-scale): dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-d-3-system-feature-scale
- [부록 D.4 인터뷰 질문](/ko/dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-d-4-interview-questions): dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-d-4-interview-questions
- [부록 D.5 스토리 평가 프롬프트 (Figure 14)](/ko/dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-d-5-story-evaluation-prompt): dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-d-5-story-evaluation-prompt
- [부록 E. 스토리 평가 인적 평가자 (Table 5)](/ko/dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-e-human-raters): dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-e-human-raters
- [부록 F. 시스템 UI (Figure 15-17)](/ko/dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-f-system-user-interface): dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-f-system-user-interface
- [부록 G. 기준선 시스템](/ko/dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-g-baseline-system): dev/ai-agent/papers/arxiv-2602-12953-human-tool/appendix-g-baseline-system

## 관련 문서
- [requarks-wiki-mcp — Wiki.js MCP Server](/ko/dev/ai-agent/requarks-wiki-mcp): dev/ai-agent/requarks-wiki-mcp
- [Part 06: 고급 기능 - MCP, Hooks, Agents](/ko/dev/ai-agent/Claude-Code-완전-가이드/06-Part6-고급기능-MCP-Hooks-Agents): notes/Claude-Code-완전-가이드/06-Part6-고급기능-MCP-Hooks-Agents
- [Yowu's Claude Code 환경 셋팅법](/ko/dev/ai-agent/claude-code-setup-for-yowu): dev/ai-agent/claude-code-setup-for-yowu
