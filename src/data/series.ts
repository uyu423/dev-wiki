import type { Lang } from '../i18n/langs.ts';

// Titles by series id. A series that is not listed is shown under the plain word "Series".
const TITLES: Record<string, Partial<Record<Lang, string>>> = {
  'mongodb-ops': {
    ko: 'MongoDB 샤드 클러스터 쓰기 경로 시리즈',
    en: 'Series: the write path of a MongoDB sharded cluster',
    ja: 'MongoDB シャードクラスターの書き込み経路シリーズ',
    zh: 'MongoDB 分片集群写入路径系列',
    es: 'Serie: la ruta de escritura en un clúster MongoDB con sharding',
  },
};

export const seriesTitle = (id: string, lang: Lang): string | undefined => TITLES[id]?.[lang];
