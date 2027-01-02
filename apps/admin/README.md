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
| `pnpm test:ui` | 보안, 한국어 입력, 줄 번호, 경로 고르기, 이미지, 단축키, 저장, 키보드, 대비를 Chrome에서 검사. 이름 일부를 붙이면 그 검사만 실행 |
| `pnpm parity` | 모든 글의 미리보기 HTML과 예시 글의 모양을 위키 빌드와 비교. 최상위에서 `pnpm build`를 먼저 한다 |
| `pnpm measure` | 입력과 미리보기에 걸린 시간, 처음 여는 데 받는 용량 |
| `pnpm shots` | `tmp/shots`에 화면 저장 |
| `node scripts/dist-hashes.ts write 이름.json` | 위키 빌드의 해시 기록. `compare 이름.json`은 지금 빌드와 비교한다 |

## 구조

| 위치 | 내용 |
|---|---|
| `src/editor/` | CodeMirror 설정, `/` 메뉴, 넣기, 한국어 조합 처리 |
| `src/preview/` | Web Worker 변환, 격리한 iframe, 스크롤 맞춤 |
| `src/post/` | 글 파일 읽고 쓰기, 임시 저장, 이미지 줄이기, 입력 안내 |
| `src/ui/`, `src/App.tsx` | 화면 |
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

## 꼭 지킬 것

- 변환은 `packages/markdown`과 위키의 `src/lib/markdown.ts`를, 스타일과 도표는 `src/styles`, `src/scripts/mermaid.ts`를 불러 씁니다. 복사하지 않습니다.
- 미리보기 iframe에 `allow-same-origin`을 넣지 않습니다. 글 속 HTML이 편집기와 저장한 글에 닿게 됩니다.
- 글을 바꾸는 기능은 `whenSettled()`를 거칩니다. 한글을 조합하는 중에 문서를 바꾸면 글자가 깨집니다.
- HTTPS가 아닌 주소에서도 열리므로 `navigator.clipboard`, `crypto.randomUUID`처럼 보안 컨텍스트가 필요한 API를 쓰지 않습니다.
