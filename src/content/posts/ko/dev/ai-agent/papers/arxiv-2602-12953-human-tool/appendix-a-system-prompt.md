---
title: "부록 A. System Prompt — Human Tool (arXiv:2602.12953v1)"
description: "arXiv:2602.12953v1 Appendix A (System Prompt) 한국어 번역"
createdAt: 2026-02-20T02:37:53.525Z
updatedAt: 2026-02-20T02:37:54.684Z
tags: ["paper","mcp","arxiv","prompt"]
series: { id: "arxiv-2602-12953-human-tool", order: 8 }
---

> [!NOTE]
> 번역 노트: 아래 내용은 arXiv [2602.12953v1](https://arxiv.org/html/2602.12953v1#A1)의 Appendix A(System Prompt)를 한국어로 번역한 것입니다.

## 원문
- [Appendix A (System Prompt)](https://arxiv.org/html/2602.12953v1#A1): arxiv.org

## Appendix A System Prompt

시스템 프롬프트는 인간-AI 협업의 핵심 측면을 명시적이고, 대형 언어 모델이 실제로 작동화(operationalize)할 수 있는 형태로 만드는 구조화된 모듈식 사양(specification)으로 설계되었다. 사용자 의도를 구조 없는 자연어 입력으로 취급하는 대신, 프롬프트는 인간의 속성, 과제 구조, 상호작용 규범을 형식화하여 추론(inference) 중에 신뢰성 있게 해석되고 호출될 수 있도록 한다. 이 설계는 단일하고 일관된 프롬프트 프레임워크 안에서 시스템이 “사용자가 누구인지”, “무엇을 해야 하는지”, 그리고 “협업이 어떻게 전개되어야 하는지”를 추론할 수 있게 한다.

그림 5에 나타난 바와 같이, 프롬프트는 먼저 인간 협업자를 인컨텍스트 이해(in-context understanding)로 지원하기 위해 구조화된 사용자 프로필을 인코딩한다. 인간의 특성은 역량(capabilities), 접근 가능한 정보(accessible information), 권한 경계(authority boundaries)와 같은 해석 가능한 차원으로 분해된다. 인간의 특성과 제약을 명시적 프롬프트 항목으로 번역함으로써, 시스템은 인간의 강점·한계·의사결정 권한에 더 잘 정렬된 행동을 할 수 있으며, 결과적으로 모호성을 줄이고 협업 중 적응적 역할 할당(adaptive role allocation)을 지원한다.

이 기반 위에서, 프롬프트는 그림 6과 같이 계층적 과제 분해(hierarchical task decomposition)와 인간 참여의 명시적 라벨링을 추가로 지원한다. 복잡한 사용자 목표는 순서가 있는 하위 과제로 분해되며, 각 하위 과제는 실행 모드(execution modes)와 참여 요구사항(participation requirements)으로 주석(annotated)된다. 이 구조는 시스템이 AI로 실행 가능한 행동과, 창의성·판단·도메인 전문성·승인(authorization) 때문에 인간 입력이 필요한 단계를 구분하게 한다. 이러한 구분을 프롬프트에 직접 내장함으로써, 시스템은 진행을 동적으로 조정하고, 적절한 순간에 인간 입력을 요청하며, 완료/진행 중/대기 중 과제 전반에 걸친 공유 아젠다(shared agenda)를 유지할 수 있다.

마지막으로, 프롬프트는 협업 과정 전반에서 시스템이 사용자와 어떻게 관여해야 하는지를 규정하는 상호작용 행동(interaction behaviors)과 커뮤니케이션 가이드라인(communication guidelines)을 명시한다(그림 7). 상호작용 행동은 선호 유도, 의사결정 가이드, 중간 결과 비평, 결과 반성(reflection) 등 단계별로 시스템이 무엇을 해야 하는지를 정의하고, 커뮤니케이션 가이드라인은 이러한 행동이 어떻게 표현되어야 하는지를 정의하며, 명확성, 자연스러움, 정서적 적절성, 투명성을 강조한다. 이 구성요소들은 함께 시스템 행동이 기능적으로 올바른 것에 그치지 않고, 인간의 기대와 사회적·인지적으로 정렬되도록 한다.

전반적으로 시스템 프롬프트는 인간 요인(human factors)과 모델 행동 사이의 명시적 인터페이스로 기능한다. 사용자 이해, 과제 구조, 상호작용 규범을 함께 인코딩함으로써, 다양한 과제 및 실험 조건 전반에서 해석 가능하고(interpretable), 제어 가능하며(controllable), 인간 중심적인 협업을 가능하게 하는 재사용 가능하고 확장 가능한 메커니즘을 제공한다.

![그림 5: 인컨텍스트 학습을 위해 LLM에 제공되는 구조화된 사용자 프로필 프롬프트의 예시.](https://arxiv.org/html/2602.12953v1/x5.png)

그림 5: 인컨텍스트 학습을 위해 LLM에 제공되는 구조화된 사용자 프로필 프롬프트의 예시.  
Figure 5: Example of a structured user profile prompt provided to the LLM for in-context learning.

![그림 6: 계층적 과제 분해 및 사용자 참여 라벨링을 위한 프롬프트 설계.](https://arxiv.org/html/2602.12953v1/x6.png)

그림 6: 계층적 과제 분해 및 사용자 참여 라벨링을 위한 프롬프트 설계.  
Figure 6: Prompt design for hierarchical task decomposition and user participation labeling.

![그림 7: 인간-AI 협업을 위한 상호작용 행동 및 커뮤니케이션 가이드라인 프롬프트 설계.](https://arxiv.org/html/2602.12953v1/x7.png)

그림 7: 인간-AI 협업을 위한 상호작용 행동 및 커뮤니케이션 가이드라인 프롬프트 설계.  
Figure 7: Prompt design of interaction behaviors and communication guidelines for human-AI collaboration.

## 관련 문서
- [Human Tool 번역 인덱스](/ko/dev/ai-agent/papers/arxiv-2602-12953-human-tool): dev/ai-agent/papers/arxiv-2602-12953-human-tool
