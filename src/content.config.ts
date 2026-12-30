import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { postSchema } from './lib/post-schema.ts';
import { parseEntryPath } from './lib/site-index.ts';

const posts = defineCollection({
  loader: glob({
    pattern: '**/*.md',
    // The UI tests build the site from their own posts.
    base: process.env.POSTS_DIR || './src/content/posts',
    // The default id is lower-cased and slugified, but old addresses keep their exact spelling.
    generateId: ({ entry }) => {
      const { lang, path } = parseEntryPath(entry);
      return `${lang}/${path}`;
    },
  }),
  schema: postSchema,
});

export const collections = { posts };
