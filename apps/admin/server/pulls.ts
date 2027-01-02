// The pull requests of the admin: their list, their checks, publishing, and what the deployment does afterwards.
import type { Checks, Deployment, Finding, PullBrief, PullDetail, PullList } from './api.ts';
import { check } from './check.ts';
import { OWNER_ID, REPOSITORY } from './config.ts';
import { REPO, type Content, type Snapshot } from './content.ts';
import { ApiError } from './errors.ts';
import { GitHubError, type GitHub } from './github.ts';
import { Recent } from './limits.ts';
import { imageOf, isWritable, postOf } from './paths.ts';

export const PREFIX = 'admin/';
/** The job of .github/workflows/ci.yml that has to pass */
const CHECK = 'checks';
/** The jobs of .github/workflows/deploy.yml. The last one puts the wiki online. */
const DEPLOY = ['scope', 'approve', 'build', 'deploy'];
/** So long after the merge there should be a deployment to see. */
const PATIENCE = 10 * 60_000;

export interface Pull {
  number: number;
  title: string;
  html_url: string;
  state: 'open' | 'closed';
  user: { id: number } | null;
  head: { ref: string; sha: string; repo: { full_name: string } | null };
  base: { ref: string };
  merged_at: string | null;
  merge_commit_sha: string | null;
  /** Only of a single pull request */
  mergeable?: boolean | null;
}
interface CheckRun {
  name: string;
  status: string;
  conclusion: string | null;
  started_at: string | null;
  completed_at: string | null;
  html_url: string | null;
  app: { slug: string } | null;
}
/** What a pull request changes, against the point where it left the main branch */
export interface Difference {
  fork: string;
  files: { file: string; status: string }[];
}

/** A branch of this repository, opened by the owner. A fork can give its branch any name. */
const isOurs = ({ user, head, base }: Pull): boolean =>
  user?.id === OWNER_ID && head.repo?.full_name === `${REPOSITORY.owner}/${REPOSITORY.name}` && head.ref.startsWith(PREFIX) && base.ref === REPOSITORY.main;

export class Pulls {
  readonly #content: Content;
  readonly #differences = new Recent<string, Difference>(60);
  readonly #failures = new Recent<string, Finding[]>(20);

  constructor(content: Content) {
    this.#content = content;
  }

  /** Any other number is treated as if it did not exist. */
  async get(github: GitHub, number: number): Promise<Pull> {
    const pull = await github.find<Pull>(`${REPO}/pulls/${number}`);
    if (!pull || !isOurs(pull)) throw new ApiError('not_found');
    return pull;
  }

  async open(github: GitHub): Promise<Pull[]> {
    const pulls = await github.get<Pull[]>(`${REPO}/pulls?state=open&base=${REPOSITORY.main}&sort=created&direction=desc&per_page=100`);
    return pulls.filter(isOurs);
  }

  async difference(github: GitHub, main: string, head: string): Promise<Difference> {
    const key = `${main}...${head}`;
    const known = this.#differences.get(key);
    if (known) return known;
    const answer = await github.get<{ merge_base_commit: { sha: string }; files?: { filename: string; status: string }[] }>(`${REPO}/compare/${key}`);
    const files = (answer.files ?? []).map(({ filename, status }) => ({ file: filename, status }));
    // The list ends at 300 files. What is not seen cannot be vouched for.
    if (files.length >= 300) files.push({ file: '…', status: 'unknown' });
    return this.#differences.set(key, { fork: answer.merge_base_commit.sha, files });
  }

  /** Two pull requests for one post would end in a conflict. */
  async refuseSecond(github: GitHub, paths: string[], main: string): Promise<void> {
    for (const other of await this.open(github)) {
      const { files } = await this.difference(github, main, other.head.sha);
      if (files.some(({ file }) => paths.includes(postOf(file)?.path ?? ''))) throw new ApiError('pull_exists', { pull: other.number });
    }
  }

  /** The files that the admin would not have written like this */
  foreign({ files }: Difference, head: Snapshot): string[] {
    return files
      .filter(({ file, status }) => !isWritable(file) || !['added', 'modified'].includes(status) || head.files.get(file)?.mode !== '100644')
      .map(({ file }) => file);
  }

  async #runs(github: GitHub, commit: string): Promise<CheckRun[]> {
    const { check_runs: runs } = await github.get<{ check_runs: CheckRun[] }>(`${REPO}/commits/${commit}/check-runs?filter=latest&per_page=100`);
    // Any App may write a check with any name.
    return runs.filter(({ app }) => app?.slug === 'github-actions');
  }

  async checks(github: GitHub, head: string): Promise<Checks> {
    const run = (await this.#runs(github, head)).find(({ name }) => name === CHECK);
    if (!run) return { state: 'wait' };
    const state = run.status === 'completed' ? (run.conclusion === 'success' ? 'pass' : 'fail') : run.status === 'in_progress' ? 'run' : 'wait';
    return { state, ...timesOf([run]) };
  }

  async brief(github: GitHub, pull: Pull, main: string): Promise<PullBrief> {
    const head = pull.head.sha;
    const [difference, snapshot, checks] = await Promise.all([this.difference(github, main, head), this.#content.at(github, head), this.checks(github, head)]);
    return {
      number: pull.number,
      title: pull.title,
      url: pull.html_url,
      head,
      savedAt: snapshot.savedAt,
      posts: difference.files.flatMap(({ file, status }) => {
        const post = postOf(file);
        return post ? [{ ...post, isNew: status === 'added' }] : [];
      }),
      images: difference.files.flatMap(({ file }) => (imageOf(file) ? [file.slice('public'.length)] : [])),
      foreign: this.foreign(difference, snapshot),
      checks,
    };
  }

  async list(github: GitHub): Promise<PullList> {
    const [main, pulls] = await Promise.all([this.#content.main(github), this.open(github)]);
    return { pulls: await Promise.all(pulls.map((pull) => this.brief(github, pull, main))) };
  }

  async detail(github: GitHub, number: number): Promise<PullDetail> {
    const pull = await this.get(github, number);
    const isMerged = pull.merged_at !== null && pull.merge_commit_sha !== null;
    // Against the main branch of today a merged pull request changes nothing, so it is compared with what it was merged into.
    const main = isMerged ? await this.#parent(github, pull.merge_commit_sha!) : await this.#content.main(github);
    const brief = await this.brief(github, pull, main);
    return {
      ...brief,
      state: isMerged ? 'merged' : pull.state,
      merge: pull.mergeable === true ? 'ready' : pull.mergeable === false ? 'conflict' : 'unknown',
      failures: !isMerged && brief.checks.state === 'fail' ? await this.#explain(github, brief.head, main) : [],
      ...(isMerged && { deployment: await this.deployment(github, pull.merge_commit_sha!, pull.merged_at!) }),
    };
  }

  async #parent(github: GitHub, commit: string): Promise<string> {
    const { parents } = await github.get<{ parents: { sha: string }[] }>(`${REPO}/git/commits/${commit}`);
    return parents[0]?.sha ?? commit;
  }

  /**
   * Why the checks failed. Their log needs a permission that the App does not have, so the same rules run here again.
   * Nothing found means that another step failed, such as the tests of the screen.
   */
  async #explain(github: GitHub, head: string, main: string): Promise<Finding[]> {
    const known = this.#failures.get(`${main} ${head}`);
    if (known) return known;
    const { fork, files } = await this.difference(github, main, head);
    const [now, before] = await Promise.all([this.#content.at(github, head), this.#content.at(github, fork)]);
    const [posts, old] = await Promise.all([this.#content.posts(github, now), this.#content.posts(github, before)]);
    const { findings } = await check({
      posts: [...posts],
      publicFiles: publicFiles(now),
      changed: files.filter(({ file }) => postOf(file)).map(({ file }) => [file, old.get(file)]),
      newImages: files.filter(({ file }) => imageOf(file) && now.files.has(file)).map(({ file }) => file),
      saves: [],
      accepted: [],
      now: Date.now(),
    });
    return this.#failures.set(`${main} ${head}`, findings.filter(({ severity }) => severity === 'error'));
  }

  async publish(github: GitHub, number: number, head: string): Promise<void> {
    const pull = await this.get(github, number);
    if (pull.merged_at) return;
    if (pull.state !== 'open') throw new ApiError('pull_closed');
    if (pull.head.sha !== head) throw new ApiError('pull_changed');
    const { checks, foreign } = await this.brief(github, pull, await this.#content.main(github));
    if (foreign.length) throw new ApiError('not_publishable');
    if (checks.state !== 'pass') throw new ApiError('checks_not_passed');
    if (pull.mergeable === false) throw new ApiError('not_mergeable');
    try {
      // GitHub merges this commit or none.
      await github.send('PUT', `${REPO}/pulls/${number}/merge`, { sha: head, merge_method: 'merge' });
    } catch (error) {
      if (!(error instanceof GitHubError)) throw error;
      if (error.isUncertain && (await this.get(github, number)).merged_at) return;
      if (error.answer === 409) throw new ApiError('pull_changed');
      if (error.answer === 405 || error.answer === 422) throw new ApiError('not_mergeable');
      throw error;
    }
  }

  /**
   * The jobs of the deployment are checks of the merged commit, which the App may read. A deployment of a later
   * commit contains this one too, also when GitHub has dropped the one that waited in between.
   */
  async deployment(github: GitHub, commit: string, mergedAt: string): Promise<Deployment> {
    const own = deploymentOf(await this.#runs(github, commit), mergedAt);
    if (own.state === 'live') return own;
    const main = await this.#content.main(github);
    if (main === commit) return own;
    const later = deploymentOf(await this.#runs(github, main), mergedAt);
    return later.state === 'live' || own.state === 'unknown' ? later : own;
  }
}

export const publicFiles = ({ files }: Snapshot): [string, number][] => [...files].filter(([file]) => file.startsWith('public/')).map(([file, { size }]) => [file, size]);

const timesOf = (runs: CheckRun[]): Omit<Checks, 'state'> => {
  const startedAt = runs.flatMap(({ started_at: at }) => at ?? []).sort()[0];
  const ends = runs.map(({ completed_at: at }) => at);
  const completedAt = ends.every((at) => at !== null) ? (ends as string[]).sort().at(-1) : undefined;
  const url = runs.at(-1)?.html_url;
  // Only addresses of GitHub become links.
  return { ...(startedAt && { startedAt }), ...(completedAt && { completedAt }), ...(url?.startsWith('https://github.com/') && { url }) };
};

function deploymentOf(all: CheckRun[], mergedAt: string): Deployment {
  const runs = DEPLOY.flatMap((name) => all.find((run) => run.name === name) ?? []);
  const of = (name: string): CheckRun | undefined => runs.find((run) => run.name === name);
  const isOver = Date.now() - Date.parse(mergedAt) > PATIENCE;
  const state = ((): Deployment['state'] => {
    if (of('deploy')?.conclusion === 'success') return 'live';
    // Another deployment took its place.
    if (runs.some(({ conclusion }) => conclusion === 'cancelled')) return 'unknown';
    if (runs.some(({ conclusion }) => conclusion && !['success', 'skipped', 'neutral'].includes(conclusion))) return 'failed';
    if (of('approve')?.status === 'waiting') return 'approval';
    if (!runs.length) return isOver ? 'unknown' : 'wait';
    if (runs.every(({ status }) => status === 'completed')) return isOver ? 'unknown' : 'run';
    return runs.some(({ status }) => status === 'in_progress' || status === 'completed') ? 'run' : 'wait';
  })();
  return { state, ...(runs.length && timesOf(runs)) };
}
