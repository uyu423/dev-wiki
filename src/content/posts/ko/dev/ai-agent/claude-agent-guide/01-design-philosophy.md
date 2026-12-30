---
title: "Claude Agent 가이드 1: 설계 철학과 아키텍처"
description: "단순성, 투명성, 문서화라는 Anthropic의 원칙과 Agent와 Workflow의 차이, 기본 루프와 Augmented LLM 패턴을 설명한다."
createdAt: 2026-02-13T13:30:39.634Z
updatedAt: 2026-02-13T13:30:39.634Z
tags: ["transparency","simplicity","design-philosophy","anthropic","workflow","ai-agent","architecture"]
series: { id: "claude-agent-guide", order: 1 }
---

> Agent 설계의 기본 원칙과 아키텍처 패턴을 이해합니다.

## Anthropic의 3대 핵심 원칙

### 1. 단순성 (Simplicity)

에이전트 설계를 간단하고 유지보수 가능하게 유지합니다.

> [!NOTE]
> **핵심 철학**: "단순한 프롬프트로 시작하고, 포괄적인 평가로 최적화하며, 더 간단한 솔루션이 부족할 때만 다단계 agentic 시스템을 추가"

**실천 방법:**
- 단일 LLM 호출로 먼저 시도
- 검색(retrieval) 및 컨텍스트 내 예제로 최적화
- 필요성이 명확히 입증된 경우에만 복잡성 추가

**개발 흐름:**
```text
단순 프롬프트 → 평가 및 최적화 → 필요시에만 복잡성 추가
```

### 2. 투명성 (Transparency)

에이전트의 계획 단계를 명시적으로 표시하고 추론 과정을 외부에 노출합니다.

**구현 예시:**
```python
class TransparentAgent:
    def execute(self, task):
        # 1. 계획 단계 명시
        plan = self.create_plan(task)
        self.log_plan(plan)  # 사용자에게 보여주기
        
        # 2. 각 단계 실행 과정 로깅
        for step in plan.steps:
            self.log_step(f"Executing: {step}")
            result = self.execute_step(step)
            self.log_result(result)
        
        return result
```

**이점:**
- 디버깅 용이
- 사용자 신뢰 향상
- 예상치 못한 동작 조기 발견

### 3. 문서화 (Documentation)

[Agent-Computer Interface (ACI)](/ko/dev/ai-agent/claude-agent-guide/03-tool-design-skills) 설계에 집중 투자합니다.

**중요성:**
- ACI는 HCI(Human-Computer Interface)와 동일한 수준의 엄격함 필요
- 철저한 도구 문서화 및 테스트
- 명확한 예시 및 엣지 케이스 정의

## Agentic System의 기본 구성 요소

모든 agentic 시스템은 다음 세 가지로 증강된 LLM을 기본 빌딩 블록으로 사용합니다:

### Retrieval (검색)

**역할:** 컨텍스트 정보 검색 기능

**활용:**
- 문서 데이터베이스 검색
- 벡터 유사도 기반 관련 정보 추출
- RAG (Retrieval-Augmented Generation) 패턴

**예시:**
```python
def augmented_llm_with_retrieval(query):
    # 관련 문서 검색
    relevant_docs = vector_db.search(query, top_k=5)
    
    # 컨텍스트와 함께 LLM 호출
    context = "\n".join(relevant_docs)
    response = llm_call(f"Context: {context}\n\nQuery: {query}")
    
    return response
```

### Tools (도구)

**역할:** 외부 서비스 및 API 액세스

**예시:**
- 파일 시스템 읽기/쓰기
- 데이터베이스 쿼리
- 외부 API 호출
- 계산 수행

**구현:**
```python
tools = [
    {
        "name": "search_code",
        "description": "Search for code patterns in the codebase",
        "parameters": {
            "query": "regex pattern to search",
            "file_pattern": "glob pattern for files"
        }
    },
    {
        "name": "read_file",
        "description": "Read contents of a file",
        "parameters": {
            "path": "absolute file path"
        }
    }
]
```

### Memory (메모리)

**역할:** 작업 관련 상태 유지

**유형:**
- **단기 메모리**: 현재 대화 컨텍스트
- **중기 메모리**: 세션 내 누적 정보
- **장기 메모리**: 프로젝트별 지속 정보 (예: CLAUDE.md)

**예시:**
```python
class AgentMemory:
    def __init__(self):
        self.short_term = []  # 현재 대화
        self.session = {}     # 세션 상태
        self.persistent = self.load_project_memory()  # CLAUDE.md
    
    def remember(self, key, value):
        self.session[key] = value
    
    def recall(self, key):
        return self.session.get(key)
```

### 최신 Claude의 능동적 활용

최신 Claude 모델은 이러한 기능을 **능동적으로** 활용합니다:

- ✅ 자체 검색 쿼리 생성
- ✅ 적절한 도구 선택 및 실행
- ✅ 보존할 정보 결정

## Agent vs Workflow: 근본적 차이

### Workflows (워크플로우)

**정의:** LLM과 도구가 사전 정의된 코드 경로를 통해 조율됨

**특징:**
- 결정론적 로직으로 실행
- 명확한 단계와 순서
- 예측 가능한 동작

**적합한 경우:**
- ✅ 잘 정의되고 반복 가능한 작업
- ✅ 단계가 명확한 프로세스
- ✅ 일관된 출력이 중요한 경우

**예시:**
```python
# 명확한 순서가 있는 워크플로우
def content_translation_workflow(product):
    # Step 1: Generate
    content = generate_marketing_copy(product)
    
    # Step 2: Validate
    if not validate_content(content):
        raise ValueError("Content validation failed")
    
    # Step 3: Translate
    translations = {}
    for lang in ["ko", "ja", "zh"]:
        translations[lang] = translate_content(content, lang)
    
    return translations
```

**장점:**
- 높은 예측 가능성
- 쉬운 디버깅
- 명확한 실행 경로

**단점:**
- 유연성 부족
- 예상치 못한 상황 처리 어려움

### Agents (에이전트)

**정의:** LLM이 자체 프로세스를 동적으로 지시하고 작업 실행에 대한 자율적 제어 유지

**특징:**
- 동적 의사결정
- 상황에 따른 적응
- 자율적 도구 선택

**적합한 경우:**
- ✅ 예측 불가능한 문제
- ✅ 동적 계획이 필요한 작업
- ✅ 복잡한 의사결정이 필요한 경우

**예시:**
```python
# 동적으로 계획을 세우는 에이전트
class CodeRefactoringAgent:
    async def refactor(self, issue_description):
        # 동적 분석
        analysis = await self.analyze_codebase(issue_description)
        
        # 상황에 따라 계획 수립
        if analysis.complexity == "high":
            plan = await self.create_detailed_plan(analysis)
        else:
            plan = await self.create_simple_plan(analysis)
        
        # 동적 실행
        for step in plan.steps:
            result = await self.execute_step(step)
            
            # 결과에 따라 다음 단계 조정
            if result.needs_revision:
                plan = await self.adjust_plan(plan, result)
        
        return result
```

**장점:**
- 높은 유연성
- 예상치 못한 상황 처리 가능
- 복잡한 문제 해결 능력

**단점:**
- 예측하기 어려움
- 신중한 가드레일 필요
- 디버깅 복잡

> [!WARNING]
> **주의**: Agent는 신중한 가드레일이 필요합니다. 무한 루프 방지, 최대 반복 횟수 제한, 인간 개입 지점 등을 반드시 구현해야 합니다.

### 선택 가이드

```python
def choose_approach(task):
    """작업에 맞는 접근 방식 선택"""
    
    # Workflow 선택 조건
    if all([
        task.has_clear_steps,
        task.is_repeatable,
        task.has_predictable_inputs
    ]):
        return "Workflow"
    
    # Agent 선택 조건
    if any([
        task.requires_dynamic_planning,
        task.has_unpredictable_inputs,
        task.needs_complex_decision_making
    ]):
        return "Agent"
    
    # 기본: Workflow로 시작
    return "Workflow (upgrade to Agent if needed)"
```

## 기본 Agent 루프

Agent는 본질적으로 **피드백 루프가 있는 워크플로우**입니다.

### 표준 루프 구조

```text
컨텍스트 수집 → 액션 실행 → 작업 검증 → 반복
```

### 정교함의 원천

Agent의 정교함은 다음에서 나옵니다:

1. **루프 아키텍처 설계 방식**
   - 종료 조건 정의
   - 반복 제한 설정
   - 체크포인트 배치

2. **에이전트에 부여한 기능**
   - 사용 가능한 도구 세트
   - 접근 가능한 정보 범위
   - 의사결정 권한

3. **불가피한 실패 처리 방법**
   - 에러 복구 전략
   - 폴백 메커니즘
   - 인간 개입 트리거

### 구현 예시

```python
class AgentLoop:
    def __init__(self, max_iterations=10):
        self.max_iterations = max_iterations
        self.checkpoints = []
    
    async def execute(self, task):
        iteration = 0
        
        while iteration < self.max_iterations:
            # 1. 컨텍스트 수집
            context = await self.gather_context(task)
            
            # 2. 액션 실행
            action = await self.decide_action(context)
            result = await self.execute_action(action)
            
            # 3. 작업 검증
            if await self.is_complete(result):
                return result
            
            # 4. 체크포인트 저장
            self.checkpoints.append(result)
            
            # 5. 실패 처리
            if result.has_error:
                recovery = await self.recover_from_error(result)
                if not recovery.succeeded:
                    break
            
            iteration += 1
        
        # 최대 반복 도달
        raise MaxIterationsExceeded(
            f"Task incomplete after {self.max_iterations} iterations"
        )
```

## Augmented LLM 패턴

### 아키텍처 다이어그램

```mermaid
graph TB
    A[LLM Core] --> B[Retrieval]
    A --> C[Tools]
    A --> D[Memory]
    B --> E[Context]
    C --> F[Actions]
    D --> G[State]
    
    E --> H[Enhanced Response]
    F --> H
    G --> H
```

### 통합 구현

```python
class AugmentedLLM:
    def __init__(self, model, retrieval, tools, memory):
        self.model = model
        self.retrieval = retrieval
        self.tools = tools
        self.memory = memory
    
    async def process(self, query):
        # 1. Retrieval: 관련 컨텍스트 검색
        context = await self.retrieval.search(query)
        
        # 2. Memory: 이전 상태 회상
        history = self.memory.recall_relevant(query)
        
        # 3. LLM 호출 with augmented context
        response = await self.model.generate(
            query=query,
            context=context,
            history=history,
            tools=self.tools.get_available()
        )
        
        # 4. Tool 실행 (필요시)
        if response.requires_tool_use:
            tool_results = await self.execute_tools(response.tool_calls)
            # Tool 결과와 함께 재호출
            response = await self.model.generate(
                query=query,
                context=context,
                tool_results=tool_results
            )
        
        # 5. Memory 업데이트
        self.memory.remember(query, response)
        
        return response
```

## 실전 적용 체크리스트

작업을 시작하기 전에 다음을 확인하세요:

- [ ] **단순성**: 단일 LLM 호출로 먼저 시도했는가?
- [ ] **접근 방식**: Workflow와 Agent 중 적절한 것을 선택했는가?
- [ ] **구성 요소**: Retrieval, Tools, Memory 중 필요한 것은?
- [ ] **투명성**: 계획 단계를 로깅하고 있는가?
- [ ] **안전장치**: 최대 반복, 에러 처리를 구현했는가?

## 다음 단계

기본 개념을 이해했다면 [Part 2: 5가지 워크플로우 패턴](/ko/dev/ai-agent/claude-agent-guide/02-workflow-patterns)으로 진행하여 구체적인 구현 패턴을 학습하세요.

## 관련 문서

- [Claude Agent 완전 가이드](/ko/dev/ai-agent/claude-agent-guide): dev/ai-agent/claude-agent-guide\
메인 가이드 페이지
- [Part 2: 5가지 워크플로우 패턴](/ko/dev/ai-agent/claude-agent-guide/02-workflow-patterns): dev/ai-agent/claude-agent-guide/02-workflow-patterns\
다음 학습 단계
- [Part 3: Tool 설계와 Agent Skills](/ko/dev/ai-agent/claude-agent-guide/03-tool-design-skills): dev/ai-agent/claude-agent-guide/03-tool-design-skills\
ACI 설계 베스트 프랙티스
