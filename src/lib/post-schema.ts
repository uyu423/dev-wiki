import { z } from 'astro/zod';

const isoDate = z.union(
  [z.date(), z.iso.datetime().transform((value) => new Date(value))],
  { error: 'must be an ISO date in UTC, e.g. 2022-12-24T05:11:02.000Z' },
);

// Strict: category, language and slug come from the path, so an unknown key is a mistake.
export const postSchema = z
  .strictObject({
    title: z.string().trim().min(1),
    description: z.string(),
    createdAt: isoDate,
    updatedAt: isoDate,
    tags: z.array(
      z
        .string()
        .min(1)
        .refine((tag) => tag === tag.toLowerCase(), { error: 'tags must be lower case' })
        .refine((tag) => !tag.includes('/'), { error: 'tags cannot contain "/"' }),
    ),
    series: z.strictObject({ id: z.string().min(1), order: z.number().int().positive() }).optional(),
    draft: z.boolean().optional(),
  })
  .refine((post) => post.updatedAt >= post.createdAt, {
    path: ['updatedAt'],
    error: 'must not be earlier than createdAt',
  });
