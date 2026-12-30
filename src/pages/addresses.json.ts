import { getIndex } from '../lib/content.ts';

/** Every address of the site. Only the 404 page loads it. */
export const GET = async () => Response.json((await getIndex()).addresses());
