import { CardZoom } from '@/components/card-zoom';
import { Pagination, type Paginated as SharedPaginated } from '@/components/data-table';
import { PokeCard } from '@/components/PokeCard';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import AppLayout from '@/layouts/app-layout';
import { resolveOverrides, type Axes } from '@/lib/cardModel';
import { useCardOptions } from '@/lib/options';
import { raritiesFromOptions, rarityOf, type Profile } from '@/lib/rarities';
import { type BreadcrumbItem, type SharedData } from '@/types';
import { Head, Link, router, usePage } from '@inertiajs/react';
import { Search } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

const breadcrumbs: BreadcrumbItem[] = [{ title: 'Public cards', href: '/cards' }];

// Radix forbids an empty SelectItem value.
const ALL = 'all';

type CardData = { profile: Profile; rarity: string; axes: Partial<Axes> };

/**
 * Every card in the gallery, whoever made it: a claimed account, a handle somebody generated from
 * the home page, or one of the four on the landing page. PublicCardsController shuffles the three
 * together, so this page has one list rather than a list plus a special case.
 */
type CardRow = { name: string; slug: string; github_login: string | null; card: CardData };

/** The shared pager's shape, so this page and the admin tables cannot disagree about a page. */
type Paginated = SharedPaginated<CardRow>;

export default function Cards({
    cards,
    q,
    rarity,
    per,
    perOptions,
}: {
    cards: Paginated;
    q: string;
    rarity: string;
    /**
     * Page size, and the sizes offered. Both come from PublicCardsController, which validates on
     * the same list. `'all'` rides here as a string because that is what it is in the URL, and
     * the server is the only side that can turn it into a number - it needs the row count first.
     */
    per: number | string;
    perOptions: (number | string)[];
}) {
    const rows: CardRow[] = cards.data;

    const [term, setTerm] = useState(q);
    const [tier, setTier] = useState(rarity || ALL);
    const [size, setSize] = useState(String(per));
    const [zoom, setZoom] = useState<CardRow | null>(null);
    const closeZoom = useCallback(() => setZoom(null), []);
    const { auth, name } = usePage<SharedData>().props;
    const signedIn = !!auth.user;
    const { options } = useCardOptions();
    const rarities = raritiesFromOptions(options);

    // Skip the debounce on mount, or landing on /cards immediately fires a redundant request.
    const mounted = useRef(false);

    useEffect(() => {
        if (!mounted.current) {
            mounted.current = true;
            return;
        }
        const t = setTimeout(() => {
            router.get(
                '/cards',
                // `per` is always sent, unlike the two filters, which are dropped when empty to
                // keep the address clean. Dropping it when it matches would hand the next search
                // a URL with no size on it, and the server would answer with the default instead
                // of the size still showing in the control.
                //
                // No `page` either, so any change here lands on the first one. Changing the page
                // size while on page 4 of 6 has no honest answer: the row you were looking at is
                // on a different page now, whatever number we send.
                //
                // No `seed` on purpose, unlike the pager links: a new set of results is a new
                // deal. Sending the old seed back would hold the shuffle still across a search,
                // which is the one moment the order was never going to survive anyway.
                { ...(term ? { q: term } : {}), ...(tier !== ALL ? { rarity: tier } : {}), per: size },
                // Partial reload: skips recomputing the shared auth/permission props.
                { preserveState: true, replace: true, only: ['cards', 'q', 'rarity', 'per'] },
            );
        }, 300);

        return () => clearTimeout(t);
    }, [term, tier, size]);

    const render = (row: CardRow) => {
        const rarity = rarityOf(rarities, row.card?.rarity);

        return (
            <PokeCard
                profile={{ ...row.card.profile, rarity: row.card.rarity }}
                rarity={rarity}
                {...resolveOverrides(options, row.card?.axes, rarity)}
            />
        );
    };

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            {/* Matches the server-rendered <title> in PublicCardsController's Seo block, which is
                what a crawler reads: Inertia only rewrites this after hydration. */}
            <Head title={`Card gallery - every ${name} card`} />

            <div className="flex w-full flex-col gap-5 p-4 sm:p-6">
                <div className="flex flex-wrap items-center gap-3">
                    <div className="relative min-w-[12rem] flex-1">
                        <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2" />
                        <Input
                            value={term}
                            spellCheck={false}
                            placeholder="Search by name or GitHub handle"
                            className="pl-9"
                            onChange={(e) => setTerm(e.target.value)}
                        />
                    </div>

                    <Select value={tier} onValueChange={setTier}>
                        <SelectTrigger className="w-[190px] shrink-0">
                            <SelectValue placeholder="All rarities" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={ALL}>All rarities</SelectItem>
                            {rarities.map((r) => (
                                <SelectItem key={r.key} value={r.key}>
                                    {r.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>

                    {/* Narrower than the rarity filter and last in the row: it changes how much of
                        the list you see rather than which cards are in it, so it should not read as
                        a third filter. */}
                    <Select value={size} onValueChange={setSize}>
                        <SelectTrigger className="w-[130px] shrink-0" aria-label="Cards per page">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {/* "All" reads as itself rather than "all per page", which is not a
                                page size anyone would say out loud. */}
                            {perOptions.map((n) => (
                                <SelectItem key={n} value={String(n)}>
                                    {typeof n === 'number' ? `${n} per page` : 'Show all'}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>

                    {/* Signed in only. A running total is a stat, and it is the wrong note for
                        the visitor this page is now mostly for: they followed a link that promised
                        other people are already in here, and the cards themselves answer that
                        better than a number does - especially a number that reads as small. */}
                    {signedIn && (
                        <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                            {cards.total} card{cards.total === 1 ? '' : 's'}
                        </span>
                    )}
                </div>

                {rows.length === 0 ? (
                    <p className="text-muted-foreground py-16 text-center text-sm">
                        {q || rarity ? 'No public cards match those filters.' : 'No public cards yet.'}
                    </p>
                ) : (
                    /* auto-fill + a 200px cap: fixed column counts on a full-width page
                       stretch each card to ~400px wide, which is ~560px tall at 63:88. */
                    <ul className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-x-4 gap-y-6">
                        {rows.map((row) => (
                            <li key={row.slug} className="mx-auto flex w-full max-w-[200px] flex-col items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => setZoom(row)}
                                    aria-label={`View card: ${row.name}`}
                                    className="focus-visible:ring-ring w-full cursor-zoom-in rounded-xl transition-transform duration-300 hover:-translate-y-2 focus-visible:ring-1 focus-visible:outline-none"
                                >
                                    {render(row)}
                                </button>
                                {/* Card zooms, name navigates - no hidden gesture. */}
                                <Link href={`/${row.slug}`} className="w-full truncate text-center text-xs font-medium hover:underline">
                                    {row.github_login ? `@${row.github_login}` : row.name}
                                </Link>
                            </li>
                        ))}
                    </ul>
                )}

                {/* The same pager the admin tables use. This page had its own, which is how the
                    two drifted into different type sizes, different hit areas and one of them
                    rendering Laravel's raw `&laquo;` label as markup.

                    It follows the URLs the paginator built, and those carry the shuffle seed - so
                    page 2 is the second slice of the order page 1 showed, not a fresh deal that
                    would show some cards twice and others never. */}
                <Pagination page={cards} only={['cards', 'q', 'rarity']} summary={signedIn} />
            </div>

            {zoom && (
                <CardZoom caption={zoom.name} sub={zoom.github_login ? `@${zoom.github_login}` : undefined} onClose={closeZoom}>
                    {render(zoom)}
                </CardZoom>
            )}
        </AppLayout>
    );
}
