<?php

namespace Tests\Feature;

use App\Http\Controllers\PublicCardsController;
use App\Models\Profile;
use App\Models\ShowcaseCard;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PublicCardsSearchTest extends TestCase
{
    use RefreshDatabase;

    private function card(array $attrs): User
    {
        return User::factory()->create($attrs + [
            'card' => ['profile' => ['name' => 'x'], 'rarity' => 'holo'],
        ]);
    }

    /**
     * The gallery is thumbnails, so a page has to fill more than a row or two. The trim keeps that
     * affordable: `top_repos` and `all_langs` are AI prompt inputs that nothing on the card draws,
     * and at roughly a third of each blob they would otherwise be the bulk of the response.
     */
    public function test_a_gallery_page_holds_one_page_of_cards_without_their_ai_inputs()
    {
        User::factory()->count(30)->sequence(fn ($s) => ['slug' => 'trainer-'.$s->index])->create([
            'is_public' => true,
            'card' => [
                'rarity' => 'holo',
                'profile' => [
                    'name' => 'x',
                    'followers' => 1,
                    'top_repos' => [['name' => 'repo', 'desc' => 'never drawn on the card']],
                    'all_langs' => ['PHP', 'Go', 'Rust'],
                ],
            ],
        ]);

        $this->actingAs(User::factory()->create())
            ->get('/cards')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->where('cards.total', 30)
                ->count('cards.data', 20)
                // Still everything the face prints.
                ->where('cards.data.0.card.profile.followers', 1)
                ->missing('cards.data.0.card.profile.top_repos')
                ->missing('cards.data.0.card.profile.all_langs'));
    }

    /**
     * The page-size control, and the guard behind it.
     *
     * `per` reaches the paginator, so it is matched against the allowlist rather than clamped: a
     * hand-typed size must fall back to the default, not answer with a page of that size, or the
     * control ends up disagreeing with the page it produced.
     */
    public function test_the_page_size_is_chosen_from_a_fixed_list()
    {
        User::factory()->count(60)->sequence(fn ($s) => ['slug' => 'trainer-'.$s->index])->create([
            'is_public' => true,
            'card' => ['rarity' => 'holo', 'profile' => ['name' => 'x', 'followers' => 1]],
        ]);
        $me = User::factory()->create();

        foreach (PublicCardsController::PER_PAGE_OPTIONS as $size) {
            // The 60 above. The signed-in user is not one of them - it has no card, so the
            // gallery never lists it. A page cannot hold more than exists, so 100 and 'all' both
            // come back as the whole list rather than as their own number.
            $total = 60;
            $expected = $size === PublicCardsController::PER_PAGE_ALL ? $total : min($size, $total);

            $this->actingAs($me)
                ->get('/cards?per='.$size)
                ->assertOk()
                ->assertInertia(fn ($page) => $page->where('per', (string) $size)->count('cards.data', $expected));
        }

        // Only "all" collapses the list to a single page; the fixed sizes still paginate.
        $this->actingAs($me)
            ->get('/cards?per=all')
            ->assertOk()
            ->assertInertia(fn ($page) => $page->where('cards.last_page', 1));

        // Off the list, negative, and not a number at all: each falls back to the default.
        foreach (['37', '-5', 'lots'] as $bogus) {
            $this->actingAs($me)
                ->get('/cards?per='.$bogus)
                ->assertOk()
                ->assertInertia(fn ($page) => $page->where('per', '20')->count('cards.data', 20));
        }

        // A stale ?page= must not survive "show all" and page past the end of a one-page list.
        $this->actingAs($me)
            ->get('/cards?per=all&page=3')
            ->assertOk()
            ->assertInertia(fn ($page) => $page->where('cards.current_page', 1)->count('cards.data', 60));
    }

    public function test_private_cards_are_never_listed()
    {
        $this->card(['name' => 'Public Pat', 'slug' => 'pat', 'is_public' => true]);
        $this->card(['name' => 'Private Pam', 'slug' => 'pam', 'is_public' => false]);

        $this->actingAs(User::factory()->create())
            ->get('/cards')
            ->assertOk()
            ->assertInertia(fn ($page) => $page->component('cards')
                ->where('cards.total', 1)
                ->where('cards.data.0.slug', 'pat'));
    }

    /** Asked as a guest, because that is who the gallery answers now. */
    public function test_listing_never_exposes_another_users_private_columns()
    {
        $this->card([
            'name' => 'Public Pat',
            'slug' => 'pat',
            'is_public' => true,
            'email' => 'pat@example.test',
            'github_id' => '99887766',
        ]);

        $body = $this->get('/cards')->getContent();

        $this->assertStringNotContainsString('pat@example.test', $body);
        $this->assertStringNotContainsString('99887766', $body);
        $this->assertStringNotContainsString('remember_token', $body);
        $this->assertStringContainsString('Public Pat', $body);
    }

    public function test_search_filters_by_name_and_github_handle()
    {
        $this->card(['name' => 'Ash Ketchum', 'slug' => 'ash', 'github_login' => 'ash', 'is_public' => true]);
        $this->card(['name' => 'Misty', 'slug' => 'misty', 'github_login' => 'waterlily', 'is_public' => true]);

        $user = User::factory()->create();

        $this->actingAs($user)->get('/cards?q=ketchum')
            ->assertInertia(fn ($page) => $page->where('cards.total', 1)->where('cards.data.0.slug', 'ash'));

        // Handle, not name - proves the orWhere leg is reachable.
        $this->actingAs($user)->get('/cards?q=waterlily')
            ->assertInertia(fn ($page) => $page->where('cards.total', 1)->where('cards.data.0.slug', 'misty'));
    }

    public function test_rarity_filter_narrows_the_list_and_stacks_with_the_search()
    {
        User::factory()->create([
            'name' => 'Holo Hal', 'slug' => 'hal', 'is_public' => true,
            'card' => ['profile' => ['name' => 'Hal'], 'rarity' => 'holo'],
        ]);
        User::factory()->create([
            'name' => 'Common Cam', 'slug' => 'cam', 'is_public' => true,
            'card' => ['profile' => ['name' => 'Cam'], 'rarity' => 'common'],
        ]);

        $user = User::factory()->create();

        $this->actingAs($user)->get('/cards?rarity=holo')
            ->assertInertia(fn ($page) => $page->where('cards.total', 1)->where('cards.data.0.slug', 'hal'));

        // Both filters at once: the name matches Cam, but the rarity does not.
        $this->actingAs($user)->get('/cards?q=cam&rarity=holo')
            ->assertInertia(fn ($page) => $page->where('cards.total', 0));
    }

    public function test_like_wildcards_in_the_query_are_escaped()
    {
        $this->card(['name' => 'Brock', 'slug' => 'brock', 'is_public' => true]);

        $this->actingAs(User::factory()->create())
            ->get('/cards?q=%')
            ->assertInertia(fn ($page) => $page->where('cards.total', 0));
    }

    public function test_dashboard_hides_a_card_that_belongs_to_another_handle()
    {
        $user = User::factory()->create([
            'github_login' => 'ilhamrisky',
            'card' => ['profile' => ['login' => 'torvalds', 'name' => 'Linus Torvalds'], 'rarity' => 'holo'],
        ]);

        $this->actingAs($user)->get('/dashboard')
            ->assertOk()
            ->assertInertia(fn ($page) => $page->component('dashboard')->where('profile.card', null));
    }

    public function test_dashboard_keeps_a_card_that_is_yours_regardless_of_handle_case()
    {
        $user = User::factory()->create([
            'github_login' => 'IlhamriSKY',
            'card' => ['profile' => ['login' => 'ilhamrisky', 'name' => 'Ilham'], 'rarity' => 'holo'],
        ]);

        $this->actingAs($user)->get('/dashboard')
            ->assertInertia(fn ($page) => $page->where('profile.card.profile.name', 'Ilham'));
    }

    public function test_user_can_flip_their_card_between_public_and_private()
    {
        $user = $this->card(['slug' => 'me', 'is_public' => true]);

        $this->actingAs($user)->put('/dashboard/card/visibility', ['is_public' => false]);
        $this->assertFalse($user->fresh()->is_public);

        $this->actingAs($user)->put('/dashboard/card/visibility', ['is_public' => true]);
        $this->assertTrue($user->fresh()->is_public);
    }

    /**
     * The gallery answers a logged-out visitor.
     *
     * It used to sit in the `auth` group, which stopped the landing page's own argument - do not
     * ask for an account before anyone has seen a card - one click short of the cards.
     */
    public function test_a_guest_can_browse_the_gallery()
    {
        $this->card(['name' => 'Public Pat', 'slug' => 'pat', 'is_public' => true]);

        $this->get('/cards')
            ->assertOk()
            ->assertInertia(fn ($page) => $page->component('cards')
                ->where('cards.total', 1)
                ->where('cards.data.0.slug', 'pat')
                // Indexable, unlike the pages that really are behind auth.
                ->where('seo.robots', 'index, follow, max-image-preview:large')
                ->where('seo.canonical', url('/cards')));
    }

    /** The search and the filters are the same page for a guest as for anybody else. */
    public function test_a_guest_can_search_and_filter()
    {
        $this->card(['name' => 'Ash Ketchum', 'slug' => 'ash', 'github_login' => 'ash', 'is_public' => true]);
        User::factory()->create([
            'name' => 'Common Cam', 'slug' => 'cam', 'is_public' => true,
            'card' => ['profile' => ['name' => 'Cam'], 'rarity' => 'common'],
        ]);

        $this->get('/cards?q=ketchum')
            ->assertOk()
            ->assertInertia(fn ($page) => $page->where('cards.total', 1)->where('cards.data.0.slug', 'ash'));

        $this->get('/cards?rarity=common')
            ->assertOk()
            ->assertInertia(fn ($page) => $page->where('cards.total', 1)->where('cards.data.0.slug', 'cam'));
    }

    /**
     * A refresh is a new deal.
     *
     * Newest-first buried every card that was not this week's and put the same four at the top of
     * every visit. Twelve cards is 479 million orders, so a run of visits landing on one order by
     * chance is not a thing that happens - but the assertion is "more than one order", not "these
     * two differ", so a seed collision between two of the eight cannot fail it either.
     */
    public function test_the_order_is_dealt_again_on_every_visit()
    {
        User::factory()->count(12)->sequence(fn ($s) => ['slug' => 'trainer-'.$s->index])->create([
            'is_public' => true,
            'card' => ['rarity' => 'holo', 'profile' => ['name' => 'x']],
        ]);

        $orders = collect(range(1, 8))->map(fn () => $this->slugsOn('/cards?per=all'))->unique();

        $this->assertGreaterThan(1, $orders->count(), 'the gallery dealt the same order every time');
        // Same cards every time, only rearranged: shuffling must not drop or duplicate one.
        $orders->each(fn (string $order) => $this->assertCount(12, explode(',', $order)));
    }

    /** Same seed, same order - which is what makes the shuffle pageable at all. */
    public function test_a_seed_repeats_its_order()
    {
        User::factory()->count(12)->sequence(fn ($s) => ['slug' => 'trainer-'.$s->index])->create([
            'is_public' => true,
            'card' => ['rarity' => 'holo', 'profile' => ['name' => 'x']],
        ]);

        $this->assertSame($this->slugsOn('/cards?per=all&seed=4242'), $this->slugsOn('/cards?per=all&seed=4242'));
        $this->assertNotSame($this->slugsOn('/cards?per=all&seed=4242'), $this->slugsOn('/cards?per=all&seed=99'));
    }

    /**
     * The pager walks ONE shuffle rather than dealing a new one per page.
     *
     * This is the whole reason the seed is in the URL. Without it every page would be its own
     * deal, and a card could turn up on two pages while another was on none - the gallery would
     * quietly stop being a list of everything.
     *
     * The first visit carries no seed, and it is exactly that visit whose links need one, so the
     * assertion starts from a bare /cards.
     */
    public function test_paging_walks_one_shuffle()
    {
        User::factory()->count(60)->sequence(fn ($s) => ['slug' => 'trainer-'.$s->index])->create([
            'is_public' => true,
            'card' => ['rarity' => 'holo', 'profile' => ['name' => 'x']],
        ]);

        // 40 is a guest's floor as well as their default, so this is the walk they actually get.
        $first = $this->pageProp('/cards');
        $this->assertCount(40, $first['data']);
        $this->assertStringContainsString('seed=', (string) $first['next_page_url']);

        $second = $this->pageProp($first['next_page_url']);
        $seen = array_merge($this->slugsIn($first), $this->slugsIn($second));

        $this->assertCount(60, $seen);
        $this->assertCount(60, array_unique($seen), 'a card was dealt onto two pages');
        $this->assertNull($second['next_page_url']);
    }

    /**
     * A logged-out visitor cannot ask for a half-empty grid.
     *
     * The floor is enforced rather than only offered: a hand-typed ?per=10 that answered with 10
     * would leave the control showing a size it does not list, and the visitor unable to pick it
     * again. Signing in unlocks the smaller sizes, which is where they are worth having - you are
     * looking for one handle, not browsing.
     */
    public function test_a_guest_gets_at_least_forty_cards_a_page()
    {
        User::factory()->count(50)->sequence(fn ($s) => ['slug' => 'trainer-'.$s->index])->create([
            'is_public' => true,
            'card' => ['rarity' => 'holo', 'profile' => ['name' => 'x']],
        ]);

        $this->get('/cards')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->where('per', '40')
                ->count('cards.data', 40)
                ->where('perOptions', PublicCardsController::PUBLIC_PER_PAGE_OPTIONS));

        // Under the floor, by hand: refused back up to it rather than answered.
        foreach (['10', '20', '1'] as $tooFew) {
            $this->get('/cards?per='.$tooFew)
                ->assertOk()
                ->assertInertia(fn ($page) => $page->where('per', '40')->count('cards.data', 40));
        }

        // The sizes at or above it still work, "all" included.
        $this->get('/cards?per=50')
            ->assertOk()
            ->assertInertia(fn ($page) => $page->where('per', '50')->count('cards.data', 50));

        // Signing in hands back the small sizes and the count that goes with browsing your own way.
        $this->actingAs(User::factory()->create())
            ->get('/cards?per=10')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->where('per', '10')
                ->count('cards.data', 10)
                ->where('perOptions', PublicCardsController::PER_PAGE_OPTIONS));
    }

    /** A hand-typed seed that is not a seed falls back to a fresh one rather than erroring. */
    public function test_a_bogus_seed_is_ignored()
    {
        $this->card(['name' => 'Public Pat', 'slug' => 'pat', 'is_public' => true]);

        foreach (['lots', '-5', '10000000', ''] as $bogus) {
            $this->get('/cards?seed='.$bogus)
                ->assertOk()
                ->assertInertia(fn ($page) => $page->where('cards.total', 1));
        }
    }

    /**
     * The four landing cards are dealt in with the rest rather than pinned to the end.
     *
     * They used to travel as a prop of their own and sit after the last row, which was an ordering
     * argument: the gallery ran newest first and they predate everything. A shuffled gallery has
     * no end to pin them to.
     */
    public function test_the_homepage_showcase_is_dealt_into_the_gallery()
    {
        Profile::create([
            'login' => 'torvalds',
            'github_json' => ['login' => 'torvalds', 'name' => 'Linus Torvalds', 'top_lang' => 'C'],
            'card_json' => ['ai' => null],
            'fetched_at' => 0,
        ]);
        ShowcaseCard::create(['login' => 'torvalds', 'name' => 'Linus Torvalds', 'rarity' => 'secret', 'axes' => [], 'is_active' => true]);

        $this->get('/cards')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->where('cards.total', 1)
                ->where('cards.data.0.slug', 'torvalds')
                // Counted by the pager rather than added on after it, so the total is the total.
                ->missing('showcase'));

        // And it answers the filters like any other card.
        $this->get('/cards?q=linus')->assertInertia(fn ($page) => $page->where('cards.total', 1));
        $this->get('/cards?rarity=common')->assertInertia(fn ($page) => $page->where('cards.total', 0));
    }

    /** A public page is one a crawler is allowed to find. */
    public function test_the_gallery_is_offered_to_crawlers()
    {
        $robots = $this->get('/robots.txt')->assertOk()->getContent();
        $this->assertStringNotContainsString('Disallow: /cards', $robots);
        // The pages that ARE behind auth stay out.
        $this->assertStringContainsString('Disallow: /dashboard', $robots);

        $this->get('/sitemap.xml')->assertOk()->assertSee(url('/cards'), false);
    }

    /** The paginator prop of a first (non-Inertia) visit, as an array. */
    private function pageProp(string $url): array
    {
        return $this->get($url)->assertOk()->viewData('page')['props']['cards'];
    }

    /** @param array<string, mixed> $cards */
    private function slugsIn(array $cards): array
    {
        return array_column($cards['data'], 'slug');
    }

    /** One visit's order, flattened so a set of them can be compared for uniqueness. */
    private function slugsOn(string $url): string
    {
        return implode(',', $this->slugsIn($this->pageProp($url)));
    }
}
