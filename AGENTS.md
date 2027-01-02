# 요우데브위키

유용우의 개인 기술 위키다. Astro로 만든 정적 사이트이고 GitHub Pages로 배포한다. 저장소와 이력이 모두 공개된다.

## 할 일에 맞는 문서

| 할 일 | 먼저 읽을 문서 |
|---|---|
| 글 쓰기, 고치기, 번역, 삭제 | [.claude/skills/wiki-post/SKILL.md](.claude/skills/wiki-post/SKILL.md), [docs/WRITING.md](docs/WRITING.md) |
| 화면, 스타일, 컴포넌트 | [docs/DESIGN.md](docs/DESIGN.md) |
| 실행, 검사, 주소 관리 | [README.md](README.md) |

## 꼭 지킬 것

- **비밀값과 내부 정보를 커밋하지 않는다.** 비밀번호, 토큰, 회사 내부 주소와 저장소 이름, 다른 사람의 개인정보가 해당한다. `draft: true`인 글도 GitHub에서 보인다. 한번 push하면 이력에 남는다.
- **`main`에 push하면 바로 배포된다.** 검사를 통과한 것을 확인한 다음 별도 명령으로 push한다. 검사와 push를 한 줄로 잇지 않는다.
- **공개된 주소를 바꾸지 않는다.** 주소는 파일 경로와 같고 대소문자를 구분한다. 글을 지우거나 옮기면 `src/data/redirects.ts`에 옮겨 갈 주소를 적는다.
- `/sitemap.xml`과 `src/lib/analytics.ts`의 측정 ID는 옛 위키에서 이어받은 값이라 바꾸지 않는다.

## 구조

| 위치 | 내용 |
|---|---|
| `src/content/posts/<언어>/<경로>.md` | 글. 같은 경로면 서로 번역이다 |
| `public/files/` | 글에 쓰는 이미지와 첨부 |
| `src/data/` | 분류 이름, 시리즈 제목, 주소 이동 |
| `src/i18n/ui.ts` | 화면 문구, 5개 언어 |
| `src/lib/` | 주소, 분류, 관련 글, 검색어 처리. 화면과 분리된 순수 함수 |
| `src/lib/markdown.ts` | markdown 변환에 위키의 언어, 문구, 주소를 넣는 곳. 위키와 편집기가 함께 쓴다 |
| `packages/markdown/` | markdown 변환 패키지 `@dev-wiki/markdown`. 위키의 `src/`를 불러오지 않고 필요한 값은 옵션으로 받는다 |
| `scripts/authoring/` | `pnpm post:*` 명령 |
| `apps/admin/` | 위키 어드민. 글 편집기 화면과 서버다. 위키와 따로 빌드하고 위키 배포에 들어가지 않는다. [apps/admin/README.md](apps/admin/README.md) |
| `site.config.ts` | 사이트 주소. 다른 곳에 주소나 `/dev-wiki`를 직접 쓰지 않는다 |

## 개발 규칙

- UI 프레임워크, 외부 테마, CSS 프레임워크를 쓰지 않는다. `.astro` 컴포넌트, 일반 CSS, 작은 TypeScript로 만든다. `apps/admin/`은 React를 쓰는 예외다.
- 내부 주소는 `href()`로 만든다. 사이트는 `/dev-wiki/` 아래와 도메인 최상위에서 모두 동작해야 한다.
- 화면 문구는 5개 언어를 모두 넣는다.
- 로직을 바꾸면 `tests/unit/`에, 화면 동작을 바꾸면 `tests/ui/`에 검사를 추가한다. 검사는 실제 글에 의존하지 않고 `tests/fixtures/`를 쓴다.
- 코드 주석과 커밋 메시지는 영어로 쓴다. 커밋은 Conventional Commits 형식이다(`feat(theme): …`). AI 공동 작성자 표기는 넣지 않는다.
- 작업은 GitHub 이슈로 관리한다. 이슈는 한국어로 쓴다. 글 하나를 쓰거나 고치는 데는 이슈가 필요 없다.

## 검사

| 바꾼 것 | 실행할 것 |
|---|---|
| 글 | `pnpm post:check`, `pnpm verify` |
| 화면, 스크립트, 스타일 | `pnpm verify`, `pnpm test:ui`, 그리고 화면을 직접 본다 |
| 주소, SEO, 분석 | 위에 더해 `pnpm test:production` |
| `packages/markdown/`, `src/lib/markdown.ts`, `src/styles/`, `src/scripts/mermaid.ts` | 위에 더해 `apps/admin`에서 `pnpm check`, `pnpm test`. 편집기의 미리보기가 같은 파일을 쓴다 |

화면은 `pnpm build` 뒤 `pnpm shots 이름=/주소`로 찍는다. 밝은 테마와 어두운 테마, PC와 모바일이 함께 나온다. `test:ui`와 `shots`에는 `CHROME_PATH`가 필요하다. 배포 workflow는 `test:ui`를 실행하지 않는다.
