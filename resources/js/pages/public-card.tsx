import AppLogoIcon from '@/components/app-logo-icon';
import { CardZoom } from '@/components/card-zoom';
import LinePokeball from '@/components/line-pokeball';
import { PokeCard } from '@/components/PokeCard';
import { ShareLinks } from '@/components/share-links';
import { Button } from '@/components/ui/button';
import WaitLine from '@/components/wait-line';
import { month, num, powerLevel, type WrappedStats } from '@/components/wrapped-frame';
import { StoryPhone } from '@/components/wrapped-preview';
import { autoDualType, resolveOverrides, type Axes } from '@/lib/cardModel';
import { useCardOptions } from '@/lib/options';
import { langType, raritiesFromOptions, rarityOf, typeColor, type Profile } from '@/lib/rarities';
import { type SharedData } from '@/types';
import { Deferred, Head, Link, router, usePage } from '@inertiajs/react';
import { ArrowRight, CalendarDays, Check, Download, Link2, Loader2, MapPin } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

type CardData = { profile: Profile; rarity: string; axes: Axes };

const compact = (n: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n || 0);

// Same mark as the login button; lucide deprecated its brand icons.
function GithubMark() {
    return (
        <svg className="mr-1.5 h-4 w-4" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.4 7.4 0 0 1 2-.27c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
        </svg>
    );
}

/** A stat plate, outlined in the card's energy colour so the row reads as one set. */
function Stat({ label, value, accent, icon, className }: { label: string; value: string; accent: string; icon?: string; className?: string }) {
    return (
        <div
            className={`bg-muted/40 rounded-lg border px-2 py-2 text-center ${className ?? ''}`}
            style={{ borderColor: `color-mix(in oklab, ${accent} 45%, transparent)` }}
        >
            <p className="flex items-center justify-center gap-1 text-sm font-semibold tabular-nums">
                {icon && <img src={icon} alt="" className="h-3.5 w-3.5" />}
                <span className="truncate">{value}</span>
            </p>
            <p className="text-muted-foreground text-[11px] tracking-wide uppercase">{label}</p>
        </div>
    );
}

/**
 * What the footer offers, given who is reading.
 *
 * Anyone can generate any handle, so the visitor may well be the person on the card. Signing in
 * claims the handle GitHub authenticates, never the card being viewed, so the signed-out copy says
 * so rather than promising something the server will not do.
 */
function ctaFor(signedIn: boolean, mine: boolean, login: string) {
    if (mine) {
        return {
            title: 'This one is yours',
            body: 'Open the dashboard to regenerate it, restyle the frame, or make it private.',
            label: 'Go to dashboard',
            href: '/dashboard',
        };
    }

    return signedIn
        ? {
              title: 'Your GitHub profile is a card too',
              body: 'This one belongs to @' + login + '. Yours is in your dashboard, built from your public stats the same way this was.',
              label: 'Go to dashboard',
              href: '/dashboard',
          }
        : {
              title: `Is @${login} you?`,
              body: `Then sign in with GitHub and this card is yours to regenerate, restyle or take down. You can only claim the handle you sign in as - if you are not @${login}, signing in gets you your own card instead.`,
              label: 'Log in to claim or regenerate',
              href: '/login',
          };
}

/**
 * Shown beside a card whose AI text is still being written. The card itself is already real -
 * stats, element, rarity, foil - so this says what is left rather than asking anyone to wait blind.
 */
function Writing({ login, rarity, accent }: { login: string; rarity: string; accent: string }) {
    const steps: [string, boolean][] = [
        ['GitHub profile read', true],
        [`Rarity rolled: ${rarity}`, true],
        ['Writing the Pokédex entry and two attacks', false],
    ];

    return (
        <div
            role="status"
            className="bg-muted/40 rounded-lg border p-3 text-left"
            style={{ borderColor: `color-mix(in oklab, ${accent} 45%, transparent)` }}
        >
            <p className="flex items-center gap-2 text-sm font-semibold">
                <LinePokeball decorative={false} size="size-5" strokeWidth={5} tilt="14deg" />
                <WaitLine />
            </p>
            <ul className="text-muted-foreground mt-2 space-y-1 text-xs">
                {steps.map(([label, done]) => (
                    <li key={label} className="flex items-center gap-2">
                        {done ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        {label}
                    </li>
                ))}
            </ul>
            <p className="text-muted-foreground mt-2 text-xs">The card is ready to use; @{login}'s flavour text lands here in a minute or so.</p>
        </div>
    );
}

export default function PublicCard({
    owner,
    card,
    pending = false,
    wrapped,
}: {
    owner: { name: string; slug: string; avatar: string | null };
    card: CardData;
    /** Its AI text is still being written; see GithubCardService::writeLore. */
    pending?: boolean;
    /** This year on GitHub, deferred so the card never waits on it (PublicCardController::show). */
    wrapped?: { year: number; stats: WrappedStats } | null;
}) {
    const { auth } = usePage<SharedData>().props;
    const { options } = useCardOptions();
    const rarity = rarityOf(raritiesFromOptions(options), card.rarity);
    const profile: Profile = { ...card.profile, rarity: card.rarity };
    const overrides = useMemo(() => resolveOverrides(options, card.axes, rarity), [options, card.axes, rarity]);

    const [zoomed, setZoomed] = useState(false);

    // Poll while the AI writes, and flash the card once when its text arrives.
    const [justLanded, setJustLanded] = useState(false);
    const wasPending = useRef(pending);
    useEffect(() => {
        if (wasPending.current && !pending) setJustLanded(true);
        wasPending.current = pending;
        if (!pending) return;
        const id = setInterval(() => router.reload({ only: ['card', 'pending'] }), 3000);

        return () => clearInterval(id);
    }, [pending]);
    const closeZoom = useCallback(() => setZoomed(false), []);
    const [copied, setCopied] = useState(false);
    const [saving, setSaving] = useState(false);
    // Guarded for SSR: package.json has a `build:ssr` script, where a bare `window` would throw.
    const origin = typeof window === 'undefined' ? '' : window.location.origin;

    // Matched on the GitHub handle rather than the slug, since an unclaimed card has no owner row
    // and the handle is the only thing both sides can agree on.
    const mine = !!auth?.user?.github_login && auth.user.github_login.toLowerCase() === (profile.login || '').toLowerCase();
    const cta = ctaFor(!!auth?.user, mine, profile.login);

    /*
     * The page tints itself to whatever the card actually draws.
     *
     * Both halves have to be derived the same way PokeCard derives them. The dual type is the one
     * that bites: `resolveOverrides` leaves it undefined for the 'auto' sentinel and the face falls
     * back to the second language, so reading the override alone showed one badge beside a card
     * that was visibly wearing two.
     *
     * The accent keys off the resolved element rather than the top language, since an admin-set
     * type would otherwise leave the page one colour and the card another.
     */
    const element = overrides.element ?? langType(profile.top_lang);
    const dualElement = overrides.dualType ?? autoDualType(profile.langs, overrides.generation ?? '1-gen', element);
    const elements = dualElement && dualElement !== element ? [element, dualElement] : [element];

    const accent = typeColor(element);
    // Null on a single-typed card, which is what makes the ambient fall back to one flat colour
    // and the panel edge stay unblended.
    const accent2 = elements.length > 1 ? typeColor(dualElement) : null;
    const edge = accent2 ? `color-mix(in oklab, ${accent} 62%, ${accent2})` : accent;

    const copyLink = () => {
        navigator.clipboard.writeText(window.location.href);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
    };

    // Built from the slug rather than location.href, so a link pasted with a query string or the
    // other casing of the login does not propagate.
    const shareUrl = encodeURIComponent(`${origin}/${owner.slug}`);
    const shareText = encodeURIComponent(`${owner.name} as a Pokémon card`);

    /*
     * Warm the link preview.
     *
     * og:image points at `/{slug}.png`, and the first request for one renders the card in headless
     * Chromium: measured 7.4-9.2 seconds cold, 0.36 warm. Every scraper that fetches an og:image -
     * WhatsApp, X, Slack, Discord, Telegram - gives up long before that, so the FIRST time a card
     * was shared the preview came back with no picture, and only worked afterwards once someone had
     * pulled the image by hand. That is the "OG sometimes does not show" bug, and it is a race, not
     * a missing tag: the tags themselves have always been in the server-rendered HTML.
     *
     * A scraper never runs this - it does not execute the bundle. That is the point. The card page
     * is what a person opens BEFORE they paste the link anywhere, so warming it here means the file
     * is already on disk by the time anything scrapes it.
     *
     * HEAD, not GET: the controller still renders and caches, and the body is thrown away, so this
     * costs the visitor nothing on a page that already carries a full card. Failures are ignored on
     * purpose - it is a warm-up, and the throttle refusing it is not something to report.
     */
    useEffect(() => {
        // Not while the AI is still writing: that image would be stale a minute later.
        if (pending) return;
        fetch(`/${owner.slug}.png`, { method: 'HEAD' }).catch(() => {});
    }, [owner.slug, pending]);

    const savePng = async () => {
        setSaving(true);
        try {
            // Fetched into a blob rather than a plain `<a download>`, because the first request
            // for a card renders it in headless Chromium and takes several seconds. This way the
            // button can show that something is happening.
            const res = await fetch(`/${owner.slug}.png`);
            if (!res.ok) throw new Error(String(res.status));
            const href = URL.createObjectURL(await res.blob());
            const a = document.createElement('a');
            a.href = href;
            a.download = `${owner.slug}-pokehub.png`;
            a.click();
            URL.revokeObjectURL(href);
        } catch {
            // Throttled, or the capture failed. Opening the URL shows what happened rather than
            // leaving a button that quietly does nothing.
            window.open(`/${owner.slug}.png`, '_blank', 'noopener');
        } finally {
            setSaving(false);
        }
    };

    return (
        <>
            <Head title={`${owner.name} - PokeHub`} />

            <div className="bg-background text-foreground relative min-h-screen overflow-hidden">
                {/* One wash at each end of the screen, carrying the card's elements: the primary
                    above, the secondary below. A single type puts the same colour at both ends.
                    Both drift slowly (card.css), so the page breathes rather than sitting flat. */}
                <div
                    aria-hidden="true"
                    className="pokehub-ambient-top pointer-events-none absolute inset-x-0 top-0 h-[460px] opacity-[0.14] blur-3xl"
                    style={{ background: `radial-gradient(75% 100% at 50% 0%, ${accent}, transparent)` }}
                />
                <div
                    aria-hidden="true"
                    className="pokehub-ambient-bottom pointer-events-none absolute inset-x-0 bottom-0 h-[460px] opacity-[0.14] blur-3xl"
                    style={{ background: `radial-gradient(75% 100% at 50% 100%, ${accent2 ?? accent}, transparent)` }}
                />
                {/* The logo mark again, huge and faint, behind the card. */}
                <AppLogoIcon
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-24 -left-32 h-[34rem] w-[34rem] opacity-[0.05] sm:-left-24"
                    strokeWidth={1}
                />

                <div className="relative mx-auto flex max-w-3xl flex-col gap-4 px-3 py-6 sm:px-4">
                    <header className="flex justify-center">
                        <Link href="/" className="flex items-center gap-2">
                            <AppLogoIcon className="h-5 w-5" strokeWidth={5} />
                            <span className="text-xl font-black tracking-tight">
                                <span className="text-primary">Poke</span>
                                <span className="text-amber-400">Hub</span>
                            </span>
                        </Link>
                    </header>

                    {/* One panel holding the card and everything said about it, tinted with the
                        card's energy colour like the dashboard's.

                        No overflow-hidden, and that is load-bearing: the card tilts in 3D
                        (usePointerTilt) and carries a drop shadow, both of which paint outside its
                        layout box, and there is less panel padding above it than the tilt needs. */}
                    <div className="bg-card rounded-2xl border shadow-sm" style={{ borderColor: `color-mix(in oklab, ${edge} 45%, transparent)` }}>
                        {/* items-start: the card is far taller than the details beside it. */}
                        <div className="grid items-start gap-5 p-4 sm:grid-cols-[224px_1fr] sm:p-5">
                            {/* Uncapped on a phone, fixed-width beside the details from sm up. The
                                tilt is driven by pointer and touch events over the card itself, so
                                on a touch screen the card is the input surface and a thumbnail
                                would leave a thumb nothing to work with. */}
                            <button
                                type="button"
                                onClick={() => setZoomed(true)}
                                aria-label="View card full size"
                                className="animate-pop focus-visible:ring-ring mx-auto w-full cursor-zoom-in rounded-xl transition-transform duration-300 hover:-translate-y-2 focus-visible:ring-1 focus-visible:outline-none sm:max-w-[224px]"
                            >
                                <div className={`relative ${justLanded ? 'pokehub-gotcha' : ''}`}>
                                    <PokeCard profile={profile} rarity={rarity} {...overrides} />
                                    {pending && (
                                        // Over the text half of the face, where the AI's words will go.
                                        <span
                                            aria-hidden="true"
                                            className="pointer-events-none absolute inset-x-[6%] top-[55%] bottom-[8%] overflow-hidden rounded-md"
                                        >
                                            <span className="pokehub-scan absolute inset-x-0 h-1/3 bg-gradient-to-b from-transparent via-white/45 to-transparent" />
                                        </span>
                                    )}
                                </div>
                            </button>

                            {/* The rarity is not repeated here: the card prints its own symbol and
                                wears its own foil. */}
                            <div className="min-w-0 space-y-3 text-center sm:text-left">
                                <div>
                                    <div className="flex items-center justify-center gap-2 sm:justify-start">
                                        <h1 className="truncate text-2xl font-bold tracking-tight">{owner.name}</h1>
                                        {/* Both types on a dual card, in the order the face stacks
                                            them: primary first. */}
                                        <span className="flex shrink-0 items-center gap-1">
                                            {elements.map((e) => (
                                                <img key={e} src={`/img/types/${e}.png`} alt={e} title={e} className="h-6 w-6" />
                                            ))}
                                        </span>
                                    </div>
                                    <span className="text-muted-foreground mt-0.5 block text-sm">@{profile.login}</span>
                                </div>

                                {pending && <Writing login={profile.login} rarity={rarity.label} accent={accent} />}
                                {profile.ai?.species && (
                                    <p className="text-base font-semibold" style={{ color: accent }}>
                                        {profile.ai.species}
                                    </p>
                                )}
                                {profile.bio && <p className="text-muted-foreground text-sm text-pretty">{profile.bio}</p>}

                                {/* Always one row. The counts fit any share of it, but a language
                                    name does not, so Type is dropped on a phone: the card's own dex
                                    line prints it, and its energy symbol sits beside the name. */}
                                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 sm:gap-2">
                                    <Stat label="Followers" value={compact(profile.followers)} accent={accent} />
                                    <Stat label="Repos" value={compact(profile.repos)} accent={accent} />
                                    <Stat label="Stars" value={compact(profile.stars)} accent={accent} />
                                    <Stat label="Type" value={profile.top_lang || '—'} accent={accent} className="hidden sm:block" />
                                </div>

                                {profile.location && (
                                    <p className="text-muted-foreground flex items-center justify-center gap-1.5 text-xs sm:justify-start">
                                        <MapPin className="h-3.5 w-3.5" />
                                        {profile.location}
                                    </p>
                                )}

                                {/* Equal thirds on a phone, where a flex row wraps 2 + 1 and leaves
                                    a stray button on its own line. A natural row from sm up. */}
                                <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:justify-start">
                                    {profile.html_url && (
                                        <Button asChild variant="outline" size="sm">
                                            <a href={profile.html_url} target="_blank" rel="noreferrer">
                                                <GithubMark />
                                                GitHub
                                            </a>
                                        </Button>
                                    )}
                                    <Button variant="outline" size="sm" onClick={copyLink}>
                                        {copied ? <Check className="mr-1.5 h-4 w-4" /> : <Link2 className="mr-1.5 h-4 w-4" />}
                                        {copied ? 'Copied' : 'Copy link'}
                                    </Button>
                                    <Button variant="outline" size="sm" onClick={savePng} disabled={saving}>
                                        {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
                                        {saving ? 'Rendering' : 'Download'}
                                    </Button>
                                </div>

                                {/* Its own line rather than five more chips in the row above: those
                                    are three separate actions, these are one action five ways. */}
                                <div className="flex flex-wrap items-center justify-center gap-1.5 sm:justify-start">
                                    <span className="text-muted-foreground mr-0.5 text-xs">Share</span>
                                    <ShareLinks url={shareUrl} text={shareText} />
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* The card's year, playing beside its numbers: the same panel, grid and stat
                        plates as the card above, so the page reads as one set. */}
                    <Deferred data="wrapped" fallback={<div className="bg-card h-56 animate-pulse rounded-2xl border" />}>
                        {wrapped ? (
                            <section
                                className="bg-card rounded-2xl border shadow-sm"
                                style={{ borderColor: `color-mix(in oklab, ${edge} 45%, transparent)` }}
                            >
                                <div className="grid items-center gap-5 p-4 sm:grid-cols-[224px_1fr] sm:p-5">
                                    <div className="mx-auto w-full max-w-[220px] sm:max-w-[224px]">
                                        <StoryPhone card={card} stats={wrapped.stats} year={wrapped.year} slug={owner.slug} />
                                    </div>
                                    <div className="min-w-0 space-y-3 text-center sm:text-left">
                                        <div>
                                            <p
                                                className="flex items-center justify-center gap-1.5 text-xs font-semibold tracking-wide uppercase sm:justify-start"
                                                style={{ color: accent }}
                                            >
                                                <CalendarDays className="h-3.5 w-3.5" />
                                                PokeHub Wrapped
                                            </p>
                                            <h2 className="mt-1 text-2xl font-bold tracking-tight">
                                                {owner.name}'s {wrapped.year} on GitHub
                                            </h2>
                                            <p className="text-muted-foreground mt-1 text-sm">
                                                Trainer rank <span className="text-foreground font-medium">{wrapped.stats.rank}</span>
                                            </p>
                                        </div>
                                        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 sm:gap-2">
                                            <Stat label="Contributions" value={compact(wrapped.stats.total)} accent={accent} />
                                            <Stat label="Day streak" value={num(wrapped.stats.streak)} accent={accent} />
                                            <Stat label="Power level" value={`CP ${num(powerLevel(wrapped.stats))}`} accent={accent} />
                                            <Stat
                                                label="Best month"
                                                value={wrapped.stats.best_month ? month(wrapped.stats.best_month) : '—'}
                                                accent={accent}
                                            />
                                        </div>
                                        <Button asChild className="group w-full sm:w-auto">
                                            <Link href={`/${owner.slug}/${wrapped.year}`}>
                                                Open the {wrapped.year} Wrapped
                                                <ArrowRight className="ml-1.5 h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                                            </Link>
                                        </Button>
                                        <p className="text-muted-foreground text-xs">A story video with music, a story image and a README embed</p>
                                    </div>
                                </div>
                            </section>
                        ) : (
                            <div />
                        )}
                    </Deferred>

                    {/* The visitor is as likely to be this card's subject as a passer-by, so the
                        call to action answers whichever they are. See ctaFor. */}
                    <section className="bg-card rounded-2xl border p-5 text-center">
                        <h2 className="text-base font-bold tracking-tight">{cta.title}</h2>
                        <p className="text-muted-foreground mx-auto mt-1 max-w-md text-sm text-pretty">{cta.body}</p>
                        {/* `lg` rather than a bare h-10: that was the one control in the app sitting
                            between two rungs of the height scale. This is a page's call to action,
                            which is what lg is for. */}
                        <Button asChild size="lg" className="group mt-3.5 px-5">
                            <Link href={cta.href}>
                                {/* decorative={false} keeps the ball in flow and click-through, so
                                    it cannot swallow the link's own click. Heavier stroke than the
                                    large decorative ones, where a hairline reads as a smudge. */}
                                <LinePokeball decorative={false} size="size-4" strokeWidth={5} tilt="12deg" className="mr-2" />
                                {cta.label}
                                <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                            </Link>
                        </Button>
                    </section>
                </div>
            </div>

            {zoomed && (
                <CardZoom caption={owner.name} sub={`@${profile.login}`} onClose={closeZoom}>
                    <PokeCard profile={profile} rarity={rarity} {...overrides} />
                </CardZoom>
            )}
        </>
    );
}
