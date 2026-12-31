import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

const folder = new URL('../.github/workflows/', import.meta.url);
/** Each job of a workflow, with the lines above the jobs, whose permissions it gets if it has none of its own. */
const jobsOf = (file) => {
  const [top, below] = readFileSync(new URL(file, folder), 'utf8').split(/^jobs:\n/m);
  return below
    .split(/^(?= {2}[\w-]+:\n)/m)
    .filter((job) => job.includes('steps:'))
    .map((job) => ({
      name: `${file}: ${job.trim().split(':')[0]}`,
      job: /^ {4}permissions:/m.test(job) ? job : top + job,
    }));
};
const jobs = readdirSync(folder).flatMap(jobsOf);

it.each(jobs)('$name can’t both run packages from npm and write to the repository', ({ job }) => {
  expect(/npm (ci|i|install)\b/.test(job) && /(contents|packages): write|write-all/.test(job)).toBe(false);
});
it.each(jobs)('$name uses only fixed versions of other people’s actions', ({ job }) => {
  for (const [, action] of job.matchAll(/uses: (\S+)/g)) expect(action).toMatch(/@[0-9a-f]{40}$/);
});
