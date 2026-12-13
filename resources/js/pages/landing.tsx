import { BackToTop } from '@/components/back-to-top';
import { CardZoom } from '@/components/card-zoom';
import GenerateForm from '@/components/generate-form';
import GridBackdrop from '@/components/grid-backdrop';
import LinePokeball from '@/components/line-pokeball';
import LoginPanel from '@/components/login-panel';
import { PokeCard } from '@/components/PokeCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { type WrappedStats } from '@/components/wrapped-frame';
import { StoryPhone } from '@/components/wrapped-preview';
import { useAppearance } from '@/hooks/use-appearance';
import { resolveOverrides, type Axes } from '@/lib/cardModel';
import { useCardOptions, type CardOptions } from '@/lib/options';
import { avatarUrl, raritiesFromOptions, rarityOf, type Profile, type Rarity } from '@/lib/rarities';
import { type SharedData } from '@/types';
import { Deferred, Head, Link, usePage } from '@inertiajs/react';
import { ArrowRight, CalendarDays, ChevronDown, Code2, Film, Moon, Palette, Search, Sparkles, Sun, Zap } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

/** Editable per login in the dashboard's admin panel; `axes` is the saved frame/effect blob. */
type ShowcaseEntry = {
    login: string;
    name: string;
    why: string;
    profile: Profile;
    rarity: string;
    axes: Partial<Axes>;
};

/**
 * The eleven energy types, with the frame colours the seeder already assigns them
 * (CardAssetSeeder::$typeFrame) and the energy icons the app already ships in /img/types.
 * Reusing the product's own palette rather than inventing one keeps the landing page and the
 * cards visually the same system.
 */
const TYPES: { slug: string; label: string; color: string }[] = [
    { slug: 'grass', label: 'Grass', color: '#66c05c' },
    { slug: 'fire', label: 'Fire', color: '#ec4b34' },
    { slug: 'water', label: 'Water', color: '#4fa0dd' },
    { slug: 'lightning', label: 'Lightning', color: '#f4cb3a' },
    { slug: 'psychic', label: 'Psychic', color: '#a862b0' },
    { slug: 'fighting', label: 'Fighting', color: '#c65f2f' },
    { slug: 'darkness', label: 'Darkness', color: '#5a6873' },
    { slug: 'metal', label: 'Metal', color: '#adb3b7' },
    { slug: 'dragon', label: 'Dragon', color: '#cba634' },
    { slug: 'fairy', label: 'Fairy', color: '#ec74ac' },
    { slug: 'colorless', label: 'Colorless', color: '#b7bcbf' },
];

/** The rarity ladder the product actually uses, lowest to highest. */
const RARITY_LADDER = [
    { label: 'Common', dots: 1, symbol: 'diamond' },
    { label: 'Uncommon', dots: 2, symbol: 'diamond' },
    { label: 'Rare', dots: 1, symbol: 'star' },
    { label: 'Ultra', dots: 2, symbol: 'star' },
    { label: 'Crown', dots: 1, symbol: 'crown' },
];

/** One flat colour per step, borrowed from the type palette above. */
const STEP_COLORS = ['#66c05c', '#ec4b34', '#4fa0dd', '#a862b0'];

/**
 * Poké Ball as line art. Everything on this page is drawn with strokes rather than fills, glows or
 * gradients, so it reads as printed rather than rendered.
 */
function Pokeball({ className, strokeWidth = 3 }: { className?: string; strokeWidth?: number }) {
    return (
        <svg viewBox="0 0 64 64" className={className} fill="none" stroke="currentColor" strokeWidth={strokeWidth} aria-hidden="true">
            <circle cx="32" cy="32" r="29" />
            <path d="M3 32h17M44 32h17" />
            <circle cx="32" cy="32" r="12" />
            <circle cx="32" cy="32" r="4.5" />
        </svg>
    );
}

/** The source. GPL-3.0, and the one link on the page that leaves for something other than a card. */
const REPO_URL = 'https://github.com/IlhamriSKY/PokeHub';

/**
 * The GitHub mark, the same path the login screen draws. On the button because GitHub is the only
 * way in, so a bare "Sign in" would leave people guessing what the next screen asks for.
 */
function GithubMark() {
    return (
        <svg className="h-[1.15em] w-[1.15em]" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.4 7.4 0 0 1 2-.27c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
        </svg>
    );
}

/** Section divider: a hairline rule broken by a small ball. */
function BallRule() {
    return (
        <div aria-hidden="true" className="mx-auto flex max-w-6xl items-center gap-4 px-4">
            <span className="bg-border h-px flex-1" />
            <Pokeball className="text-muted-foreground/50 h-5 w-5" />
            <span className="bg-border h-px flex-1" />
        </div>
    );
}

/**
 * The four "how it works" steps.
 *
 * Step 1 is the search box rather than the sign-in, because looking a developer up needs no
 * account and step 4 is the only thing an account buys.
 */
const STEPS = [
    { n: 1, title: 'Type any GitHub username', body: 'Yours, or a developer you admire. No account needed.' },
    { n: 2, title: 'We read the public profile', body: 'Followers, public repos, stars, and their top language.' },
    { n: 3, title: 'The card is generated once', body: 'Then cached, so the next person to search that handle gets it instantly.' },
    // GitHub is the only provider wired up (see routes/auth.php), so this must not imply a second.
    { n: 4, title: 'Sign in to claim your own', body: 'Claiming lets you regenerate it, restyle it, or make it private.' },
];

/** What a Wrapped holds, for the landing's Wrapped section. */
const WRAPPED_FEATURES = [
    { icon: Film, title: 'A story video', body: '14 seconds at 1080×1920 with an original chiptune, laid out for Instagram stories.' },
    { icon: Zap, title: 'A power level', body: 'A CP out of 5,000 from every kind of work: commits, reviews, streak days and stars.' },
    { icon: Palette, title: 'Three looks', body: 'Holo, Pokédex or Classic, each in dark and light.' },
    { icon: Code2, title: 'A README embed', body: 'One line of Markdown, and the picture follows the year as it goes on.' },
];

/**
 * The FAQ, kept as data beside STEPS so the answers are one place to edit. The last two are
 * disclaimers rather than questions, and their wording is deliberate.
 */
const FAQ = [
    {
        q: 'Do I need an account to make a card?',
        a: 'No. The search box at the top of this page works signed out: type a GitHub username and the card is built from that account’s public profile. Signing in does one thing - it claims the card for the handle you signed in as, which is what lets you regenerate it, restyle it, or take it down.',
    },
    {
        q: 'If I generate someone else’s card, is it mine?',
        a: 'No. Generating a card is not owning it - you can look up anyone, but the card still belongs to the handle it was made from. Signing in claims exactly one card: the one for the GitHub account you signed in with. Nobody can take over a handle they cannot log in as, however many cards they have searched.',
    },
    {
        q: 'Can I generate a card for someone else?',
        a: 'Yes, that is what the box is for. Every card here is made from the public profile page anyone can already read on github.com. A handle is only ever generated once: if someone has searched it before you, you get that same card immediately instead of a new one, and nothing is re-fetched.',
    },
    {
        q: 'Someone made a card for my username. Can I take it down?',
        a: 'Yes, and only you can. Sign in with that GitHub account and the card becomes yours - the dashboard has a switch that makes it private, and a private card disappears from the site completely: the link, the gallery and the README image all stop answering. Nobody can generate it again while it is private, either.',
    },
    {
        q: 'How many times can I regenerate my card?',
        a: 'Five times a day, and only for your own card. The very first one on a new account is on the house and does not count, so signing in never costs you a regeneration just to see yourself. The window is a rolling 24 hours from your first press rather than midnight, and the dashboard shows how many you have left and when they come back. The cap exists because every regeneration is a real AI writing job - looking other people up is not, so searching handles from the home page never spends it, and opening a card that already exists costs nothing at all.',
    },
    {
        q: 'What is PokeHub Wrapped?',
        a: 'Every card has one: the year on GitHub printed under the card like the bottom half of a trading card - contributions, the longest streak, the best month, the signature repo and a heatmap of every day - with a trainer rank and a power level. It comes as a story video with music, a story image and a README embed, and it opens from the card page or from the Wrapped box on this page.',
    },
    {
        q: 'How is the power level worked out?',
        a: 'Like a Pokémon’s CP: every kind of work in the year counts, weighted by how much it takes - a review or a day on the streak counts for more than a single commit - and it climbs quickly at first and then flattens towards 5,000, so a huge year sits near the top without passing it. The trainer rank beside it comes from contributions alone.',
    },
    {
        q: 'Do you read anything private from my GitHub?',
        a: 'No, and there is nothing to read: a card is built from the public profile page - followers, public repo count, stars, top languages, and your public README - which is the same data any visitor to your GitHub sees. We never take private repositories, private emails, hidden organisations or anything else non-public. Signing in is OAuth for identity only, and the token it hands us carries no repository scope at all.',
    },
    {
        q: 'Why does generating a card take so long?',
        a: 'The species name, the flavour text and both attacks are written by an AI, with a model on our own hardware standing by when the main one is busy. The card opens as soon as GitHub has answered and the text arrives on it a few seconds later. Once it is generated it is cached, so opening it again is instant.',
    },
    {
        q: 'Can I pick my own type and rarity?',
        a: 'No, and that is the point - a card you can choose is a wallpaper. Your element comes from the language you write most, HP from followers, attack damage from stars, retreat cost from public repos, and rarity from all of it together. You can restyle the frame afterwards, not the numbers.',
    },
    {
        q: 'Is this official? Is it connected to Pokémon or Nintendo?',
        a: 'No. PokeHub is an unofficial fan project built for fun, with no affiliation with, endorsement by, or connection to Nintendo, Game Freak, Creatures Inc. or The Pokémon Company. Pokémon and every related name are their trademarks. Nothing here is for sale.',
    },
    {
        q: 'Where do the card assets come from?',
        a: 'From several places, and none of them are ours. The card frames, stamps and badges come from pokecardgenerator.com, and the holo / foil shine is built on poke-holo.simey.me (simeydotme). Credit and thanks to the original authors - if you own something here and would rather it were not, get in touch and it comes down.',
    },
];

/** Shared by the icon buttons in the header, so the pair reads as one control group. */
const ICON_BUTTON = 'text-muted-foreground hover:text-foreground hover:bg-muted/70 grid h-8 w-8 place-items-center rounded-full transition-colors';

/**
 * One button, not two. There are only ever two themes (see useAppearance), and with no "system"
 * option to pick out of a set, a segmented control was two controls to say one bit.
 *
 * The icon is the DESTINATION rather than the current theme: on a dark page the button offers a
 * sun. Showing the state instead reads as "you are here" on a thing that is only ever clicked to
 * leave, which is the coin-flip every one-button toggle has to call one way.
 */
function ThemeSwitch() {
    const { appearance, updateAppearance } = useAppearance();
    const dark = appearance === 'dark';
    const Icon = dark ? Sun : Moon;
    const label = `Switch to ${dark ? 'light' : 'dark'} theme`;

    return (
        <button type="button" onClick={() => updateAppearance(dark ? 'light' : 'dark')} aria-label={label} title={label} className={ICON_BUTTON}>
            <Icon className="h-4 w-4" />
        </button>
    );
}

/** One showcase card, resolved the same way every other surface resolves one. */
function ShowcaseCard({
    entry,
    rarities,
    options,
    idle,
}: {
    entry: ShowcaseEntry;
    rarities: Rarity[];
    options: CardOptions;
    idle?: { index: number; count: number };
}) {
    const rarity = rarityOf(rarities, entry.rarity);

    return <PokeCard profile={entry.profile} rarity={rarity} idle={idle} {...resolveOverrides(options, entry.axes, rarity)} />;
}

/**
 * The showcase cards fanned in from both edges of the hero, two per side, framing the search box.
 *
 * The outer card of each pair tilts hardest and rides high while the inner one straightens and
 * drops, which is what reads as a fan rather than four cards leaning at random. Widths are a share
 * of the column so the pair keeps its proportions in a wide gutter.
 *
 * `lift` is a margin rather than a translate, because `hover:-translate-y-2` owns the `translate`
 * property and an inline value would beat the class and kill the hover.
 *
 * The widths look conservative for the space, and that slack is holding the rotation overhang: a
 * turned card's bounding box is wider than its layout width, which layout does not account for and
 * the section's overflow-hidden would otherwise shear off.
 */
const FAN = [
    { rotate: '-15deg', width: '46%', lift: '-1.75rem', z: 1, overlap: '0' },
    { rotate: '-6deg', width: '52%', lift: '1.25rem', z: 2, overlap: '-12%' },
    { rotate: '6deg', width: '52%', lift: '1.25rem', z: 2, overlap: '0' },
    { rotate: '15deg', width: '46%', lift: '-1.75rem', z: 1, overlap: '-12%' },
];

/**
 * The same cards below xl, closed into a single hand, since a narrow screen has no gutters to
 * open into.
 *
 * The middle pair rides high and the outer pair drops, which is the arc a hand makes when fanned
 * about a pivot below the cards. z rises left to right so each card overlaps the one before it;
 * a symmetric stack reads as a shuffled pile.
 *
 * The widths leave the same rotation overhang as FAN above.
 */
const HAND = [
    { rotate: '-14deg', width: '32%', lift: '1.5rem', z: 1, overlap: '0' },
    { rotate: '-5deg', width: '32%', lift: '0rem', z: 2, overlap: '-14%' },
    { rotate: '5deg', width: '32%', lift: '0rem', z: 3, overlap: '-14%' },
    { rotate: '14deg', width: '32%', lift: '1.5rem', z: 4, overlap: '-14%' },
];

function FanCard({
    entry,
    index,
    count,
    rarities,
    options,
    onZoom,
    fan,
    className,
}: {
    entry: ShowcaseEntry;
    index: number;
    /** How many cards share the idle rotation, so each one knows when its turn comes. */
    count: number;
    rarities: Rarity[];
    options: CardOptions;
    onZoom: (e: ShowcaseEntry) => void;
    fan?: (typeof FAN)[number];
    className?: string;
}) {
    return (
        <button
            type="button"
            onClick={() => onZoom(entry)}
            aria-label={`View ${entry.name}'s card`}
            title={`${entry.name} - ${entry.why}`}
            className={`focus-visible:ring-ring cursor-zoom-in rounded-xl transition-[translate,filter] duration-300 hover:-translate-y-2 focus-visible:ring-1 focus-visible:outline-none ${className ?? ''}`}
            style={{
                // Staggered entrance so the gate assembles rather than appearing. The keyframe is
                // `pokehub-pop` (card.css) - a bare `pop` silently animates nothing. It animates
                // `transform`, which composes with the `rotate`/`translate` properties below rather
                // than fighting them.
                animation: `pokehub-pop .45s ease ${index * 90}ms both`,
                ...(fan && { rotate: fan.rotate, width: fan.width, marginTop: fan.lift, marginLeft: fan.overlap, zIndex: fan.z }),
            }}
        >
            <ShowcaseCard entry={entry} rarities={rarities} options={options} idle={{ index, count }} />
        </button>
    );
}

function ZoomOverlay({ entry, rarities, options, onClose }: { entry: ShowcaseEntry; rarities: Rarity[]; options: CardOptions; onClose: () => void }) {
    return (
        <CardZoom
            caption={entry.name}
            sub={entry.why}
            onClose={onClose}
            /* Links to the card's own page rather than the GitHub profile. The fanned tiles carry
               no caption, so without this the showcase pages have nothing linking to them from
               the home page. */
            actions={
                <Button asChild size="sm" variant="secondary">
                    <Link href={`/${entry.login}`}>{`Open @${entry.login}`}</Link>
                </Button>
            }
        >
            <ShowcaseCard entry={entry} rarities={rarities} options={options} />
        </CardZoom>
    );
}

/**
 * Faces of the trainers already here, sliding past under the hero. The track holds the list twice
 * and slides by half, so the loop has no seam; hovering stops it so a face can be clicked.
 */
function TrainerMarquee({ trainers }: { trainers: Pick<Profile, 'login' | 'avatar'>[] }) {
    if (trainers.length < 6) return null;

    return (
        <div className="group overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)]">
            <ul
                className="pokehub-marquee flex w-max py-2 group-hover:[animation-play-state:paused]"
                style={{ animationDuration: `${trainers.length * 2.5}s` }}
            >
                {[...trainers, ...trainers].map((t, i) => {
                    // The second copy only exists to close the loop: hidden from screen readers and the tab order.
                    const copy = i >= trainers.length;

                    return (
                        <li key={i} aria-hidden={copy || undefined} className="pr-3">
                            <Link
                                href={`/${t.login}`}
                                title={`@${t.login}`}
                                tabIndex={copy ? -1 : undefined}
                                className="ring-border hover:ring-primary block rounded-full ring-2 transition-[box-shadow,scale] hover:scale-110"
                            >
                                <img
                                    src={avatarUrl(t, 96)}
                                    alt={`@${t.login}`}
                                    loading="lazy"
                                    className="bg-muted size-12 rounded-full object-cover"
                                />
                            </Link>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

type DeckEntry = { login: string; name: string; profile: Profile; rarity: string; axes: Partial<Axes> };

/** Cards a visitor can see in the pile; the rest wait unmounted, since each one is a full holo stack. */
const VISIBLE = 4;
/** One pull: the top card's arc out and back under the deck, while the rest move up a place. */
const PULL_MS = 650;
/** Ask for the next batch while this many cards nobody has pulled yet are still waiting. */
const REFILL_AT = 4;
/** The most cards the deck keeps; the longest-ago pulls drop off the back. */
const KEEP = 40;

/**
 * Each layer a little lower and turned, so the pile reads as a hand-held deck. Position and turn
 * only, no scale: a scale change makes the browser re-draw every holo card on every frame, while
 * a move or a turn is the compositor's alone. Measured: scaled layers dropped a third of the frames.
 */
const layer = (depth: number) => `translate3d(0, ${depth * 14}px, 0) rotate(${[0, -4, 3, -2][depth]}deg)`;

/** One deck card. Memoised: a pull only moves the wrappers, and must not re-render four holo stacks. */
const DeckCard = memo(function DeckCard({ entry, rarities, options }: { entry: DeckEntry; rarities: Rarity[]; options: CardOptions }) {
    const rarity = rarityOf(rarities, entry.rarity);

    return <PokeCard profile={entry.profile} rarity={rarity} {...resolveOverrides(options, entry.axes, rarity)} />;
});

/**
 * An endless deck of real generated cards, gacha-style. A click sends the top card off in one arc
 * that ends under the pile (card.css pokehub-throw-*) while every other card moves up a place in
 * the same moment, so a pull is one movement rather than two.
 *
 * Lazy and endless: nothing is fetched until the deck is near the screen, and the next batch of
 * cards nobody has pulled yet is fetched in the background before the fresh ones run out
 * (LandingController::deck).
 */
function CardDeck({ rarities, options }: { rarities: Rarity[]; options: CardOptions }) {
    const ref = useRef<HTMLDivElement>(null);
    const [deck, setDeck] = useState<DeckEntry[]>([]);
    const [state, setState] = useState<'waiting' | 'ready' | 'empty'>('waiting');
    const [thrown, setThrown] = useState<string | null>(null);
    const [pulls, setPulls] = useState(0);
    const seen = useRef(new Set<string>());
    const loading = useRef(false);
    const lastPull = useRef(0);
    const decoded = useRef(new Set<string>());
    // Whether the spare under the pile may mount; see `shown` below.
    const [spare, setSpare] = useState(true);

    const load = useCallback(async () => {
        if (loading.current) return;
        loading.current = true;
        try {
            const res = await fetch(`/api/deck?seen=${[...seen.current].slice(-200).join(',')}`);
            const batch: DeckEntry[] = res.ok ? await res.json() : [];
            setDeck((d) => {
                const have = new Set(d.map((e) => e.login));
                const add = batch.filter((e) => !have.has(e.login));
                // Same array when nothing is new, so a small pool cannot loop on refills.
                if (!add.length) return d;

                // New trainers go right behind the cards on show, so the next pulls meet them first.
                return [...d.slice(0, VISIBLE), ...add, ...d.slice(VISIBLE)].slice(0, KEEP);
            });
            setState((s) => (s === 'waiting' ? (batch.length ? 'ready' : 'empty') : s));
        } catch {
            setState((s) => (s === 'waiting' ? 'empty' : s));
        } finally {
            loading.current = false;
        }
    }, []);

    // The first batch only once the deck is near the screen.
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        const io = new IntersectionObserver(
            ([e]) => {
                if (!e.isIntersecting) return;
                io.disconnect();
                load();
            },
            { rootMargin: '400px' },
        );
        io.observe(el);

        return () => io.disconnect();
    }, [load]);

    // The card on top has been seen; refill before the unseen ones run low. The photos of the next
    // few cards are decoded off the main thread now, so none is decoded in the frame it appears.
    useEffect(() => {
        if (!deck.length) return;
        seen.current.add(deck[0].login);
        if (deck.filter((e) => !seen.current.has(e.login)).length < REFILL_AT) load();
        for (const e of deck.slice(0, VISIBLE + 3)) {
            if (decoded.current.has(e.login)) continue;
            decoded.current.add(e.login);
            const img = new Image();
            img.src = avatarUrl(e.profile, 360);
            img.decode().catch(() => {});
        }
    }, [deck, load]);

    // The next spare mounts once the arc is over and the browser is idle, never mid-animation.
    useEffect(() => {
        if (thrown) return;
        const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 50));
        const cancel = window.cancelIdleCallback ?? window.clearTimeout;
        const id = idle(() => setSpare(true));

        return () => cancel(id);
    }, [thrown]);

    const pull = () => {
        // One pull at a time is enough; a quicker double click would cut the arc short.
        if (deck.length < 2 || performance.now() - lastPull.current < PULL_MS / 2) return;
        lastPull.current = performance.now();
        // In the same render as the click: the card that was the spare moves up into the pile, and
        // no new spare mounts until the arc is over.
        setSpare(false);
        setThrown(deck[0].login);
        setDeck((d) => [...d.slice(1), d[0]]);
        setPulls((p) => p + 1);
    };

    if (state === 'empty') return null;
    const top = deck[0];
    const topRarity = top && rarityOf(rarities, top.rarity);
    // The pile, plus one spare already mounted under it, so a pull moves cards rather than mounting
    // one. The next spare mounts only once the arc is over, never in the frame of the click.
    const shown = deck.slice(0, spare ? VISIBLE + 1 : VISIBLE);
    const back = thrown && !shown.some((e) => e.login === thrown) ? deck.find((e) => e.login === thrown) : undefined;

    return (
        <div ref={ref} className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_auto]">
            <div className="text-center lg:text-left">
                <Badge variant="secondary" className="mb-4 gap-1.5 px-3 py-1">
                    <Sparkles className="h-3 w-3" />
                    {'Pull a card'}
                </Badge>
                <h2 className="text-3xl font-black tracking-tight text-balance sm:text-4xl">{'Who is in the next pack?'}</h2>
                <p className="text-muted-foreground mx-auto mt-3 max-w-xl leading-relaxed text-pretty lg:mx-0">
                    {
                        'Tap the deck. The top card goes to the back and the next trainer turns up - every one a real card someone generated here, and the deck never runs out.'
                    }
                </p>
                {top ? (
                    <div
                        key={top.login}
                        className="animate-in fade-in slide-in-from-bottom-2 bg-background/60 mx-auto mt-6 max-w-sm rounded-xl border p-4 duration-500 lg:mx-0"
                    >
                        <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{topRarity.label}</p>
                        <p className="mt-1 truncate text-lg font-bold">{top.name}</p>
                        <p className="text-muted-foreground text-sm">@{top.login}</p>
                        <Link
                            href={`/${top.login}`}
                            className="text-primary mt-3 inline-flex items-center gap-1.5 text-sm font-semibold hover:underline"
                        >
                            {'Open this card'}
                            <ArrowRight className="h-4 w-4" />
                        </Link>
                    </div>
                ) : (
                    <div className="bg-muted/60 mx-auto mt-6 h-[7.5rem] max-w-sm animate-pulse rounded-xl border lg:mx-0" />
                )}
                <p className="text-muted-foreground mt-3 text-xs tabular-nums">{pulls === 0 ? 'Tap to pull' : `${pulls} pulled`}</p>
            </div>

            <button
                type="button"
                onClick={pull}
                disabled={!top}
                aria-label={top ? `Pull the next card. Showing ${top.name}` : 'Loading the deck'}
                className="focus-visible:ring-ring relative mx-auto aspect-[0.718] w-[min(70vw,280px)] cursor-pointer rounded-xl focus-visible:ring-2 focus-visible:outline-none disabled:cursor-progress"
            >
                {!top &&
                    [2, 1, 0].map((d) => (
                        <span
                            key={d}
                            className="bg-muted absolute inset-0 animate-pulse rounded-xl border"
                            style={{ transform: layer(d), zIndex: 10 - d }}
                        />
                    ))}
                {[...shown, ...(back ? [back] : [])].map((e) => {
                    const depth = deck.indexOf(e);
                    const flying = e.login === thrown;

                    return (
                        <div
                            key={e.login}
                            className="absolute inset-0 will-change-transform"
                            onAnimationEnd={(ev) => flying && ev.animationName.startsWith('pokehub-throw') && setThrown(null)}
                            style={
                                flying
                                    ? ({
                                          '--from': layer(0),
                                          '--to': layer(Math.min(depth, VISIBLE - 1)),
                                          // Two identical keyframes, alternated, so the next pull restarts the arc.
                                          animation: `${pulls % 2 ? 'pokehub-throw-a' : 'pokehub-throw-b'} ${PULL_MS}ms cubic-bezier(0.4, 0, 0.2, 1) both`,
                                      } as CSSProperties)
                                    : {
                                          // The spare sits exactly under the last visible card.
                                          transform: layer(Math.min(depth, VISIBLE - 1)),
                                          zIndex: 10 - depth,
                                          transition: `transform ${PULL_MS * 0.75}ms cubic-bezier(0.2, 0.8, 0.2, 1)`,
                                      }
                            }
                        >
                            <DeckCard entry={e} rarities={rarities} options={options} />
                            {depth === 0 && pulls > 0 && (
                                <span
                                    key={pulls}
                                    aria-hidden="true"
                                    className="pokehub-pull-flash pointer-events-none absolute inset-0 rounded-[4.55%/3.5%]"
                                />
                            )}
                        </div>
                    );
                })}
            </button>
        </div>
    );
}

export default function Landing({
    showcase,
    trainers = [],
    trainerCount = 0,
    showLogin,
    status,
    wrapped,
}: {
    showcase: ShowcaseEntry[];
    /** The first showcase trainer's running year, deferred (LandingController::index). */
    wrapped?: { year: number; stats: WrappedStats } | null;
    /** Random public generated cards: faces for the marquee (LandingController::pool). */
    trainers?: Pick<Profile, 'login' | 'avatar'>[];
    trainerCount?: number;
    showLogin?: boolean;
    status?: string;
}) {
    const { auth } = usePage<SharedData>().props;
    const { options } = useCardOptions();
    const rarities = useMemo(() => raritiesFromOptions(options), [options]);
    const [zoom, setZoom] = useState<ShowcaseEntry | null>(null);
    const closeZoom = useCallback(() => setZoom(null), []);

    // The gate and the hand both draw the same four cards, so they share one idle rotation and a
    // card keeps its turn across the breakpoint.
    const fanned = Math.min(showcase.length, 4);

    const signedIn = !!auth?.user;
    const ctaHref = signedIn ? '/dashboard' : '/login';
    // Signed out, /login is this same page with the panel open, so the visit must not reset scroll
    // or tear this component down: opening the panel would otherwise throw the visitor back to the
    // top of the page. Signed in, /dashboard is a real navigation and should behave normally.
    const ctaProps = signedIn ? {} : { preserveScroll: true, preserveState: true };

    return (
        <div className="bg-background text-foreground min-h-screen">
            {/* Matches the server-rendered <title> in LandingController's Seo block. Inertia
                rewrites it after hydration, so a stale string here would make the tab disagree
                with the share card and with what Google indexed. */}
            <Head title="PokeHub - any GitHub profile as a Pokémon card" />

            {/* First, not last: this renders its own mark at the point it sits in the document, and
                that mark is what "the top of the page" means to it. The button itself is `fixed`
                with a z-index, so nothing about where it appears on screen depends on being here.
                The landing is by far the longest scroll in the app - hero, four sections, the FAQ
                and the CTA - which is what makes it worth having here and nowhere shorter. */}
            <BackToTop />

            <header className="border-border/60 bg-background/80 sticky top-0 z-30 border-b backdrop-blur-md">
                <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-3">
                    <Link href="/" className="flex items-center gap-2 text-lg font-black tracking-tight">
                        <Pokeball className="h-5 w-5" strokeWidth={4} />
                        <span>
                            <span className="text-primary">Poke</span>
                            <span className="text-amber-400">Hub</span>
                        </span>
                    </Link>
                    <div className="ml-auto flex items-center gap-0.5">
                        <ThemeSwitch />
                        {/* Not a Link: an external destination, so it must be a real anchor that a
                            middle click opens and a crawler follows. rel closes the reverse-tabnabbing
                            hole target="_blank" opens. */}
                        <a
                            href={REPO_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="PokeHub source on GitHub"
                            title="PokeHub source on GitHub"
                            className={ICON_BUTTON}
                        >
                            <GithubMark />
                        </a>
                        <Button asChild size="sm" variant={signedIn ? 'outline' : 'default'} className="ml-1.5">
                            <Link href={ctaHref} {...ctaProps}>
                                {signedIn ? 'Dashboard' : 'Sign in'}
                            </Link>
                        </Button>
                    </div>
                </div>
            </header>

            {/* ---------- hero ---------- */}
            <section className="relative isolate overflow-hidden">
                {/* A hairline grid and one oversized Poké Ball outline carry the whole backdrop:
                    no blur, no gradient wash, nothing competing with the cards. */}
                <GridBackdrop />

                {/* One rhythm for the page: every section below is py-14, so the hero closes on the
                    same value and only its top is larger. Wider than the rest of the page, because
                    the fanned cards need the extra gutter to open into. */}
                <div className="mx-auto max-w-7xl px-4 pt-12 pb-14 sm:pt-16">
                    {/* A real 3-column grid, not absolutely positioned decoration: the gate can then
                        never land on the headline at any width, which is exactly what percentage
                        offsets could not promise. The centre column is a fixed measure, so the two
                        gutters are whatever is left and the cards scale into them. */}
                    <div className="grid items-center gap-8 xl:grid-cols-[1fr_minmax(0,40rem)_1fr]">
                        <div className="hidden items-center justify-end xl:flex">
                            {showcase.slice(0, 2).map((s, i) => (
                                <FanCard
                                    key={s.login}
                                    entry={s}
                                    index={i}
                                    count={fanned}
                                    fan={FAN[i]}
                                    rarities={rarities}
                                    options={options}
                                    onZoom={setZoom}
                                />
                            ))}
                        </div>

                        <div className="text-center">
                            <Badge variant="secondary" className="mb-4 gap-1.5 px-3 py-1">
                                <Sparkles className="h-3 w-3" />
                                {'Straight from live GitHub data'}
                            </Badge>
                            {/* hyphens-none + break-normal: the browser was splitting "GitHub-mu" across
                                lines, which read as a typo on the most prominent line of the page. */}
                            <h1 className="text-4xl leading-[1.08] font-black tracking-tight text-balance hyphens-none sm:text-5xl lg:text-6xl">
                                {'Turn any GitHub profile into a Pokémon card'}
                            </h1>
                            <p className="text-muted-foreground mx-auto mt-4 max-w-xl leading-relaxed text-pretty">
                                {
                                    'Type a username - yours or anyone’s. Their public GitHub stats are read once and printed onto a real card frame. No sign-in, nothing to fill in.'
                                }
                            </p>

                            {/* The page's primary action, and it is not the sign-in any more: the search box
                                is the product, and asking for an account before anyone has seen a card was
                                the whole problem with the old hero. Signing in is offered where it means
                                something - on a card, to claim it. */}
                            <GenerateForm />

                            {/* The search box is the one action here. Everything else this column used to
                                offer as buttons now has its own section below (Wrapped, how it works), and
                                the gallery is one quiet line: the marquee under the hero shows who is in it. */}
                            {trainerCount > 0 && (
                                <Link
                                    href="/cards"
                                    className="text-muted-foreground hover:text-foreground group mt-6 inline-flex items-center gap-1.5 text-sm transition-colors"
                                >
                                    <span className="text-foreground font-semibold tabular-nums">{trainerCount.toLocaleString('en')}</span>
                                    {' trainers already have a card · Browse the gallery'}
                                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                                </Link>
                            )}
                        </div>

                        <div className="hidden items-center justify-start xl:flex">
                            {showcase.slice(2, 4).map((s, i) => (
                                <FanCard
                                    key={s.login}
                                    entry={s}
                                    index={i + 2}
                                    count={fanned}
                                    fan={FAN[i + 2]}
                                    rarities={rarities}
                                    options={options}
                                    onZoom={setZoom}
                                />
                            ))}
                        </div>
                    </div>

                    {/* Below xl the gutters are too narrow to open a gate into, so the four cards
                        close into a held hand under the search box instead - same fan, one arc
                        rather than two. Hiding them entirely would mean a phone never sees a card
                        before scrolling past the whole pitch. */}
                    <div className="mx-auto mt-12 flex w-full max-w-lg items-start justify-center xl:hidden">
                        {showcase.slice(0, 4).map((s, i) => (
                            <FanCard
                                key={s.login}
                                entry={s}
                                index={i}
                                count={fanned}
                                fan={HAND[i]}
                                rarities={rarities}
                                options={options}
                                onZoom={setZoom}
                            />
                        ))}
                    </div>
                </div>
            </section>

            {/* ---------- trainers ---------- */}
            <section aria-label="Trainers on PokeHub" className="mx-auto max-w-6xl px-4">
                <TrainerMarquee trainers={trainers} />
            </section>

            {/* ---------- deck ---------- */}
            <section id="deck" className="mx-auto max-w-6xl px-4 py-14">
                <CardDeck rarities={rarities} options={options} />
            </section>

            {/* ---------- wrapped ---------- */}
            {/* Right under the hero: the card is the first thing a visitor makes, the year is the
                second, and it plays here on a real trainer so nobody has to imagine it. */}
            <BallRule />
            <section id="wrapped" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-14">
                <div className="bg-card relative overflow-hidden rounded-2xl border">
                    <LinePokeball still className="text-muted-foreground/20 -top-16 -left-16" size="h-40 w-40" />
                    <div className="relative grid items-center gap-10 p-6 sm:p-10 lg:grid-cols-[minmax(0,1fr)_300px]">
                        <div>
                            <Badge variant="secondary" className="mb-4 gap-1.5 px-3 py-1">
                                <CalendarDays className="h-3 w-3" />
                                {`PokeHub Wrapped ${new Date().getFullYear()}`}
                            </Badge>
                            <h2 className="text-3xl font-black tracking-tight text-balance sm:text-4xl">{'Your year on GitHub, as a story'}</h2>
                            <p className="text-muted-foreground mt-3 max-w-xl leading-relaxed text-pretty">
                                {
                                    'Every card comes with its year: contributions, streak, best month and signature repo, printed under the card like the bottom half of a trading card - with a power level to show for it.'
                                }
                            </p>
                            <ul className="mt-6 grid gap-3 sm:grid-cols-2">
                                {WRAPPED_FEATURES.map((f) => (
                                    <li key={f.title} className="bg-background/60 flex gap-3 rounded-xl border p-4">
                                        <span className="bg-primary/15 text-primary grid h-9 w-9 shrink-0 place-items-center rounded-full">
                                            <f.icon className="h-4 w-4" />
                                        </span>
                                        <span>
                                            <span className="block text-sm font-semibold">{f.title}</span>
                                            <span className="text-muted-foreground mt-0.5 block text-sm leading-relaxed text-pretty">{f.body}</span>
                                        </span>
                                    </li>
                                ))}
                            </ul>
                            {/* No second search box: the one in the hero makes the card, and every card
                                page opens its Wrapped. This only takes the visitor back up to it. */}
                            <Button
                                size="lg"
                                className="mt-7 h-12 gap-2 px-6 text-base"
                                onClick={() => {
                                    const input = document.querySelector<HTMLInputElement>('input[name="login"]');
                                    input?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                    input?.focus({ preventScroll: true });
                                }}
                            >
                                <Search className="h-4 w-4" />
                                {'Find your card first'}
                            </Button>
                            <p className="text-muted-foreground mt-3 text-xs">{'Every card page opens its Wrapped.'}</p>
                        </div>

                        <div className="mx-auto w-full max-w-[300px]">
                            <Deferred data="wrapped" fallback={<div className="bg-muted aspect-[9/16] animate-pulse rounded-[28px] border" />}>
                                {wrapped && showcase[0] ? (
                                    <div className="space-y-3">
                                        <StoryPhone card={showcase[0]} stats={wrapped.stats} year={wrapped.year} slug={showcase[0].login} />
                                        <Link
                                            href={`/${showcase[0].login}/${wrapped.year}`}
                                            className="text-muted-foreground hover:text-foreground flex items-center justify-center gap-1.5 text-sm transition-colors"
                                        >
                                            {`${showcase[0].name}'s ${wrapped.year}`}
                                            <ArrowRight className="h-3.5 w-3.5" />
                                        </Link>
                                    </div>
                                ) : (
                                    <div />
                                )}
                            </Deferred>
                        </div>
                    </div>
                </div>
            </section>

            {/* ---------- types + rarity ---------- */}
            <BallRule />
            <section className="mx-auto max-w-6xl px-4 py-14">
                <div className="grid gap-4 lg:grid-cols-2">
                    {/* energy types */}
                    <div className="bg-card relative overflow-hidden rounded-2xl border p-6">
                        {/* Cropped by its corner to 41.6% of the disc (grid-sampled, target was
                            40%). The 160px box at a -64px inset is what produces that: it leaves
                            the shell's centre ~16px inside each edge, and the two circular segments
                            the corner cuts away take the rest. Move the inset and the fraction moves
                            with it - they are not independent.

                            This panel keeps its ball because the type pills leave the bottom-right
                            corner empty. The rarity panel next door used to carry the opposite half
                            of the pair off its top-left, and had nowhere to put it: a 160px disc
                            centred 16px inside that corner drew a hairline straight through "Every
                            card has a rarity". Pushing it out far enough to clear the heading left a
                            16px tick, so the decoration went instead of the text moving. */}
                        <LinePokeball still className="text-muted-foreground/25 -right-16 -bottom-16" size="h-40 w-40" />
                        <h3 className="text-xl font-bold tracking-tight">{'Eleven energy types'}</h3>
                        <p className="text-muted-foreground mt-2 text-sm leading-relaxed text-pretty">
                            {'The language you write most decides your element. Mostly Python? Psychic. Mostly Rust? Fire.'}
                        </p>
                        <div className="mt-4 flex flex-wrap gap-2">
                            {TYPES.map((ty) => (
                                <span
                                    key={ty.slug}
                                    className="inline-flex items-center gap-1.5 rounded-full py-1 pr-3 pl-1 text-xs font-medium"
                                    /* The label is mixed toward the theme foreground rather than set to the raw
                                       type colour: Lightning (#f4cb3a) and Colorless (#b7bcbf) are unreadable as
                                       text on a light background. Mixing keeps the hue and passes contrast in
                                       both themes, since --foreground flips with the theme. */
                                    style={{
                                        background: `${ty.color}1f`,
                                        color: `color-mix(in oklab, ${ty.color} 45%, var(--foreground))`,
                                        border: `1px solid ${ty.color}55`,
                                    }}
                                >
                                    <span className="grid h-5 w-5 place-items-center rounded-full" style={{ background: ty.color }}>
                                        <img src={`/img/types/${ty.slug}.png`} alt="" className="h-3 w-3 object-contain" loading="lazy" />
                                    </span>
                                    {ty.label}
                                </span>
                            ))}
                        </div>
                    </div>

                    {/* rarity ladder */}
                    <div className="bg-card relative overflow-hidden rounded-2xl border p-6">
                        <h3 className="text-xl font-bold tracking-tight">{'Every card has a rarity'}</h3>
                        <p className="text-muted-foreground mt-2 text-sm leading-relaxed text-pretty">
                            {'From a single diamond to the crown. Your profile decides the foil and the shine, not you.'}
                        </p>
                        <ol className="mt-4 space-y-2">
                            {RARITY_LADDER.map((r, i) => (
                                <li key={r.label} className="flex items-center gap-3">
                                    <span className="flex w-14 shrink-0 items-center gap-0.5">
                                        {Array.from({ length: r.dots }).map((_, d) => (
                                            <span
                                                key={d}
                                                aria-hidden="true"
                                                className={`inline-block h-2.5 w-2.5 ${r.symbol === 'diamond' ? 'rotate-45' : ''}`}
                                                style={{
                                                    background: ['#b7bcbf', '#b7bcbf', '#f4cb3a', '#f4cb3a', '#ec74ac'][i],
                                                    clipPath:
                                                        r.symbol === 'star'
                                                            ? 'polygon(50% 0,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%)'
                                                            : r.symbol === 'crown'
                                                              ? 'polygon(0 100%,15% 30%,35% 60%,50% 10%,65% 60%,85% 30%,100% 100%)'
                                                              : undefined,
                                                    borderRadius: r.symbol === 'diamond' ? '2px' : undefined,
                                                }}
                                            />
                                        ))}
                                    </span>
                                    <span className="text-sm font-medium">{r.label}</span>
                                    {/* a widening bar reads as "rarer" without needing a number */}
                                    <span className="bg-muted ml-auto h-1.5 w-full max-w-[9rem] overflow-hidden rounded-full">
                                        <span
                                            className="block h-full rounded-full"
                                            style={{
                                                width: `${20 + i * 20}%`,
                                                background: ['#b7bcbf', '#8fa3ad', '#f4cb3a', '#ec8a34', '#ec74ac'][i],
                                            }}
                                        />
                                    </span>
                                </li>
                            ))}
                        </ol>
                    </div>
                </div>
            </section>

            {/* ---------- how it works ---------- */}
            {/* Plain ground on purpose: the FAQ band sits directly below, and two `bg-muted/30`
                sections back to back merge into one slab with a stray hairline through it. */}
            <section id="how">
                <div className="mx-auto max-w-6xl px-4 py-14">
                    <h2 className="mb-7 text-center text-2xl font-bold tracking-tight text-balance sm:text-3xl">
                        {'From profile to card in four steps'}
                    </h2>

                    <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        {STEPS.map((s) => (
                            <li key={s.n} className="bg-card hover:border-primary/50 relative rounded-xl border p-5 transition-colors">
                                {/* Outlined, not filled: the same hairline language as the balls and
                                   rules, and it keeps Lightning-yellow off a white pill. */}
                                <span
                                    className="inline-flex h-9 w-9 items-center justify-center rounded-full border-2 font-mono text-sm font-bold"
                                    style={{
                                        borderColor: STEP_COLORS[s.n - 1],
                                        color: `color-mix(in oklab, ${STEP_COLORS[s.n - 1]} 45%, var(--foreground))`,
                                    }}
                                >
                                    {s.n}
                                </span>
                                <h3 className="mt-4 font-semibold">{s.title}</h3>
                                <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed text-pretty">{s.body}</p>
                            </li>
                        ))}
                    </ol>

                    {/* The walkthrough, under the four steps rather than over them: the steps answer
                        "what happens" at a glance and the video is the long version for whoever
                        wants it, so the section still works for someone who never presses play.

                        `loading="lazy"` because the YouTube player is about a megabyte of script and
                        this sits far below the fold - the cards at the top must not wait on it. The
                        nocookie host for the same reason the page ends on a "Public Data Only"
                        badge: nothing else here follows anyone around. The 16:9 box comes from
                        aspect-video, so the frame cannot letterbox at any width. */}
                    <div className="bg-card mt-8 overflow-hidden rounded-xl border">
                        <iframe
                            className="aspect-video w-full"
                            src="https://www.youtube-nocookie.com/embed/71vvcPnOfsk"
                            title="Turn any GitHub profile into a holographic trading card"
                            loading="lazy"
                            referrerPolicy="strict-origin-when-cross-origin"
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                            allowFullScreen
                        />
                    </div>
                </div>
            </section>

            {/* ---------- faq ---------- */}
            {/* Its own band rather than more cards on the page background: the four steps above and
                the CTA below are both card grids, so without a change of ground the questions read
                as a third one. The step section drops its band so two never sit edge to edge. */}
            <section id="faq" className="border-border/60 bg-muted/30 border-y">
                <div className="mx-auto max-w-6xl px-4 py-14">
                    <h2 className="mb-7 text-center text-2xl font-bold tracking-tight text-balance sm:text-3xl">{'Questions'}</h2>

                    {/* <details>, not a state-driven accordion: open/close, keyboard, and find-in-page
                        all come from the browser, and the answers are in the DOM for search engines
                        whether or not React has hydrated. */}
                    <div className="space-y-3">
                        {FAQ.map((f) => (
                            <details key={f.q} className="bg-card group rounded-xl border px-5 open:pb-1">
                                <summary className="flex cursor-pointer list-none items-center gap-3 py-4 font-semibold [&::-webkit-details-marker]:hidden">
                                    {f.q}
                                    <ChevronDown className="text-muted-foreground ml-auto h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
                                </summary>
                                {/* One row per question, but the ANSWER keeps a readable measure -
                                    the row is 1150px wide and prose is not. */}
                                <p className="text-muted-foreground max-w-3xl pb-4 text-sm leading-relaxed text-pretty">{f.a}</p>
                            </details>
                        ))}
                    </div>
                </div>
            </section>

            {/* ---------- closing ---------- */}
            <section className="mx-auto max-w-6xl px-4 py-14">
                <div className="bg-card relative isolate overflow-hidden rounded-2xl border px-6 py-14 text-center">
                    {/* Background film.

                        A 16:9 iframe has to COVER a panel whose height comes from its own text, and
                        the usual vh/vw trick sizes against the viewport rather than the box - close
                        on a full-width desktop panel, wrong on every other width. Container units
                        solve it exactly: this wrapper is `inset-0`, so it has a definite size and
                        can take `container-type: size`, and the frame then asks for whichever of
                        100cqw / 100cqh does not leave a gap.

                        Muted is not a preference, it is the price of autoplay - a browser will not
                        start a video with sound unprompted, and one that starts talking under a
                        sign-in button would deserve the mute anyway. `loop` needs `playlist` naming
                        the same id or YouTube plays it once and stops on a black frame.

                        `motion-reduce:hidden` drops the whole thing for anyone who has asked their
                        system for less movement. The panel falls back to the flat `bg-card` it had
                        before, which is why the tint below is a separate layer rather than baked
                        into the frame. */}
                    <div className="[container-type:size] pointer-events-none absolute inset-0 -z-10 overflow-hidden motion-reduce:hidden">
                        <iframe
                            className="absolute top-1/2 left-1/2 h-[max(100cqh,56.25cqw)] w-[max(100cqw,177.78cqh)] -translate-x-1/2 -translate-y-1/2 border-0"
                            src="https://www.youtube-nocookie.com/embed/RQVeKSiVwJI?autoplay=1&mute=1&loop=1&playlist=RQVeKSiVwJI&controls=0&playsinline=1&rel=0&modestbranding=1&iv_load_policy=3&disablekb=1&fs=0"
                            title="PokeHub"
                            loading="lazy"
                            referrerPolicy="strict-origin-when-cross-origin"
                            allow="autoplay; encrypted-media"
                            // Decoration, not content: nothing here to read, and a tab stop into a
                            // frame with no controls is a dead end.
                            aria-hidden="true"
                            tabIndex={-1}
                        />
                    </div>
                    {/* The film is behind a heading, a paragraph and two badges, so it has to lose
                        most of its contrast to them. Its own layer rather than a filter on the
                        frame, so the reduced-motion fallback above still leaves a solid panel. */}
                    <div className="bg-card/80 pointer-events-none absolute inset-0 -z-10" />
                    {/* The page's one moving thing, moved here from the hero: behind a closing CTA
                        the capture wobble is the point, whereas behind the headline it was 34rem of
                        motion under text people were trying to read.

                        Cropped by the bottom-right corner, the same treatment and the same inset as
                        the types panel further up, so the page has one corner-ball idiom rather than
                        two. It used to sit bottom-centre, which put a moving hairline behind the
                        button and the badges - everything on this panel is centred, so the centre
                        was the one column it could not have. The corner is the only region no
                        content reaches at any width, which is what lets the wobble stay. */}
                    <LinePokeball className="-right-16 -bottom-16 -z-10 opacity-[0.10] dark:opacity-[0.14]" size="h-40 w-40" tilt="12deg" />
                    {/* Only the button says "Sign in": it is the thing being clicked, and repeating
                        it in the heading and the body reads as nagging. */}
                    <h2 className="text-2xl font-bold tracking-tight text-balance sm:text-3xl">
                        {signedIn ? 'Your card is waiting' : 'Claim the card with your name on it'}
                    </h2>
                    <p className="text-muted-foreground mx-auto mt-2.5 max-w-md text-sm leading-relaxed text-pretty">
                        {signedIn
                            ? 'Open your dashboard to restyle it, publish it, or copy the README embed.'
                            : 'Anyone can generate your card up there, and someone may already have. Signing in makes it yours - regenerate it, restyle it, or make it private.'}
                    </p>
                    {/* One button now. The gallery used to sit beside it as the second of two
                        choices, and it has moved to the hero - a visitor should meet other
                        trainers' cards before scrolling the whole page, not after. What is left
                        here is the single thing this panel is actually for. */}
                    <div className="mt-7 flex justify-center">
                        <Button asChild size="lg" className="h-12 gap-2.5 px-7 text-base">
                            <Link href={ctaHref} {...ctaProps}>
                                {!signedIn && <GithubMark />}
                                {signedIn ? 'Go to dashboard' : 'Continue with GitHub'}
                            </Link>
                        </Button>
                    </div>

                    {/* The objections that stop a signup, answered where the click happens rather
                        than three sections up in the FAQ. One claim per badge: run together on a
                        single line with interpuncts they read as one long phrase and neither
                        landed. Same Badge the hero opens with, so the page starts and ends on the
                        same shape. */}
                    <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                        <Badge variant="secondary" className="px-3 py-1 font-normal">
                            {'Free'}
                        </Badge>
                        <Badge variant="secondary" className="px-3 py-1 font-normal">
                            {'Public Data Only'}
                        </Badge>
                    </div>
                </div>
            </section>

            {/* Centred, and wide enough to stay on one line: every other block on the page is
                centred, so `sm:text-left` on a max-w-xl paragraph left the page ending on a
                two-line ragged block hanging off the left rail. */}
            <footer className="border-border/60 border-t">
                <div className="text-muted-foreground mx-auto max-w-6xl px-4 py-7 text-center text-xs">
                    <p className="mx-auto max-w-3xl text-pretty">
                        {'Built from public GitHub data. An unofficial fan project, not affiliated with Nintendo or The Pokémon Company.'}
                    </p>
                </div>
            </footer>

            {zoom && <ZoomOverlay entry={zoom} rarities={rarities} options={options} onClose={closeZoom} />}
            {/* Driven by the URL, not by local state: /login renders this page with showLogin set,
                so the panel survives a reload and a shared link, and Back closes it. */}
            {showLogin && !signedIn && <LoginPanel status={status} />}
        </div>
    );
}
