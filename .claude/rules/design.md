---
paths:
  - "src/components/**"
  - "src/layouts/**"
  - "src/styles/**"
  - "src/scripts/**"
  - "src/i18n/**"
---

# 화면을 고칠 때

- 먼저 `docs/DESIGN.md`를 읽는다. 크기, 간격, 색은 측정해서 정한 값이다.
- 색은 분류를 뜻할 때만 쓴다. 새 색이나 크기를 직접 쓰지 않고 `src/styles/tokens.css`의 값을 쓴다.
- 분류, 태그, 번역은 계속 늘어난다. 항목이 두 배가 되어도 본문이 밀리지 않게 만든다.
- 키보드로 쓸 수 있어야 하고, 아이콘만 있는 버튼에는 이름을 붙인다.
- `pnpm test:ui`를 통과시키고, 밝은 테마와 어두운 테마, 1440px와 390px 화면을 직접 본다.
- 디자인 규칙이 바뀌면 `docs/DESIGN.md`도 함께 고친다.
