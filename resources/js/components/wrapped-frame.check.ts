/**
 * Self-check for powerLevel, the Wrapped "power level" (CP). Same runner as lib/cardModel.check.ts:
 *
 *   npx esbuild resources/js/components/wrapped-frame.check.ts --bundle --platform=node \
 *     --alias:@=./resources/js --loader:.png=empty --outfile=<tmp>/check.mjs --format=esm && node <tmp>/check.mjs
 *
 * Guards what the frames rely on: an empty year is 0, more work never lowers it, and no year,
 * however big, passes MAX_CP (the gauge would overflow).
 */
import { MAX_CP, powerLevel, type WrappedStats } from '@/components/wrapped-frame';

const year = (n: number): WrappedStats => ({
    total: 10 * n,
    commits: 6 * n,
    prs: n,
    reviews: n,
    issues: n,
    new_repos: Math.ceil(n / 50),
    stars: n,
    active_days: Math.min(365, n),
    streak: Math.min(365, Math.ceil(n / 4)),
    streak_from: null,
    streak_to: null,
    best_month: null,
    best_weekday: null,
    best_day: null,
    langs: [],
    top_repo: null,
    rank: 'Youngster',
    days: [],
});

let failures = 0;
const check = (name: string, cond: boolean) => {
    if (!cond) failures++;
    console[cond ? 'log' : 'error'](`${cond ? 'ok  ' : 'FAIL'}  ${name}`);
};

check('an empty year is 0 CP', powerLevel(year(0)) === 0);
let last = -1;
for (const n of [1, 10, 100, 300, 1000, 5000, 100000]) {
    const cp = powerLevel(year(n));
    check(`${n}: CP ${cp} never falls and stays within ${MAX_CP}`, cp >= last && cp <= MAX_CP);
    last = cp;
}
if (failures) throw new Error(`${failures} failed`);
