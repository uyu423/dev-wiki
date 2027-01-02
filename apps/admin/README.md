# 글 편집기 (1단계 시제품)

브라우저에서 글을 쓰면서 위키에 나올 모습을 바로 봅니다. 서버 없이 도는 정적 파일이고 글과 이미지는 그 브라우저에만 저장합니다. 로그인과 GitHub 저장은 없습니다. 위키 배포에는 들어가지 않습니다.

## 실행

저장소 최상위에서 `pnpm install`을 한 뒤 이 폴더에서 실행합니다.

```sh
pnpm build      # dist/에 빌드. 글 목록, 예시 글, 글꼴도 이때 저장소에서 가져온다
pnpm preview    # http://127.0.0.1:4329/wiki-editor/
pnpm preview --host=0.0.0.0 --port=4329  # 같은 네트워크의 다른 컴퓨터에서 열 때
pnpm dev        # 고치면서 볼 때
```

상대 경로로 빌드하므로 `dist/`를 어느 하위 경로에 두어도 열립니다.

## 검사

`test:ui`, `parity`, `measure`, `shots`는 `pnpm build` 뒤에 실행하고 `CHROME_PATH`가 필요합니다.

| 명령 | 하는 일 |
|---|---|
| `pnpm check`, `pnpm test` | 타입 검사, 단위 검사 |
| `pnpm test:ui` | 보안, 한국어 입력, 줄 번호, 문법 색, 경로 고르기, 이미지, 단축키, 저장, 키보드, 대비를 Chrome에서 검사. 이름 일부를 붙이면 그 검사만 실행 |
| `pnpm parity` | 모든 글의 미리보기 HTML과 예시 글의 모양을 위키 빌드와 비교. 최상위에서 `pnpm build`를 먼저 한다 |
| `pnpm measure` | 입력과 미리보기에 걸린 시간, 처음 여는 데 받는 용량 |
| `pnpm shots` | `tmp/shots`에 화면 저장 |
| `node scripts/dist-hashes.ts write 이름.json` | 위키 빌드의 해시 기록. `compare 이름.json`은 지금 빌드와 비교한다 |

## 구조

| 위치 | 내용 |
|---|---|
| `src/editor/` | CodeMirror 설정, 문법 색과 코드 언어, `/` 메뉴, 넣기, 한국어 조합 처리 |
| `src/preview/` | Web Worker 변환, 격리한 iframe, 스크롤 맞춤 |
| `src/post/` | 글 파일 읽고 쓰기, 임시 저장, 이미지 줄이기, 입력 안내 |
| `src/ui/`, `src/App.tsx` | 화면 |
| `server/ai/` | 번역, 추천, 초안, 다듬기 함수. 편집기 화면에는 아직 연결하지 않았다. [server/ai/README.md](server/ai/README.md) |
| `scripts/prepare.ts` | 위키에서 글꼴, 이미지, 글 목록을 가져와 `.generated/`에 쓴다 |

## 경로 칸

- 폴더를 단계별로 고르거나 직접 씁니다. `dev/Mon`처럼 치는 동안에는 마지막 부분으로 `dev` 아래의 폴더를 찾고, 맞는 폴더가 없으면 파일 이름으로 봅니다. 폴더 이름과 `src/data/categories.ts`의 한국어, 영어 이름으로 찾습니다.
- 글 수는 하위 폴더의 글을 더한 값이고 번역은 원문과 함께 1개로 셉니다.
- `PathPicker`는 값을 갖고 있지 않습니다. 밖에서 `value`를 바꾸면 단계와 목록이 따라갑니다.

## 위키에서 불러 쓰는 파일

markdown 변환은 `@dev-wiki/markdown` 패키지로 씁니다. 아래는 위키가 주인이라 패키지로 옮기지 않고 상대 경로로 읽는 파일입니다. 옮기거나 내보내는 이름을 바꾸면 편집기도 고쳐야 합니다.

| 파일 | 쓰는 곳 |
|---|---|
| `src/lib/markdown.ts` | 미리보기 변환. 위키의 언어, 문구, 주소를 패키지에 넣는다 |
| `src/i18n/langs.ts`, `src/i18n/ui.ts` | 언어 목록과 이름, 미리보기 버튼의 문구 |
| `src/data/categories.ts`, `src/data/image-sizes.json` | 분류 이름, 외부 이미지의 크기 |
| `src/lib/site-index.ts`, `src/lib/text.ts`, `src/lib/urls.ts` | 폴더 계산, 읽는 시간, 글 주소 |
| `src/lib/fonts.ts`, `src/styles/code-font.css`, `src/assets/fonts/wikimono/` | `scripts/prepare.ts`가 가져오는 글꼴 |
| `src/styles/`의 `base`, `categories`, `layout`, `list`, `markdown`, `narrow`, `post`, `profile`, `tokens` | 미리보기의 스타일. `base`와 `tokens`는 편집기 화면에도 쓴다 |
| `src/scripts/mermaid.ts` | 도표 |
| `site.config.ts` | 위키의 실제 주소 |
| `scripts/authoring/repo.ts`, `scripts/authoring/text-rules.ts`, `scripts/serve.ts` | 글 읽기, 태그와 길이 기준, `pnpm preview` |
| `src/content/posts/`, `public/files/`, `public/logo-mark.svg` | 글 목록, 예시 글, 이미지 |
| `scripts/authoring/new.ts`, `tests/ui/audit.ts`, `tests/fixtures/posts/` | 검사에서만 |

`src/preview/frame/wide.ts`는 넓은 코드와 표를 처리하는 코드로 위키의 `src/scripts/post.ts`와 겹칩니다. `post.ts`는 불러오는 순간 페이지 전체에서 실행되어 그대로 쓸 수 없습니다. 공통 부분을 별도 파일로 나누면 위키의 글 페이지 스크립트 내용과 파일 이름이 바뀌므로 합치지 않았습니다. 한쪽의 `markEdge`를 고치면 다른 쪽도 고칩니다.

## 문법 색

색은 `src/app.css`의 `--syn-*`, 적용하는 곳은 `src/editor/highlight.ts`입니다. 색조는 미리보기의 코드 테마(`packages/markdown/src/rehype-wiki.ts`의 `THEMES`)에 맞췄습니다. 본문 글자에는 색을 쓰지 않습니다.

| 토큰 | markdown | 코드 |
|---|---|---|
| `--syn-blue` | 제목 | 문자열, 숫자, 상수 |
| `--syn-purple` | 링크 글자, 이미지, 각주 | 함수, 명령 |
| `--syn-orange` | 줄 앞의 기호: 목록, 할 일, 인용 | 타입, 애너테이션, 셸 변수 |
| `--syn-green` | markdown이 아닌 것: HTML 태그, 수식, 코드의 언어 이름 | 태그, JSON과 YAML의 키, 추가한 행 |
| `--syn-red` | | 키워드, 삭제한 행 |
| `--syn-grey` | 주소, 주석, 나머지 기호 | 주석 |

- 알림 5개는 위키의 `--note`, `--tip`, `--important`, `--warning`, `--caution`을 씁니다.
- 제목 단계는 `#`의 수와 밑줄(1단계 두 줄, 2단계 굵게, 3단계 가늘게, 4단계부터 없음)로 구분합니다. 글자 크기를 바꾸면 줄 높이가 달라져 줄 번호와 스크롤 맞춤이 어긋납니다.
- 색이나 바탕을 바꾸면 `pnpm test:ui highlight`로 대비를 확인합니다. 모든 색을 모든 바탕(편집기, 코드, 인라인 코드, 선택 영역, 찾은 글자) 위에서 재고 4.5:1보다 낮으면 실패합니다.

### 코드의 언어

`src/editor/languages.ts`에 있는 언어만 강조합니다. bash, java, kotlin, python, mermaid, json, javascript, typescript, tsx, yaml, nginx, xml, sql, dockerfile, diff, c, cpp, html, css와 줄인 이름(`sh`, `kt`, `py`, `js`, `ts`, `yml` 등)입니다. `text`와 목록에 없는 언어는 그대로 둡니다.

- `@codemirror/language-data` 대신 직접 골랐습니다. `language-data`는 언어가 100개가 넘어 빌드 파일이 그만큼 늘고, mermaid가 없습니다. 이름의 일부만 같아도 언어로 보는 CodeMirror의 검색도 쓰지 않습니다.
- 언어 파일은 글에 그 언어가 나올 때 받습니다. javascript, typescript, html, css는 `@codemirror/lang-markdown`이 글 속 HTML을 읽는 데 쓰므로 처음부터 들어 있습니다.
- `@codemirror/lang-*`, `@codemirror/legacy-modes`, `@lezer/*`는 모두 MIT 라이선스입니다. mermaid는 `src/editor/mermaid.ts`에 직접 만들었습니다.

## 꼭 지킬 것

- 변환은 `packages/markdown`과 위키의 `src/lib/markdown.ts`를, 스타일과 도표는 `src/styles`, `src/scripts/mermaid.ts`를 불러 씁니다. 복사하지 않습니다.
- 미리보기 iframe에 `allow-same-origin`을 넣지 않습니다. 글 속 HTML이 편집기와 저장한 글에 닿게 됩니다.
- 글을 바꾸는 기능은 `whenSettled()`를 거칩니다. 한글을 조합하는 중에 문서를 바꾸면 글자가 깨집니다.
- HTTPS가 아닌 주소에서도 열리므로 `navigator.clipboard`, `crypto.randomUUID`처럼 보안 컨텍스트가 필요한 API를 쓰지 않습니다.
