---
paths:
  - "src/content/posts/**"
  - "public/files/**"
---

# 글을 고칠 때

- 작업 순서는 `wiki-post` skill을, 형식과 문체는 `docs/WRITING.md`를 따른다. 읽지 않았으면 지금 읽는다.
- 새 글은 `pnpm post:new`로 만들고, 본문을 고쳤으면 `pnpm post:touch`를 실행한다. 오타나 끊어진 링크만 고쳤으면 실행하지 않고 `pnpm post:check --minor`로 검사한다. 날짜를 손으로 쓰지 않는다.
- 커밋하기 전에 `pnpm post:check`를 통과시킨다. 비밀값과 내부 정보는 커밋하는 순간부터 공개된 것으로 본다.
- 글의 경로는 공개된 주소다. 요청 없이 바꾸지 않는다.
