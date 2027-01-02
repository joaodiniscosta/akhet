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
it.each(jobs.filter(({ job }) => /contents: write/.test(job)))(
  '$name doesn’t unpack what another job made over the repository',
  ({ job }) => {
    const downloads = job.match(/download-artifact@.*\n.*/g);
    expect(downloads).not.toBeNull();
    for (const one of downloads) expect(one).toContain("path: '${{ runner.temp }}/");
  },
);
it.each(jobs)('$name runs nothing while it installs packages', ({ job }) => {
  for (const [line] of job.matchAll(/npm (ci|i|install)\b.*/g)) expect(line).toContain('--ignore-scripts');
});

it('nothing is published unless every test passed', () => {
  const [, below] = readFileSync(new URL('deploy.yml', folder), 'utf8').split(/^jobs:\n/m);
  const all = Object.fromEntries(below.split(/^(?= {2}[\w-]+:\n)/m).map((job) => [job.trim().split(':')[0], job]));
  const after = ['ready', 'deploy', 'published'];
  const needed = all.ready.match(/needs: \[(.*)\]/)[1].split(', ');
  const tests = Object.keys(all).filter((name) => /^[\w-]+$/.test(name) && !after.includes(name));
  expect(needed.sort()).toEqual(tests.sort());
  expect(all.ready).toContain('if: always()'); // skipped would count as passed
  expect(all.deploy).toMatch(/needs: ready\n/);
  expect(all.deploy).toMatch(/needs\.ready\.result == 'success' && github\.ref == 'refs\/heads\/main'/);
});
