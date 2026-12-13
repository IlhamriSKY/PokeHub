<?php

namespace App\Services;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * One developer's year on GitHub, for the Wrapped page and its story/embed images.
 *
 * GraphQL rather than REST: `contributionsCollection` is the only API that answers "what did this
 * account do in 2026" in one request, and it is the same data the profile's contribution calendar
 * draws. It refuses anonymous callers, so Wrapped needs GITHUB_TOKEN where the card only wanted one
 * for the rate limit.
 */
class GithubWrapped
{
    private const QUERY = <<<'GQL'
        query($login: String!, $from: DateTime!, $to: DateTime!) {
          user(login: $login) {
            contributionsCollection(from: $from, to: $to) {
              totalCommitContributions
              totalPullRequestContributions
              totalPullRequestReviewContributions
              totalIssueContributions
              totalRepositoryContributions
              repositoryContributions(first: 100) { nodes { repository { stargazerCount isPrivate isFork } } }
              contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } }
              commitContributionsByRepository(maxRepositories: 25) {
                repository { nameWithOwner isPrivate primaryLanguage { name } }
                contributions { totalCount }
              }
            }
          }
        }
        GQL;

    /** Contributions in the year needed for each trainer rank, highest first. */
    private const RANKS = [4000 => 'Champion', 1500 => 'Elite Four', 500 => 'Gym Leader', 100 => 'Ace Trainer', 0 => 'Youngster'];

    /** The year's stats, or null when GitHub (or the token) is not there to ask. */
    public function forYear(string $login, int $year): ?array
    {
        $login = strtolower($login);
        // A finished year cannot change, so it sits for a month; the running one moves daily.
        $ttl = $year < (int) date('Y') ? now()->addDays(30) : now()->addHours(6);

        // A null result is stored but reads back as a miss, so a GitHub outage is retried next time.
        return Cache::remember("wrapped:v4:{$login}:{$year}", $ttl, fn () => $this->fetch($login, $year));
    }

    private function fetch(string $login, int $year): ?array
    {
        $token = (string) config('pokehub.github_token');
        if ($token === '') {
            return null;
        }

        // The running year stops at now: asking for days that have not happened yet is pointless.
        $to = $year === (int) gmdate('Y') ? gmdate('Y-m-d\TH:i:s\Z') : "{$year}-12-31T23:59:59Z";

        $c = $this->graphql(self::QUERY, ['login' => $login, 'from' => "{$year}-01-01T00:00:00Z", 'to' => $to])['user']['contributionsCollection'] ?? null;
        if (! is_array($c)) {
            return null;
        }

        return $this->summarize($c, $year) + ['issues_received' => $this->issuesReceived($login, $year)];
    }

    /**
     * Issues other people opened on this account's own repos during the year.
     *
     * The contribution calendar only counts issues you OPEN, which reads as 0 for a maintainer
     * whose year was answering them. Search is the only API that can count the other side.
     * Best effort: a failed search prints 0 rather than costing the whole year.
     */
    private function issuesReceived(string $login, int $year): int
    {
        try {
            $res = Http::withToken((string) config('pokehub.github_token'))
                ->withHeaders(['User-Agent' => 'PokeHub'])
                ->connectTimeout(5)
                ->timeout(15)
                ->get('https://api.github.com/search/issues', [
                    'q' => "user:{$login} type:issue created:{$year}-01-01..{$year}-12-31 -author:{$login}",
                    'per_page' => 1,
                ]);
        } catch (Throwable) {
            return 0;
        }

        return $res->successful() ? (int) $res->json('total_count', 0) : 0;
    }

    /** One GraphQL call; its `data`, or null on any failure. */
    private function graphql(string $query, array $variables): ?array
    {
        try {
            $res = Http::withToken((string) config('pokehub.github_token'))
                ->withHeaders(['User-Agent' => 'PokeHub'])
                ->connectTimeout(5)
                ->timeout(20)
                ->post('https://api.github.com/graphql', ['query' => $query, 'variables' => $variables]);
        } catch (Throwable) {
            return null;
        }

        return $res->successful() ? $res->json('data') : null;
    }

    /**
     * Shape a raw contributionsCollection into what the Wrapped frame prints.
     *
     * `days` is one count per day of the year, Jan 1 first, so the heatmap and every "best" below
     * read from the same array the calendar total came from.
     */
    public function summarize(array $c, int $year): array
    {
        $jan1 = gmmktime(0, 0, 0, 1, 1, $year);
        $days = array_fill(0, (int) gmdate('z', gmmktime(0, 0, 0, 12, 31, $year)) + 1, 0);
        foreach ($c['contributionCalendar']['weeks'] ?? [] as $week) {
            foreach ($week['contributionDays'] ?? [] as $d) {
                $i = intdiv(strtotime($d['date'].' UTC') - $jan1, 86400);
                if (isset($days[$i])) {
                    $days[$i] = (int) $d['contributionCount'];
                }
            }
        }

        $longest = $run = $streakEnd = 0;
        $months = array_fill(1, 12, 0);
        $weekdays = array_fill(0, 7, 0);
        foreach ($days as $i => $n) {
            $run = $n > 0 ? $run + 1 : 0;
            if ($run > $longest) {
                [$longest, $streakEnd] = [$run, $i];
            }
            $t = $jan1 + $i * 86400;
            $months[(int) gmdate('n', $t)] += $n;
            $weekdays[(int) gmdate('w', $t)] += $n;
        }
        $date = fn (int $i) => gmdate('Y-m-d', $jan1 + $i * 86400);
        $peak = max($days);

        // Private repositories are dropped by name AND by language: the token may belong to the
        // person being wrapped, and then GitHub hands back repos nobody else is meant to see.
        $repos = array_values(array_filter(
            $c['commitContributionsByRepository'] ?? [],
            fn ($r) => empty($r['repository']['isPrivate']),
        ));
        usort($repos, fn ($a, $b) => ($b['contributions']['totalCount'] ?? 0) <=> ($a['contributions']['totalCount'] ?? 0));

        $byLang = [];
        foreach ($repos as $r) {
            if ($lang = $r['repository']['primaryLanguage']['name'] ?? null) {
                $byLang[$lang] = ($byLang[$lang] ?? 0) + (int) ($r['contributions']['totalCount'] ?? 0);
            }
        }
        arsort($byLang);
        $langSum = max(1, array_sum($byLang));
        $langs = [];
        foreach (array_slice($byLang, 0, 5, true) as $name => $n) {
            // A language that rounds to 0% is noise on a bar nobody can see it on.
            if (($pct = (int) round(100 * $n / $langSum)) > 0) {
                $langs[] = ['name' => (string) $name, 'pct' => $pct];
            }
        }

        $total = (int) ($c['contributionCalendar']['totalContributions'] ?? array_sum($days));

        /*
         * Stars on the repos created this year. GitHub stopped listing stargazers to anyone but
         * the repo's owner in 2026, so "stars received in 2026" across all repos cannot be read;
         * this is the part of it that can.
         */
        $stars = 0;
        foreach ($c['repositoryContributions']['nodes'] ?? [] as $n) {
            $r = $n['repository'] ?? [];
            $stars += empty($r['isPrivate']) && empty($r['isFork']) ? (int) ($r['stargazerCount'] ?? 0) : 0;
        }

        return [
            'total' => $total,
            'commits' => (int) ($c['totalCommitContributions'] ?? 0),
            'prs' => (int) ($c['totalPullRequestContributions'] ?? 0),
            'reviews' => (int) ($c['totalPullRequestReviewContributions'] ?? 0),
            'issues' => (int) ($c['totalIssueContributions'] ?? 0),
            'new_repos' => (int) ($c['totalRepositoryContributions'] ?? 0),
            'stars' => $stars,
            'active_days' => count(array_filter($days)),
            'streak' => $longest,
            'streak_from' => $longest ? $date($streakEnd - $longest + 1) : null,
            'streak_to' => $longest ? $date($streakEnd) : null,
            'best_month' => max($months) > 0 ? array_search(max($months), $months, true) : null,
            'best_weekday' => max($weekdays) > 0 ? array_search(max($weekdays), $weekdays, true) : null,
            'best_day' => $peak > 0 ? ['date' => $date(array_search($peak, $days, true)), 'count' => $peak] : null,
            'langs' => $langs,
            'top_repo' => $repos ? [
                'name' => (string) ($repos[0]['repository']['nameWithOwner'] ?? ''),
                'commits' => (int) ($repos[0]['contributions']['totalCount'] ?? 0),
            ] : null,
            'rank' => $this->rank($total),
            'days' => $days,
        ];
    }

    /**
     * The running year for a login, as the profile page and the landing preview show it, or null
     * when GitHub has no numbers to give.
     *
     * @return array{year: int, stats: array}|null
     */
    public function current(string $login): ?array
    {
        $year = (int) date('Y');
        $stats = $this->forYear($login, $year);

        return $stats === null ? null : ['year' => $year, 'stats' => $stats];
    }

    public function rank(int $total): string
    {
        foreach (self::RANKS as $min => $name) {
            if ($total >= $min) {
                return $name;
            }
        }

        return 'Youngster';
    }
}
