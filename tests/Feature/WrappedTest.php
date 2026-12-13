<?php

namespace Tests\Feature;

use App\Models\Profile;
use App\Models\User;
use App\Services\CardCapture;
use App\Services\GithubWrapped;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * `/{slug}/{year}`: the yearly recap under an existing card.
 *
 * preventStrayRequests carries the "never generates a card" claim: the only outbound call any of
 * these may make is the faked GraphQL one.
 */
class WrappedTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        config(['pokehub.github_token' => 'test-token']);
    }

    private function cached(string $login = 'torvalds', int $joined = 2011): Profile
    {
        return Profile::create([
            'login' => $login,
            'github_json' => ['login' => $login, 'name' => 'Linus Torvalds', 'top_lang' => 'C', 'join_year' => $joined],
            'card_json' => ['ai' => null],
            'fetched_at' => 0,
        ]);
    }

    /** @param array<string, int> $days date => count */
    private function collection(array $days, array $repos = []): array
    {
        return [
            'totalCommitContributions' => 40,
            'totalPullRequestContributions' => 5,
            'totalPullRequestReviewContributions' => 3,
            'totalIssueContributions' => 2,
            'totalRepositoryContributions' => 1,
            'repositoryContributions' => ['nodes' => [
                ['repository' => ['stargazerCount' => 12, 'isPrivate' => false, 'isFork' => false]],
                ['repository' => ['stargazerCount' => 5, 'isPrivate' => false, 'isFork' => false]],
                ['repository' => ['stargazerCount' => 900, 'isPrivate' => true, 'isFork' => false]],
                ['repository' => ['stargazerCount' => 70, 'isPrivate' => false, 'isFork' => true]],
            ]],
            'contributionCalendar' => [
                'totalContributions' => array_sum($days),
                'weeks' => [['contributionDays' => array_map(
                    fn ($date, $n) => ['date' => $date, 'contributionCount' => $n],
                    array_keys($days),
                    $days,
                )]],
            ],
            'commitContributionsByRepository' => $repos,
        ];
    }

    private function repo(string $name, ?string $lang, int $commits, bool $private = false): array
    {
        return [
            'repository' => ['nameWithOwner' => $name, 'isPrivate' => $private, 'primaryLanguage' => $lang ? ['name' => $lang] : null],
            'contributions' => ['totalCount' => $commits],
        ];
    }

    public function test_the_summary_reads_streaks_peaks_and_languages_off_the_calendar()
    {
        // 2024 is a leap year. Mar 4-6 is the longest run (3), Sunday Mar 10 the single biggest day.
        $s = app(GithubWrapped::class)->summarize($this->collection(
            ['2024-01-01' => 1, '2024-01-02' => 1, '2024-03-04' => 2, '2024-03-05' => 2, '2024-03-06' => 2, '2024-03-10' => 9, '2024-12-31' => 1],
            [
                $this->repo('me/secret', 'Rust', 500, private: true),
                $this->repo('me/small', 'Go', 10),
                $this->repo('me/big', 'C', 30),
                $this->repo('me/docs', null, 7),
            ],
        ), 2024);

        $this->assertCount(366, $s['days']);
        $this->assertSame(1, $s['days'][365]);
        $this->assertSame(18, $s['total']);
        $this->assertSame(7, $s['active_days']);
        $this->assertSame([3, '2024-03-04', '2024-03-06'], [$s['streak'], $s['streak_from'], $s['streak_to']]);
        $this->assertSame(3, $s['best_month']);
        $this->assertSame(0, $s['best_weekday']); // Sunday, carried by Mar 10
        $this->assertSame(['date' => '2024-03-10', 'count' => 9], $s['best_day']);
        // The private repo leaks neither its name nor its language.
        $this->assertSame([['name' => 'C', 'pct' => 75], ['name' => 'Go', 'pct' => 25]], $s['langs']);
        $this->assertSame(['name' => 'me/big', 'commits' => 30], $s['top_repo']);
        $this->assertSame('Youngster', $s['rank']);
        // Stars on the year's new repos, never a private one's or a fork's.
        $this->assertSame(17, $s['stars']);
    }

    public function test_an_empty_year_has_no_peaks()
    {
        $s = app(GithubWrapped::class)->summarize($this->collection([]), 2023);

        $this->assertSame([0, null, null, null, null], [$s['streak'], $s['streak_from'], $s['best_month'], $s['best_weekday'], $s['best_day']]);
        $this->assertSame([], $s['langs']);
        $this->assertNull($s['top_repo']);
    }

    public function test_ranks_climb_with_contributions()
    {
        $w = app(GithubWrapped::class);

        $this->assertSame(['Youngster', 'Ace Trainer', 'Gym Leader', 'Elite Four', 'Champion'], array_map([$w, 'rank'], [99, 100, 500, 1500, 4000]));
    }

    public function test_a_cached_card_has_a_wrapped_page_for_this_year()
    {
        $this->cached();
        $year = (int) date('Y');
        Http::fake([
            'api.github.com/graphql' => Http::response(['data' => ['user' => ['contributionsCollection' => $this->collection(["{$year}-01-02" => 4])]]]),
            'api.github.com/search/issues*' => Http::response(['total_count' => 10]),
        ]);

        $this->get("/torvalds/{$year}")
            ->assertOk()
            ->assertInertia(fn ($page) => $page->component('wrapped')
                ->where('year', $year)
                ->where('stats.total', 4)
                ->where('stats.commits', 40)
                ->where('stats.issues_received', 10)
                ->where('years.0', $year)
                ->where('frame', null));

        Http::assertSent(fn ($r) => ($r['variables']['login'] ?? null) === 'torvalds' && $r['variables']['from'] === "{$year}-01-01T00:00:00Z");
        // Issues others opened on their repos, not the ones they opened themselves.
        Http::assertSent(fn ($r) => str_contains(urldecode($r->url()), "user:torvalds type:issue created:{$year}-01-01..{$year}-12-31 -author:torvalds"));
    }

    public function test_the_card_page_defers_this_years_numbers()
    {
        $this->cached();
        $year = (int) date('Y');
        Http::fake(['api.github.com/graphql' => Http::response(['data' => ['user' => ['contributionsCollection' => $this->collection(["{$year}-01-02" => 4])]]])]);

        // The first visit carries the card only; the year arrives on the deferred follow-up.
        $this->get('/torvalds')
            ->assertOk()
            ->assertInertia(fn ($page) => $page->component('public-card')
                ->missing('wrapped')
                ->loadDeferredProps(fn ($reload) => $reload->where('wrapped.year', $year)->where('wrapped.stats.total', 4)));
    }

    public function test_the_frame_query_is_only_honoured_for_a_known_layout()
    {
        $this->cached();
        Http::fake(['api.github.com/graphql' => Http::response(['data' => ['user' => ['contributionsCollection' => $this->collection([])]]])]);
        $year = (int) date('Y');

        $this->get("/torvalds/{$year}?frame=story")->assertInertia(fn ($page) => $page->where('frame', 'story'));
        $this->get("/torvalds/{$year}?frame=<script>")->assertInertia(fn ($page) => $page->where('frame', null));
        $this->get("/torvalds/{$year}?frame[]=story")->assertInertia(fn ($page) => $page->where('frame', null));
    }

    public function test_years_outside_the_account_are_not_found()
    {
        $this->cached(joined: 2020);

        $this->get('/torvalds/2019')->assertNotFound();
        $this->get('/torvalds/'.((int) date('Y') + 1))->assertNotFound();
    }

    public function test_no_card_means_no_wrapped_and_no_generation()
    {
        $this->get('/nobody/'.date('Y'))->assertNotFound();
        $this->get('/nobody/'.date('Y').'/story.png')->assertNotFound();
    }

    public function test_a_hidden_card_hides_its_wrapped_too()
    {
        $this->cached();
        User::factory()->create(['github_login' => 'torvalds', 'slug' => 'torvalds', 'is_public' => false]);

        $this->get('/torvalds/'.date('Y'))->assertNotFound();
    }

    public function test_without_a_token_the_page_still_renders_and_the_image_says_so()
    {
        $this->cached();
        config(['pokehub.github_token' => '']);

        $this->get('/torvalds/'.date('Y'))->assertOk()->assertInertia(fn ($page) => $page->where('stats', null));
        $this->get('/torvalds/'.date('Y').'/wide.png')->assertStatus(503);
    }

    public function test_theme_and_mode_fall_back_to_the_defaults()
    {
        $this->cached();
        Http::fake(['api.github.com/graphql' => Http::response(['data' => ['user' => ['contributionsCollection' => $this->collection([])]]])]);
        $year = (int) date('Y');

        $this->get("/torvalds/{$year}?theme=dex&mode=light")->assertInertia(fn ($page) => $page->where('theme', 'dex')->where('mode', 'light'));
        $this->get("/torvalds/{$year}?theme=nope&mode[]=x")->assertInertia(fn ($page) => $page->where('theme', 'holo')->where('mode', 'dark'));
        $this->get("/torvalds/{$year}?frame=wide&video=1")->assertInertia(fn ($page) => $page->where('video', false));
        $this->get("/torvalds/{$year}?frame=story&video=1")->assertInertia(fn ($page) => $page->where('video', true));
    }

    public function test_the_video_reports_progress_until_it_exists_and_is_story_only()
    {
        $this->cached();
        Http::fake(['api.github.com/graphql' => Http::response(['data' => ['user' => ['contributionsCollection' => $this->collection([])]]])]);
        $year = (int) date('Y');
        $this->mock(CardCapture::class)->shouldReceive('wrappedVideo')
            ->withArgs(fn ($slug, $y, $theme, $mode) => [$slug, $y, $theme, $mode] === ['torvalds', $year, 'classic', 'light'])
            ->andReturn([null, 42]);

        $this->get("/torvalds/{$year}/story.mp4?theme=classic&mode=light")
            ->assertStatus(202)
            ->assertJson(['status' => 'rendering', 'progress' => 42]);
        $this->get("/torvalds/{$year}/wide.mp4")->assertNotFound();
    }
}
