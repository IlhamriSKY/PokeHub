<?php

namespace App\Http\Controllers;

use App\Models\Profile;
use App\Models\ShowcaseCard;
use App\Models\User;
use App\Services\GithubCardService;
use App\Services\GithubWrapped;
use App\Support\CardPayload;
use App\Support\Seo;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Inertia\Inertia;

/**
 * The home page and its showcase.
 *
 * Showcase cards come from already-cached profile rows and are never fetched at render time: a
 * cold fetch is a GitHub call plus an AI call, which the home page should not make a visitor wait
 * for. A login with no cached row is skipped rather than rendered empty.
 */
class LandingController extends Controller
{
    public const CACHE_KEY = 'landing.showcase';

    /** Cards per `/api/deck` batch. */
    private const DECK_BATCH = 8;

    /** Separate from CACHE_KEY on purpose - see pool(). v2: entries carry their card too. */
    public const TRAINERS_KEY = 'landing.trainers.v2';

    public function index()
    {
        $props = $this->props([
            'seo' => Seo::make([
                'title' => config('app.name').' - any GitHub profile as a Pokemon card',
                'description' => 'Look up any GitHub username and get a Pokemon-style trading card built from their public profile. '
                    .'Followers become HP, stars become attack damage, the top language picks the element. No account needed.',
                'imageAlt' => 'PokeHub - a GitHub profile rendered as a Pokemon-style trading card',
                'canonical' => url('/'),
                'jsonLd' => [
                    '@context' => 'https://schema.org',
                    '@type' => 'WebSite',
                    'name' => config('app.name'),
                    'url' => url('/'),
                    'description' => Seo::make()['description'],
                ],
            ]),
        ]);
        // The Wrapped section plays the first showcase trainer's year. Deferred for the reason the
        // card page gives: an uncached year is a GitHub call.
        $demo = $props['showcase'][0]['login'] ?? null;

        return Inertia::render('landing', $props + [
            'wrapped' => Inertia::defer(fn () => $demo ? app(GithubWrapped::class)->current($demo) : null),
        ]);
    }

    /**
     * The landing page's props, shared with the login route.
     *
     * /login renders this same page with a sign-in panel over it, so it needs the same showcase
     * behind the panel. Sharing the cached query means opening the panel costs nothing extra.
     *
     * @param  array<string, mixed>  $extra
     * @return array<string, mixed>
     */
    public function props(array $extra = []): array
    {
        $showcase = Cache::remember(self::CACHE_KEY, now()->addHour(), function () {
            $cards = ShowcaseCard::where('is_active', true)->orderBy('sort_order')->get();

            $rows = Profile::whereIn('login', $cards->pluck('login'))
                ->get()
                ->keyBy(fn (Profile $p) => strtolower($p->login));

            return $cards
                ->map(function (ShowcaseCard $card) use ($rows) {
                    // Null when the profile row is a stub, so the card is dropped below.
                    $payload = $card->cardPayload($rows->get(strtolower($card->login)));

                    return $payload ? [
                        'login' => strtolower($card->login),
                        'name' => $card->name,
                        'why' => $card->why,
                    ] + $payload : null;
                })
                ->filter()
                ->values()
                ->all();
        });

        $pool = $this->pool();
        shuffle($pool);

        return [
            'showcase' => $showcase,
            // The marquee's faces, and the deck a visitor pulls cards from.
            // The marquee's faces. The deck is not here: it loads when it scrolls into view (deck()).
            'trainers' => array_map(fn (array $t) => ['login' => $t['login'], 'avatar' => $t['avatar']], array_slice($pool, 0, 40)),
            'trainerCount' => count($pool),
        ] + $extra;
    }

    /**
     * `/api/deck`: a batch of cards for the landing's deck, which asks for the next batch before it
     * runs out, so it never ends. `seen` keeps a batch fresh; once the pool has nothing left that
     * this visitor has not pulled, it deals from the whole pool again.
     */
    public function deck(Request $request): JsonResponse
    {
        $seen = array_flip(array_slice(explode(',', strtolower((string) $request->query('seen', ''))), 0, 200));
        $pool = $this->pool();
        $fresh = array_values(array_filter($pool, fn (array $t) => ! isset($seen[$t['login']])));
        $deal = count($fresh) >= self::DECK_BATCH ? $fresh : $pool;
        shuffle($deal);

        return response()->json(
            array_map(fn (array $t) => ['login' => $t['login'], 'name' => $t['name']] + $t['card'], array_slice($deal, 0, self::DECK_BATCH)),
            200,
            ['Cache-Control' => 'no-store'],
        );
    }

    /**
     * Every public generated card, for the trainer marquee, the card deck and the trainer count.
     *
     * Real generated cards rather than the editorial showcase entries: the whole argument these
     * make is "other people are already in here". Every row in `profiles` IS a generated card, so
     * the pool is that table minus the handles whose owner has hidden themselves. `is_public` is
     * checked here rather than trusted from anywhere else, because this puts strangers' faces and
     * cards on the busiest page in the app.
     *
     * The POOL is cached, not the pick: shuffling per request keeps the faces changing on every
     * visit while still costing one query an hour. Its own cache key, so an admin editing the
     * showcase does not have to invalidate a list that has nothing to do with it.
     *
     * @return list<array{login: string, avatar: string, name: string, card: array}>
     */
    private function pool(): array
    {
        return Cache::remember(self::TRAINERS_KEY, now()->addHour(), function () {
            $hidden = User::where('is_public', false)
                ->whereNotNull('github_login')
                ->pluck('github_login')
                ->map(fn ($l) => mb_strtolower((string) $l))
                ->all();
            // Hoisted for the reason GeneratedCards::all gives.
            $svc = app(GithubCardService::class);

            return Profile::all()
                ->map(function (Profile $p) use ($svc) {
                    // split(), not github_json: a legacy payload-only row is still a generated card.
                    [$github, $card] = $p->split();
                    if (! is_array($github) || empty($github['login']) || empty($github['avatar'])) {
                        return null;
                    }

                    return [
                        'login' => mb_strtolower((string) $github['login']),
                        'avatar' => (string) $github['avatar'],
                        'name' => ($github['name'] ?? '') !== '' ? (string) $github['name'] : (string) $github['login'],
                        'card' => CardPayload::slim([
                            'profile' => $github + ['ai' => $card['ai'] ?? null],
                            'rarity' => $card['rarity'] ?? $svc->rarityFor($github['login'], $github),
                            'axes' => (object) ($card['axes'] ?? []),
                        ]),
                    ];
                })
                ->filter()
                ->reject(fn (array $t) => in_array($t['login'], $hidden, true))
                ->values()
                ->all();
        });
    }
}
