<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Support\CardPayload;
use App\Support\GeneratedCards;
use App\Support\Seo;
use Illuminate\Http\Request;
use Illuminate\Pagination\LengthAwarePaginator;
use Illuminate\Support\Collection;
use Inertia\Inertia;
use Random\Engine\Mt19937;
use Random\Randomizer;

class PublicCardsController extends Controller
{
    /**
     * Page sizes the visitor may pick between.
     *
     * 24 used to be the only one, chosen because it divides by every column count the grid settles
     * on (it auto-fills between 2 and 8) so the last row was always full. A choice gives that up -
     * 20 leaves a gap at 3 and 6 columns - which is what the control costs. Kept as a list rather
     * than a min/max, because the number reaches the paginator and an open range is an invitation
     * to ask for a page of ten thousand.
     *
     * The ceiling is paint cost rather than payload: every card carries the holo foil's stacked
     * blend layers. Both halves of the list are already in memory by the time this applies, so
     * CardPayload trims each card on the way out instead of relying on the page size to bound the
     * response.
     */
    public const PER_PAGE_OPTIONS = [10, 20, 40, 50, 100, self::PER_PAGE_ALL];

    /**
     * What a logged-out visitor may pick between, and it starts at 40.
     *
     * A signed-in visitor comes here to find one handle and 10 is a reasonable thing to ask for.
     * A logged-out one has usually just followed the landing page's link to see whether anybody
     * else is in here, and half a screen of cards is a weak answer to that question - the grid
     * auto-fills to 8 columns, so 20 can be two and a half rows on a desktop.
     *
     * Enforced here rather than only offered in the control, so a hand-typed ?per=10 comes back
     * as 40 instead of quietly answering with a page the visitor cannot then pick again.
     */
    public const PUBLIC_PER_PAGE_OPTIONS = [40, 50, 100, self::PER_PAGE_ALL];

    /**
     * "Every card on one page", which is a size the paginator cannot be handed directly.
     *
     * A string rather than 0 or -1, because it travels in the URL and reads there: `?per=all`.
     * Resolved to the row count once the list exists, so the pager still reports one honest page
     * rather than a page of a size nothing counted.
     */
    public const PER_PAGE_ALL = 'all';

    private const PER_PAGE = 20;

    /** The first of PUBLIC_PER_PAGE_OPTIONS: a guest's default is the floor itself. */
    private const PUBLIC_PER_PAGE = 40;

    /**
     * The largest shuffle seed, and so the number of orders the gallery can deal.
     *
     * Six digits: short enough that `?seed=418290` does not look like a tracking id to somebody
     * reading their own address bar, and far more orders than anyone will ever refresh through.
     */
    private const SEED_MAX = 999999;

    public function index(Request $request)
    {
        $q = trim((string) $request->query('q', ''));
        $rarity = trim((string) $request->query('rarity', ''));
        // Two allowlists, because a logged-out visitor's starts at 40 - see PUBLIC_PER_PAGE_OPTIONS.
        $signedIn = $request->user() !== null;
        $perOptions = $signedIn ? self::PER_PAGE_OPTIONS : self::PUBLIC_PER_PAGE_OPTIONS;
        $perDefault = (string) ($signedIn ? self::PER_PAGE : self::PUBLIC_PER_PAGE);

        // Off the allowlist rather than clamped: a hand-typed ?per=37 answering with 37 cards makes
        // the control disagree with the page it produced. Compared as strings so 'all' is matched
        // by the same line as the numbers - casting first would turn it into 0.
        $per = (string) $request->query('per', $perDefault);
        $per = in_array($per, array_map('strval', $perOptions), true) ? $per : $perDefault;

        $seed = $this->seed($request);

        $claimed = User::query()
            ->select(['id', 'name', 'slug', 'github_login', 'card'])
            ->where('is_public', true)
            ->whereNotNull('slug')
            ->whereNotNull('card')
            ->when($q !== '', function ($query) use ($q) {
                // Escape LIKE wildcards, or a search for "100%" matches everything.
                $like = '%'.str_replace(['\\', '%', '_'], ['\\\\', '\%', '\_'], $q).'%';
                $query->where(fn ($w) => $w->where('name', 'like', $like)
                    ->orWhere('slug', 'like', $like)
                    ->orWhere('github_login', 'like', $like));
            })
            ->when($rarity !== '', fn ($query) => $query->where('card->rarity', $rarity))
            ->get()
            ->map(fn (User $u) => [
                'name' => $u->name,
                'slug' => $u->slug,
                'github_login' => $u->github_login,
                'card' => CardPayload::slim($u->card),
            ]);

        /*
         * Plus every card generated from the home page by someone who never signed in. Those are
         * real, public, linkable cards at /{login} - the gallery simply never looked at the table
         * they live in, so the only thing anyone could find here was the handful of claimed
         * accounts and the four homepage cards.
         *
         * And the four homepage cards themselves, which used to travel as a prop of their own,
         * pinned to the end of the last page. That was an ordering argument - the gallery ran
         * newest first and these four predate everything on the site - and a shuffled gallery has
         * no "end" to pin anything to, so they are dealt in with the rest.
         *
         * `unique` on the slug because the three sources can name the same card: a showcase login
         * that has since signed in is both a showcase entry and a claimed account. First wins, and
         * the claimed row is first, so a card that somebody owns is listed as theirs.
         */
        $rows = $claimed
            ->concat(GeneratedCards::all($q, $rarity)->map(fn (array $g) => [
                'name' => $g['name'],
                'slug' => $g['slug'],
                'github_login' => $g['github_login'],
                'card' => CardPayload::slim($g['card']),
            ]))
            ->concat($this->showcase($q, $rarity))
            ->unique('slug')
            ->values();

        $rows = collect((new Randomizer(new Mt19937($seed)))->shuffleArray($rows->all()));

        /*
         * "All" only becomes a number once the list exists, and it has to be at least 1: a
         * paginator built with a page size of 0 divides by it to count the pages.
         *
         * The page is pinned to 1 as well. Asking for every card while ?page=3 is still in the
         * address would otherwise page past the end of a one-page list and show nothing.
         */
        $all = $per === self::PER_PAGE_ALL;
        $size = $all ? max(1, $rows->count()) : (int) $per;
        $page = $all ? 1 : LengthAwarePaginator::resolveCurrentPage();
        $cards = new LengthAwarePaginator(
            $rows->forPage($page, $size)->values(),
            $rows->count(),
            $size,
            $page,
            ['path' => LengthAwarePaginator::resolveCurrentPath()]
        );
        // The seed is appended rather than left to withQueryString(), which can only repeat what
        // the request already carried: the first visit has no seed in its URL, and that is exactly
        // the visit whose pager links need one.
        $cards->withQueryString()->appends(['seed' => $seed]);

        return Inertia::render('cards', [
            'cards' => $cards,
            'q' => $q,
            'rarity' => $rarity,
            'per' => $per,
            // Sent rather than repeated in the page, so the control and the allowlist that
            // validates it cannot drift apart - including the fact that a guest's is shorter.
            'perOptions' => $perOptions,
            'seo' => Seo::make([
                'title' => 'Card gallery - every '.config('app.name').' card',
                'description' => 'Browse every Pokemon-style trading card built from a GitHub profile. '
                    .'Search by name or handle, filter by rarity, and open any card to see it full size. No account needed.',
                // Without ?seed or ?page. A seed is a different deal of the same cards rather than
                // different content, so every one of them points at the one address worth indexing.
                'canonical' => url('/cards'),
            ]),
        ]);
    }

    /**
     * The number the shuffle is dealt from, taken from the URL or drawn fresh.
     *
     * The gallery is in a random order, and a list shuffled per REQUEST cannot be paged: page 2
     * would deal a different hand, so a card could appear on both pages or on neither. Seeding the
     * shuffle and carrying the seed on the pager links fixes that - paging walks one stable order.
     *
     * Arriving without one draws a new number, which is what makes a plain refresh a new order.
     * The search box deliberately does not send it back either (see cards.tsx), so retyping the
     * query reshuffles too.
     */
    private function seed(Request $request): int
    {
        $seed = filter_var($request->query('seed'), FILTER_VALIDATE_INT, [
            'options' => ['min_range' => 0, 'max_range' => self::SEED_MAX],
        ]);

        return $seed === false ? random_int(0, self::SEED_MAX) : $seed;
    }

    /**
     * The landing showcase, filtered by the same terms as the card query and wearing the same
     * shape as every other row, so the grid, the zoom and the name link treat them as ordinary
     * cards - which is what they are.
     *
     * Matched in PHP rather than SQL, because these live in `showcase_cards` and their renderable
     * payload is assembled from a cached `profiles` row: no single query returns them and the
     * users together. It is a handful of rows, so filtering them here costs nothing.
     *
     * @return Collection<int, array<string, mixed>>
     */
    private function showcase(string $q, string $rarity): Collection
    {
        $needle = mb_strtolower($q);

        return collect(app(LandingController::class)->props()['showcase'])
            ->filter(function (array $c) use ($needle, $rarity) {
                if ($rarity !== '' && ($c['rarity'] ?? '') !== $rarity) {
                    return false;
                }

                return $needle === ''
                    || str_contains(mb_strtolower((string) $c['name']), $needle)
                    || str_contains(mb_strtolower((string) $c['login']), $needle);
            })
            ->map(fn (array $c) => [
                'name' => $c['name'],
                'slug' => $c['login'],
                'github_login' => $c['login'],
                'card' => CardPayload::slim([
                    'profile' => $c['profile'],
                    'rarity' => $c['rarity'],
                    'axes' => $c['axes'],
                ]),
            ])
            ->values();
    }
}
