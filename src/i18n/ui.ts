// Every UI text in every language. `$` is replaced by a value with `fill()`.
import type { Lang } from './langs.ts';

export interface Ui {
  siteName: string;
  author: string;
  // navigation
  skip: string;
  language: string;
  categories: string;
  path: string;
  all: string;
  tags: string;
  pages: string;
  previous: string;
  next: string;
  // lists
  allPosts: string;
  count: string;
  newestFirst: string;
  languages: string;
  koreanOnly: string;
  koreanAll: string;
  empty: string;
  page: string;
  below: string;
  // post
  published: string;
  updated: string;
  readingTime: string;
  minutes: string;
  series: string;
  seriesPart: string;
  toc: string;
  close: string;
  backlinks: string;
  related: string;
  // search
  search: string;
  searchPosts: string;
  searchRecent: string;
  searchFound: string;
  searchNone: string;
  /** Nothing contains $1, these are the results for $2 */
  searchInstead: string;
  /** Before a suggested word */
  searchMaybe: string;
  searchMore: string;
  searchInKorean: string;
  searchLoading: string;
  searchError: string;
  // markdown
  copy: string;
  copyOk: string;
  copyFailed: string;
  wrap: string;
  table: string;
  figure: string;
  code: string;
  footnotes: string;
  footnoteBack: string;
  alerts: { note: string; tip: string; important: string; warning: string; caution: string };
  // share
  share: string;
  copyLink: string;
  shareX: string;
  shareLinkedIn: string;
  linkCopied: string;
  linkFailed: string;
  // theme
  dark: string;
  light: string;
  // profile
  profile: string;
  /** Said after the name of a link that opens a new window. src/styles/base.css has it for links in posts */
  newWindow: string;
  /** The markdown file of a post on GitHub: short on the page, in full for the tooltip and a screen reader */
  source: string;
  sourceOnGitHub: string;
  resume: string;
  mail: string;
  // 404
  notFound: string;
  notFoundText: string;
  notFoundSearching: string;
  home: string;
}

export const SITE_TITLE = '요우데브위키 | YOWU DEV WIKI';

export const UI: Record<Lang, Ui> = {
  ko: {
    siteName: '요우데브위키',
    author: '유용우',
    skip: '본문으로 건너뛰기',
    language: '언어',
    categories: '분류',
    path: '분류 경로',
    all: '전체',
    tags: '태그',
    pages: '페이지',
    previous: '이전',
    next: '다음',
    allPosts: '모든 글',
    count: '$편',
    newestFirst: '최신순',
    languages: '$개 언어',
    koreanOnly: '한국어로만 읽을 수 있는 글 $편',
    koreanAll: '한국어 목록 전체 보기',
    empty: '이 분류에는 글이 없습니다.',
    page: '$쪽',
    below: '이 분류의 글',
    published: '발행',
    updated: '수정',
    readingTime: '읽는 시간',
    minutes: '$분',
    series: '시리즈',
    seriesPart: '$2편 중 $1편',
    toc: '목차',
    close: '닫기',
    backlinks: '이 글을 링크한 글',
    related: '관련 글',
    search: '검색',
    searchPosts: '글 검색',
    searchRecent: '최근 글',
    searchFound: '글 $편',
    searchNone: '‘$’을(를) 찾지 못했습니다. 검색어를 줄이거나 바꿔 보세요.',
    searchInstead: '‘$1’이(가) 있는 글이 없어 ‘$2’의 결과를 보여 줍니다.',
    searchMaybe: '이 말을 찾으셨나요?',
    searchMore: '더 보기 ($)',
    searchInKorean: '한국어 글',
    searchLoading: '검색 색인을 불러오고 있습니다.',
    searchError: '검색 색인을 불러오지 못했습니다. 페이지를 새로고침하세요.',
    copy: '복사',
    copyOk: '복사됨',
    copyFailed: '복사 실패',
    wrap: '줄바꿈',
    table: '표',
    figure: '도표',
    code: '코드',
    footnotes: '각주',
    footnoteBack: '본문으로 돌아가기',
    alerts: { note: '참고', tip: '팁', important: '중요', warning: '주의', caution: '경고' },
    profile: '글쓴이 링크',
    newWindow: '새 창',
    source: '원본',
    sourceOnGitHub: 'GitHub에서 원본 마크다운 보기',
    share: '공유',
    copyLink: '링크 복사',
    shareX: 'X에 공유',
    shareLinkedIn: 'LinkedIn에 공유',
    linkCopied: '링크를 복사했습니다',
    linkFailed: '복사하지 못했습니다. 주소창의 링크를 복사하세요',
    dark: '어두운 화면으로 바꾸기',
    light: '밝은 화면으로 바꾸기',
    resume: '이력서',
    mail: '이메일',
    notFound: '페이지를 찾을 수 없습니다',
    notFoundText: '주소가 바뀌었거나 삭제된 글입니다. 주소를 확인하거나 첫 페이지에서 찾아보세요.',
    notFoundSearching: '옮겨진 주소를 찾고 있습니다.',
    home: '첫 페이지로',
  },
  en: {
    siteName: 'YOWU DEV WIKI',
    author: 'Yowu Yu',
    skip: 'Skip to content',
    language: 'Language',
    categories: 'Topics',
    path: 'Topic path',
    all: 'All',
    tags: 'Tags',
    pages: 'Pages',
    previous: 'Previous',
    next: 'Next',
    allPosts: 'All posts',
    count: '$ {post|posts}',
    newestFirst: 'newest first',
    languages: '$ languages',
    koreanOnly: '$ {post|posts} available only in Korean',
    koreanAll: 'See the full list in Korean',
    empty: 'There are no posts in this topic.',
    page: 'page $',
    below: 'Posts in this topic',
    published: 'Published',
    updated: 'Updated',
    readingTime: 'Reading time',
    minutes: '$ min',
    series: 'Series',
    seriesPart: 'Part $1 of $2',
    toc: 'Contents',
    close: 'Close',
    backlinks: 'Posts that link here',
    related: 'Related posts',
    search: 'Search',
    searchPosts: 'Search posts',
    searchRecent: 'Recent posts',
    searchFound: 'Posts found: $',
    searchNone: 'Nothing matches “$”. Try fewer or different words.',
    searchInstead: 'No post contains “$1”. Showing results for “$2”.',
    searchMaybe: 'Did you mean',
    searchMore: 'Show more ($)',
    searchInKorean: 'In Korean',
    searchLoading: 'Loading the search index.',
    searchError: 'The search index did not load. Refresh the page.',
    copy: 'Copy',
    copyOk: 'Copied',
    copyFailed: 'Failed',
    wrap: 'Wrap',
    table: 'Table',
    figure: 'Diagram',
    code: 'Code',
    footnotes: 'Footnotes',
    footnoteBack: 'Back to text',
    alerts: { note: 'Note', tip: 'Tip', important: 'Important', warning: 'Warning', caution: 'Caution' },
    profile: 'Author links',
    newWindow: 'new window',
    source: 'Source',
    sourceOnGitHub: 'View the markdown source on GitHub',
    share: 'Share',
    copyLink: 'Copy link',
    shareX: 'Share on X',
    shareLinkedIn: 'Share on LinkedIn',
    linkCopied: 'Link copied',
    linkFailed: 'Could not copy. Copy the link from the address bar',
    dark: 'Switch to dark theme',
    light: 'Switch to light theme',
    resume: 'Résumé',
    mail: 'Email',
    notFound: 'Page not found',
    notFoundText: 'The address changed or the post was removed. Check the address, or look for the post on the home page.',
    notFoundSearching: 'Looking for the new address.',
    home: 'Go to the home page',
  },
  ja: {
    siteName: 'YOWU DEV WIKI',
    author: 'Yowu Yu',
    skip: '本文へ移動',
    language: '言語',
    categories: '分類',
    path: '分類の階層',
    all: 'すべて',
    tags: 'タグ',
    pages: 'ページ',
    previous: '前へ',
    next: '次へ',
    allPosts: 'すべての記事',
    count: '$件',
    newestFirst: '新しい順',
    languages: '$言語',
    koreanOnly: '韓国語のみの記事 $件',
    koreanAll: '韓国語の一覧をすべて見る',
    empty: 'この分類には記事がありません。',
    page: '$ページ',
    below: 'この分類の記事',
    published: '公開日',
    updated: '更新日',
    readingTime: '読了時間',
    minutes: '$分',
    series: 'シリーズ',
    seriesPart: '全$2回の第$1回',
    toc: '目次',
    close: '閉じる',
    backlinks: 'この記事にリンクしている記事',
    related: '関連記事',
    search: '検索',
    searchPosts: '記事を検索',
    searchRecent: '最近の記事',
    searchFound: '記事 $件',
    searchNone: '「$」に一致する記事はありません。語を減らすか、別の語で検索してください。',
    searchInstead: '「$1」を含む記事がないため、「$2」の結果を表示しています。',
    searchMaybe: 'もしかして',
    searchMore: 'もっと見る ($)',
    searchInKorean: '韓国語の記事',
    searchLoading: '検索インデックスを読み込んでいます。',
    searchError: '検索インデックスを読み込めませんでした。ページを再読み込みしてください。',
    copy: 'コピー',
    copyOk: 'コピー済み',
    copyFailed: '失敗',
    wrap: '折り返し',
    table: '表',
    figure: '図',
    code: 'コード',
    footnotes: '脚注',
    footnoteBack: '本文に戻る',
    alerts: { note: '参考', tip: 'ヒント', important: '重要', warning: '注意', caution: '警告' },
    profile: '著者のリンク',
    newWindow: '新しいウィンドウ',
    source: '原文',
    sourceOnGitHub: 'GitHubで原文のMarkdownを見る',
    share: '共有',
    copyLink: 'リンクをコピー',
    shareX: 'X で共有',
    shareLinkedIn: 'LinkedIn で共有',
    linkCopied: 'リンクをコピーしました',
    linkFailed: 'コピーできませんでした。アドレスバーからコピーしてください',
    dark: 'ダークテーマに切り替え',
    light: 'ライトテーマに切り替え',
    resume: '履歴書',
    mail: 'メール',
    notFound: 'ページが見つかりません',
    notFoundText: 'アドレスが変わったか、記事が削除されました。アドレスを確認するか、トップページから探してください。',
    notFoundSearching: '新しいアドレスを探しています。',
    home: 'トップページへ',
  },
  zh: {
    siteName: 'YOWU DEV WIKI',
    author: 'Yowu Yu',
    skip: '跳到正文',
    language: '语言',
    categories: '分类',
    path: '分类路径',
    all: '全部',
    tags: '标签',
    pages: '页码',
    previous: '上一页',
    next: '下一页',
    allPosts: '所有文章',
    count: '$篇',
    newestFirst: '最新优先',
    languages: '$种语言',
    koreanOnly: '仅有韩语版的文章 $篇',
    koreanAll: '查看完整的韩语列表',
    empty: '该分类下没有文章。',
    page: '第$页',
    below: '该分类的文章',
    published: '发布',
    updated: '更新',
    readingTime: '阅读时间',
    minutes: '$分钟',
    series: '系列',
    seriesPart: '共$2篇，第$1篇',
    toc: '目录',
    close: '关闭',
    backlinks: '链接到本文的文章',
    related: '相关文章',
    search: '搜索',
    searchPosts: '搜索文章',
    searchRecent: '最近的文章',
    searchFound: '$篇文章',
    searchNone: '没有与“$”匹配的文章。请减少关键词或换一个词。',
    searchInstead: '没有包含“$1”的文章，显示“$2”的结果。',
    searchMaybe: '您要找的是不是',
    searchMore: '显示更多 ($)',
    searchInKorean: '韩语文章',
    searchLoading: '正在加载搜索索引。',
    searchError: '搜索索引加载失败，请刷新页面。',
    copy: '复制',
    copyOk: '已复制',
    copyFailed: '复制失败',
    wrap: '换行',
    table: '表格',
    figure: '图表',
    code: '代码',
    footnotes: '脚注',
    footnoteBack: '返回正文',
    alerts: { note: '说明', tip: '提示', important: '重要', warning: '注意', caution: '警告' },
    profile: '作者链接',
    newWindow: '新窗口',
    source: '源文件',
    sourceOnGitHub: '在 GitHub 查看 Markdown 源文件',
    share: '分享',
    copyLink: '复制链接',
    shareX: '分享到 X',
    shareLinkedIn: '分享到 LinkedIn',
    linkCopied: '链接已复制',
    linkFailed: '复制失败，请从地址栏复制链接',
    dark: '切换到深色主题',
    light: '切换到浅色主题',
    resume: '简历',
    mail: '邮箱',
    notFound: '找不到页面',
    notFoundText: '地址已更改，或文章已删除。请检查地址，或从首页查找。',
    notFoundSearching: '正在查找新地址。',
    home: '返回首页',
  },
  es: {
    siteName: 'YOWU DEV WIKI',
    author: 'Yowu Yu',
    skip: 'Ir al contenido',
    language: 'Idioma',
    categories: 'Temas',
    path: 'Ruta de temas',
    all: 'Todo',
    tags: 'Etiquetas',
    pages: 'Páginas',
    previous: 'Anterior',
    next: 'Siguiente',
    allPosts: 'Todos los artículos',
    count: '$ {artículo|artículos}',
    newestFirst: 'más recientes primero',
    languages: '$ idiomas',
    koreanOnly: '$ {artículo|artículos} solo en coreano',
    koreanAll: 'Ver la lista completa en coreano',
    empty: 'No hay artículos en este tema.',
    page: 'página $',
    below: 'Artículos de este tema',
    published: 'Publicado',
    updated: 'Actualizado',
    readingTime: 'Lectura',
    minutes: '$ min',
    series: 'Serie',
    seriesPart: 'Parte $1 de $2',
    toc: 'Contenido',
    close: 'Cerrar',
    backlinks: 'Artículos que enlazan aquí',
    related: 'Artículos relacionados',
    search: 'Buscar',
    searchPosts: 'Buscar artículos',
    searchRecent: 'Artículos recientes',
    searchFound: 'Artículos encontrados: $',
    searchNone: 'No hay resultados para «$». Prueba con menos palabras u otras distintas.',
    searchInstead: 'Ningún artículo contiene «$1». Se muestran los resultados de «$2».',
    searchMaybe: 'Quizás quisiste decir',
    searchMore: 'Mostrar más ($)',
    searchInKorean: 'En coreano',
    searchLoading: 'Cargando el índice de búsqueda.',
    searchError: 'No se pudo cargar el índice de búsqueda. Recarga la página.',
    copy: 'Copiar',
    copyOk: 'Copiado',
    copyFailed: 'Error',
    wrap: 'Ajustar',
    table: 'Tabla',
    figure: 'Diagrama',
    code: 'Código',
    footnotes: 'Notas',
    footnoteBack: 'Volver al texto',
    alerts: { note: 'Nota', tip: 'Consejo', important: 'Importante', warning: 'Advertencia', caution: 'Precaución' },
    profile: 'Enlaces del autor',
    newWindow: 'ventana nueva',
    source: 'Fuente',
    sourceOnGitHub: 'Ver el Markdown original en GitHub',
    share: 'Compartir',
    copyLink: 'Copiar enlace',
    shareX: 'Compartir en X',
    shareLinkedIn: 'Compartir en LinkedIn',
    linkCopied: 'Enlace copiado',
    linkFailed: 'No se pudo copiar. Copia el enlace de la barra de direcciones',
    dark: 'Cambiar al tema oscuro',
    light: 'Cambiar al tema claro',
    resume: 'Currículum',
    mail: 'Correo',
    notFound: 'Página no encontrada',
    notFoundText: 'La dirección cambió o el artículo se eliminó. Revisa la dirección o búscalo en la página de inicio.',
    notFoundSearching: 'Buscando la nueva dirección.',
    home: 'Ir a la página de inicio',
  },
};

/** `fill('$ {post|posts}', 3)` or `fill('Part $1 of $2', 1, 6)` */
export function fill(template: string, ...values: (string | number)[]): string {
  const text = template.replace(/\{([^|}]*)\|([^}]*)\}/g, (_, one: string, many: string) => (values[0] === 1 ? one : many));
  if (/\$\d/.test(text)) return text.replace(/\$(\d)/g, (_, n: string) => String(values[Number(n) - 1] ?? ''));
  return text.replace('$', () => String(values[0] ?? ''));
}
