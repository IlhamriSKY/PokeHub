import AppLogoIcon from '@/components/app-logo-icon';
import { PokeCard, type CardOverrides } from '@/components/PokeCard';
import { langColor, langType, type Profile, type Rarity } from '@/lib/rarities';
import { memo, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';

/** GithubWrapped::summarize(), as it arrives. `best_weekday` is 0 = Sunday. */
export type WrappedStats = {
    total: number;
    commits: number;
    prs: number;
    reviews: number;
    issues: number;
    /** Issues others opened on this account's repos; the calendar only counts the ones you open. */
    issues_received?: number;
    new_repos: number;
    /** Stars on the repos created this year; GitHub no longer says when older repos were starred. */
    stars: number;
    active_days: number;
    streak: number;
    streak_from: string | null;
    streak_to: string | null;
    best_month: number | null;
    best_weekday: number | null;
    best_day: { date: string; count: number } | null;
    langs: { name: string; pct: number }[];
    top_repo: { name: string; commits: number } | null;
    rank: string;
    days: number[];
};

/** `og` is the link preview: the same year, cut down to what still reads at thumbnail size. */
export type WrappedLayout = 'story' | 'wide' | 'og';

/** Pixel size of each frame. Must match CardCapture::WRAPPED, which screenshots at exactly this. */
export const FRAME_SIZE: Record<WrappedLayout, [number, number]> = { story: [1080, 1920], wide: [1200, 630], og: [1200, 630] };

/** Must match WrappedController::THEMES. */
export const THEMES = ['holo', 'dex', 'classic'] as const;
export type WrappedTheme = (typeof THEMES)[number];
export type WrappedMode = 'dark' | 'light';
export const THEME_LABEL: Record<WrappedTheme, string> = { holo: 'Holo', dex: 'Pokédex', classic: 'Classic' };

/** Length of the story video, in seconds. capture-wrapped.mjs reads it off the page. */
export const VIDEO_SECONDS = 14;

/** The top of the power scale, as Pokemon GO's strongest Pokemon sit near 5,000 CP. */
export const MAX_CP = 5000;

/**
 * The year's power level, as a Pokemon's Combat Power: every kind of work counts, weighted by how
 * much each one takes (a review or a day on the streak outweighs a single commit), and it climbs
 * fast at first and then flattens towards MAX_CP, so a huge year is near the top without passing it.
 */
export function powerLevel(st: WrappedStats): number {
    const raw = st.commits + 4 * st.prs + 3 * st.reviews + 2 * st.issues + 3 * st.stars + 4 * st.active_days + 6 * st.streak + 5 * st.new_repos;

    return Math.round(MAX_CP * (1 - Math.exp(-raw / 4000)));
}

export const num = (n: number) => new Intl.NumberFormat('en').format(n);
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const month = (m: number) => new Date(Date.UTC(2000, m - 1, 1)).toLocaleString('en', { month: 'long', timeZone: 'UTC' });
export const shortDate = (d: string) => new Date(d + 'T00:00:00Z').toLocaleString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Sizes that differ between the two layouts; everything else is shared. */
const S = {
    story: { pad: 64, card: 460, hero: 132, plate: 56, label: 22, strip: 40, body: 26, gap: 3 },
    wide: { pad: 40, card: 290, hero: 80, plate: 32, label: 14, strip: 24, body: 15, gap: 2 },
    og: { pad: 56, card: 330, hero: 168, plate: 34, label: 18, strip: 26, body: 24, gap: 2 },
};

/**
 * Margin of the story's header and footer from the edges. They sit inside Instagram's top and
 * bottom 250 px, where the profile bar and the reply box overlay the story: both are branding
 * that stays readable around those bars. Everything that carries the year sits between them.
 */
const STORY_EDGE = 110;

/**
 * Shrinks its column to fit the height it is given, so every theme and every amount of stats
 * stays inside the safe zone. The column is laid out wider by the same factor, so after scaling it
 * still spans the frame's width. Layout never depends on `t` (the animation only transforms), so
 * the fit is the same on every video frame.
 */
function FitColumn({ children }: { children: ReactNode }) {
    const outer = useRef<HTMLDivElement>(null);
    const inner = useRef<HTMLDivElement>(null);
    const [scale, setScale] = useState(1);

    useLayoutEffect(() => {
        const o = outer.current;
        const i = inner.current;
        if (!o || !i) return;
        const fit = () => setScale(Math.min(1, o.clientHeight / i.offsetHeight));
        const ro = new ResizeObserver(fit);
        ro.observe(i);
        fit();

        return () => ro.disconnect();
    }, []);

    return (
        <div ref={outer} className="relative h-full">
            <div
                ref={inner}
                className="absolute top-0 left-1/2 flex flex-col justify-center"
                // Full height only while it fits, so the footer sits on the safe zone's floor; a
                // column taller than that is measured at its natural height.
                style={{
                    width: `${100 / scale}%`,
                    minHeight: scale === 1 ? '100%' : undefined,
                    transform: `translateX(-50%) scale(${scale})`,
                    transformOrigin: 'top center',
                }}
            >
                {children}
            </div>
        </div>
    );
}

/** The colours one region of a frame is printed in. */
type Ink = { fg: string; muted: string; surface: string; line: string; cell: string; ink: string; heat: string; edge: string };

type Look = {
    bg: string;
    /** Header, card and name. */
    top: Ink;
    /** The stats. Differs from `top` only where the theme puts them on a panel. */
    body: Ink;
    /** The Pokedex screen the stats sit on. */
    panel?: CSSProperties;
    /** Card-edge border round the whole frame. */
    border?: string;
    watermark: string;
};

const darkInk = (accent: string): Ink => ({
    fg: '#ffffff',
    muted: 'rgb(255 255 255 / 0.62)',
    surface: 'rgb(255 255 255 / 0.06)',
    line: 'rgb(255 255 255 / 0.15)',
    cell: 'rgb(255 255 255 / 0.08)',
    ink: accent,
    heat: accent,
    edge: `color-mix(in oklab, ${accent} 45%, transparent)`,
});

const lightInk = (accent: string, fg = '#16181d'): Ink => ({
    fg,
    muted: `color-mix(in oklab, ${fg} 62%, transparent)`,
    surface: 'rgb(255 255 255 / 0.55)',
    line: `color-mix(in oklab, ${fg} 15%, transparent)`,
    cell: `color-mix(in oklab, ${fg} 8%, transparent)`,
    // Element colours are tuned for dark: lightning yellow on cream would vanish.
    ink: `color-mix(in oklab, ${accent} 72%, black)`,
    heat: `color-mix(in oklab, ${accent} 80%, black)`,
    edge: `color-mix(in oklab, ${accent} 55%, transparent)`,
});

/**
 * Three looks, each in dark and light. Holo wears the card's own element colours; Pokedex is the
 * red device with the stats on its screen; Classic is the card back - navy and gold.
 */
function lookFor(theme: WrappedTheme, mode: WrappedMode, accent: string, accent2: string): Look {
    const dark = mode === 'dark';

    if (theme === 'dex') {
        const top = { ...darkInk('#ffffff'), ink: '#ffffff', edge: 'rgb(255 255 255 / 0.45)' };
        const screen = dark ? '#0f1519' : '#dbe7c9';
        const body = dark ? darkInk(accent) : { ...lightInk('#2f5a22', '#1c2a16'), heat: '#2f5a22' };

        return {
            bg: dark ? 'linear-gradient(165deg, #b3102a, #7a0a1c 55%, #4a0612)' : 'linear-gradient(165deg, #ef3b4d, #d01f35 55%, #a5162a)',
            top,
            body,
            panel: {
                background: screen,
                border: `${dark ? 6 : 5}px solid ${dark ? '#3a0710' : '#8e1022'}`,
                borderRadius: 28,
                boxShadow: 'inset 0 0 0 2px rgb(0 0 0 / 0.15), 0 10px 30px rgb(0 0 0 / 0.25)',
            },
            watermark: 'rgb(255 255 255 / 0.07)',
        };
    }

    if (theme === 'classic') {
        const ink = dark
            ? { ...darkInk('#f6c945'), edge: 'rgb(246 201 69 / 0.5)' }
            : { ...lightInk('#1f4fc0', '#13245a'), ink: '#1f4fc0', heat: '#1f4fc0' };

        return {
            bg: dark
                ? 'radial-gradient(90% 60% at 50% 30%, #2d5bc9, #0f2560 62%, #081640)'
                : 'radial-gradient(90% 60% at 50% 30%, #fffbe8, #fbefc0 62%, #f3dd8a)',
            top: ink,
            body: ink,
            border: dark ? '#f2c230' : '#e2b21c',
            watermark: dark ? 'rgb(255 255 255 / 0.06)' : 'rgb(19 36 90 / 0.06)',
        };
    }

    return {
        bg: dark
            ? `radial-gradient(60% 45% at 50% 18%, color-mix(in oklab, ${accent} 38%, transparent), transparent), radial-gradient(70% 45% at 50% 100%, color-mix(in oklab, ${accent2} 28%, transparent), transparent), #0b0d12`
            : `radial-gradient(60% 45% at 50% 18%, color-mix(in oklab, ${accent} 30%, transparent), transparent), radial-gradient(70% 45% at 50% 100%, color-mix(in oklab, ${accent2} 24%, transparent), transparent), #f6f4ef`,
        top: dark ? darkInk(accent) : lightInk(accent),
        body: dark ? darkInk(accent) : lightInk(accent),
        watermark: dark ? 'rgb(255 255 255 / 0.04)' : 'rgb(0 0 0 / 0.04)',
    };
}

/*
 * Animation. Everything moving is a pure function of `t` (seconds), so the video renderer can
 * step it frame by frame and get the same picture every time. `t` undefined is the finished
 * frame, which is what the stills and the resting preview show.
 */
const ease = (x: number) => 1 - Math.pow(1 - x, 3);
const at = (t: number | undefined, start: number, dur = 0.6) => (t === undefined ? 1 : ease(Math.min(1, Math.max(0, (t - start) / dur))));
const rise = (p: number, d = 36): CSSProperties => ({ opacity: p, transform: p < 1 ? `translateY(${(1 - p) * d}px)` : undefined });

/** The same maths usePointerTilt applies to a pointer at (px, py), in percent of the card. */
function tiltVars(px: number, py: number): Record<string, string> {
    const dx = px - 50;
    const dy = py - 50;

    return {
        '--pointer-x': `${px}%`,
        '--pointer-y': `${py}%`,
        '--background-x': `${37 + (26 * px) / 100}%`,
        '--background-y': `${33 + (34 * py) / 100}%`,
        '--rotate-x': `${-dx / 3.5}deg`,
        '--rotate-y': `${dy / 3.5}deg`,
        '--pointer-from-center': String(Math.min(1, Math.sqrt(dx * dx + dy * dy) / 50)),
        '--pointer-from-top': String(py / 100),
        '--pointer-from-left': String(px / 100),
        '--card-opacity': '1',
    };
}

/**
 * The card, tilted by `t`: a slow, uneven sway like a card turned in a hand, which drags the foil
 * and glare across the face. Sets the CSS variables the hover tilt sets, straight on the element.
 */
function TiltedCard({ t, children }: { t?: number; children: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        const card = ref.current?.querySelector<HTMLElement>('.card');
        if (!card) return;
        const vars = Object.keys(tiltVars(50, 50));
        if (t === undefined) {
            card.classList.remove('interacting');
            vars.forEach((k) => card.style.removeProperty(k));

            return;
        }
        // A gentle sway while the stats come in, then - once they are all up - two slow laps round
        // the edge, so the card leans to every side and the foil catches the light from each in
        // turn. It settles flat for the last moment, so the video ends on a still card.
        const sway = at(t, 0.5, 1.4);
        const orbit = at(t, 4.6, 1.2);
        const settle = 1 - at(t, VIDEO_SECONDS - 1, 0.9);
        const lap = (2 * Math.PI * Math.max(0, t - 4.6)) / 4.4;
        const px = 50 + settle * ((1 - orbit) * 30 * sway * Math.sin((2 * Math.PI * t) / 4.2) + orbit * 40 * Math.sin(lap));
        const py = 50 + settle * ((1 - orbit) * 20 * sway * Math.sin((2 * Math.PI * t) / 3.1 + 0.8) - orbit * 36 * Math.cos(lap));
        card.classList.add('interacting');
        for (const [name, v] of Object.entries(tiltVars(px, py))) card.style.setProperty(name, v);
    }, [t]);

    const p = at(t, 0.15, 1.1);

    return (
        <div
            ref={ref}
            style={
                p < 1
                    ? {
                          opacity: Math.min(1, p * 2),
                          transform: `perspective(1800px) translateY(${(1 - p) * 120}px) rotateY(${(1 - p) * -75}deg) scale(${0.85 + 0.15 * p})`,
                      }
                    : undefined
            }
        >
            {children}
        </div>
    );
}

/**
 * The contribution calendar: one column per week, Sunday on top, like GitHub's own. `reveal`
 * (0-1) stamps it in as a diagonal wave from the top-left corner to the bottom-right: each cell
 * drops from oversized onto the page, like a rubber stamp.
 *
 * Square-root scaling rather than linear, so one huge day does not leave the rest of the year in
 * the faintest shade.
 */
/** How many diagonals one cell's stamp overlaps with the next ones. */
const POP = 5;

// Memoised: 365 cells re-rendered on every animation frame was most of the preview's cost on a phone.
const Heatmap = memo(function Heatmap({ days, year, gap, ink, reveal }: { days: number[]; year: number; gap: number; ink: Ink; reveal: number }) {
    const max = Math.max(1, ...days);
    const lead = new Date(Date.UTC(year, 0, 1)).getUTCDay();
    const shade = [0, 35, 55, 78, 100];
    const lastDiagonal = Math.floor((lead + days.length - 1) / 7) + 6;

    return (
        <div
            className="grid grid-flow-col"
            style={{
                gridTemplateRows: 'repeat(7, auto)',
                // Stretched to the full width, so the year ends flush with everything above it.
                gridTemplateColumns: `repeat(${Math.ceil((lead + days.length) / 7)}, minmax(0, 1fr))`,
                gap,
            }}
        >
            {Array.from({ length: lead }, (_, i) => (
                <span key={`lead-${i}`} />
            ))}
            {days.map((n, i) => {
                const level = n === 0 ? 0 : Math.min(4, Math.ceil(4 * Math.sqrt(n / max)));
                // Diagonal = week column + weekday row; the last one is the bottom-right corner.
                const d = Math.floor((i + lead) / 7) + ((i + lead) % 7);
                const p = reveal >= 1 ? 1 : Math.min(1, Math.max(0, (reveal * (lastDiagonal + POP) - d) / POP));

                return (
                    <span
                        key={i}
                        className="aspect-square rounded-[2px]"
                        style={{
                            background: level === 0 ? ink.cell : `color-mix(in oklab, ${ink.heat} ${shade[level]}%, transparent)`,
                            opacity: p < 1 ? p : undefined,
                            transform: p < 1 ? `scale(${2.2 - 1.2 * p})` : undefined,
                        }}
                    />
                );
            })}
        </div>
    );
});

/**
 * The shareable year: the real card, holo and all, with the year printed underneath like the
 * bottom half of a TCG card - stat plates, then a weakness/resistance/retreat strip.
 *
 * Drawn at its true pixel size. The page scales it down for the preview, and the screenshotter
 * (scripts/capture-wrapped.mjs) shoots it 1:1, so the download is exactly what the preview shows.
 * Colours come from the theme, never from the site's own light/dark setting.
 */
export function WrappedFrame({
    layout,
    theme = 'holo',
    mode = 'dark',
    t,
    year,
    stats,
    profile,
    rarity,
    overrides,
    accent,
    accent2,
    elements,
    url,
}: {
    layout: WrappedLayout;
    theme?: WrappedTheme;
    mode?: WrappedMode;
    /** Seconds into the animation; omit for the finished frame. */
    t?: number;
    year: number;
    stats: WrappedStats;
    profile: Profile;
    rarity: Rarity;
    overrides: CardOverrides;
    accent: string;
    accent2: string | null;
    elements: string[];
    /** Printed in the footer, without the scheme. */
    url: string;
}) {
    const s = S[layout];
    const [w, h] = FRAME_SIZE[layout];
    const wide = layout !== 'story';
    // Both memoised so the card and the heatmap can skip the frames where nothing of theirs moves.
    const look = useMemo(() => lookFor(theme, mode, accent, accent2 ?? accent), [theme, mode, accent, accent2]);
    const cardFace = useMemo(() => <PokeCard profile={profile} rarity={rarity} {...overrides} />, [profile, rarity, overrides]);
    const { top, body } = look;
    const count = (n: number, start: number) => num(Math.round(n * at(t, start, 1.3)));
    const label = (c: string, size = s.label): CSSProperties => ({ color: c, fontSize: size });

    const cp = powerLevel(stats);
    const plates: [string, number][] = [
        ['Commits', stats.commits],
        ['Pull requests', stats.prs],
        ['Reviews', stats.reviews],
        // Whichever side of issues this person's year was actually about, labelled as such.
        (stats.issues_received ?? 0) > stats.issues ? ['Issues received', stats.issues_received ?? 0] : ['Issues opened', stats.issues],
    ];

    const strip = [
        [
            'Longest streak',
            `${num(stats.streak)} ${stats.streak === 1 ? 'day' : 'days'}`,
            stats.streak_from && stats.streak_to ? `${shortDate(stats.streak_from)} – ${shortDate(stats.streak_to)}` : '',
        ],
        ['Best month', stats.best_month ? month(stats.best_month) : '—', ''],
        [
            'Best day',
            stats.best_weekday !== null ? WEEKDAYS[stats.best_weekday] : '—',
            stats.best_day ? `${shortDate(stats.best_day.date)} · ${num(stats.best_day.count)} contributions` : '',
        ],
    ] as const;

    // Every badge on the frame is this one chip, so the rank and the Wrapped year always match.
    const chip = (children: ReactNode, size = s.label * 1.1) => (
        <span
            className="inline-flex shrink-0 items-center gap-[0.4em] rounded-full border font-['PCG_Cond'] leading-none tracking-wide whitespace-nowrap uppercase"
            style={{ borderColor: top.edge, background: top.surface, color: top.fg, fontSize: size, padding: '0.45em 0.75em' }}
        >
            {children}
        </span>
    );
    const rankChip = chip(
        <>
            <AppLogoIcon style={{ width: '1em', height: '1em', color: top.ink }} strokeWidth={6} />
            {stats.rank}
        </>,
    );
    const wrappedChip = (size?: number) =>
        chip(
            <>
                <span style={{ color: top.muted }}>Wrapped</span>
                <span className="font-bold tabular-nums" style={{ color: top.ink }}>
                    {year}
                </span>
            </>,
            size,
        );

    const identity = (
        <div className={wide ? 'mt-4' : 'mt-5 text-center'} style={rise(at(t, 1.0))}>
            <p className="truncate font-['PCG'] leading-tight font-bold" style={{ fontSize: wide ? 28 : 58, color: top.fg }}>
                {profile.name}
            </p>
            <p className={`mt-1 flex items-center gap-2 ${wide ? '' : 'justify-center'}`} style={{ fontSize: s.body, color: top.muted }}>
                {elements.map((e) => (
                    <img key={e} src={`/img/types/${e}.png`} alt="" style={{ width: s.body * 1.1, height: s.body * 1.1 }} />
                ))}
                <span>@{profile.login}</span>
                {!wide && <span className="ml-2">{rankChip}</span>}
            </p>
        </div>
    );

    // A big number with its caption beside it.
    const headline = (value: ReactNode, caption: ReactNode, size: number) => (
        <span className="flex items-end gap-3">
            <span className="font-['Cabin'] leading-[0.82] font-bold tracking-[-0.03em] tabular-nums" style={{ fontSize: size, color: body.ink }}>
                {value}
            </span>
            <span className="pb-[0.1em] font-['PCG_Cond'] leading-tight uppercase" style={label(body.muted, s.label * 1.2)}>
                {caption}
            </span>
        </span>
    );

    const statsBlock = (
        <>
            <div className={`flex items-end gap-x-10 gap-y-3 ${wide ? '' : 'justify-center'}`} style={rise(at(t, 1.4))}>
                {headline(
                    count(stats.total, 1.4),
                    <>
                        contributions
                        <br />
                        in {year}
                    </>,
                    s.hero,
                )}
                {headline(
                    <>
                        <span style={{ fontSize: '0.6em' }}>★</span>
                        {count(stats.stars, 1.7)}
                    </>,
                    <>
                        stars on
                        <br />
                        new repos
                    </>,
                    s.hero * 0.55,
                )}
            </div>

            <div className="grid grid-cols-4" style={{ gap: s.pad / 4.5, marginTop: s.pad / 2.6 }}>
                {plates.map(([name, n], i) => (
                    <div
                        key={name}
                        className="rounded-[0.6em] border text-center"
                        style={{
                            borderColor: body.edge,
                            background: body.surface,
                            padding: `${s.plate * 0.3}px 4px`,
                            fontSize: s.plate,
                            ...rise(at(t, 1.9 + i * 0.12)),
                        }}
                    >
                        <p className="font-['Cabin'] leading-none font-bold tracking-[-0.03em] tabular-nums" style={{ color: body.fg }}>
                            {count(n, 1.9 + i * 0.12)}
                        </p>
                        <p className="mt-[0.4em] font-['PCG_Cond'] tracking-wide uppercase" style={label(body.muted)}>
                            {name}
                        </p>
                    </div>
                ))}
            </div>

            {/* The power level, as a Pokemon's CP: the gauge fills while the number counts up. Story
                only; the wide frames carry it as a chip. */}
            {!wide && (
                <div
                    className="flex items-center gap-4 rounded-full border"
                    style={{
                        borderColor: body.edge,
                        background: body.surface,
                        marginTop: s.pad / 2.8,
                        padding: `${s.label * 0.6}px ${s.label * 1.1}px`,
                        ...rise(at(t, 2.3)),
                    }}
                >
                    <span className="shrink-0 font-['PCG_Cond'] tracking-wide uppercase" style={label(body.muted)}>
                        Power level
                    </span>
                    <span className="relative min-w-0 flex-1 rounded-full" style={{ height: s.label * 0.55, background: body.cell }}>
                        <span
                            className="absolute inset-y-0 left-0 rounded-full"
                            style={{ width: `${(100 * cp * at(t, 2.4, 1.6)) / MAX_CP}%`, background: body.ink }}
                        >
                            <span
                                className="absolute top-1/2 right-0 translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-white"
                                style={{ width: s.label * 0.95, height: s.label * 0.95, borderColor: body.ink }}
                            />
                        </span>
                    </span>
                    <span className="shrink-0 font-['Cabin'] leading-none font-bold tabular-nums" style={{ fontSize: s.strip, color: body.fg }}>
                        <span className="font-['PCG_Cond'] font-normal" style={{ fontSize: '0.6em', color: body.muted }}>
                            CP{' '}
                        </span>
                        {count(cp, 2.4)}
                    </span>
                </div>
            )}

            {/* The year's most-committed repo, printed like an attack: energy, name, damage. Story only,
                the wide frame has no row to spare. */}
            {!wide && stats.top_repo && (
                <div className="flex items-center gap-4" style={{ marginTop: s.pad / 2.8, fontSize: s.strip, ...rise(at(t, 2.6)) }}>
                    <span className="flex shrink-0 gap-1">
                        {elements.map((e) => (
                            <img key={e} src={`/img/types/${e}.png`} alt="" style={{ width: s.strip, height: s.strip }} />
                        ))}
                    </span>
                    <span className="min-w-0 flex-1">
                        <span className="block font-['PCG_Cond'] tracking-wide uppercase" style={label(body.muted)}>
                            Signature move
                        </span>
                        <span className="block truncate font-['PCG'] leading-tight font-bold" style={{ color: body.fg }}>
                            {stats.top_repo.name}
                        </span>
                    </span>
                    <span className="shrink-0 text-right">
                        <span className="font-['Cabin'] font-bold tabular-nums" style={{ fontSize: s.plate, color: body.fg }}>
                            {count(stats.top_repo.commits, 2.6)}
                        </span>
                        <span className="block font-['PCG_Cond'] tracking-wide uppercase" style={label(body.muted)}>
                            commits
                        </span>
                    </span>
                </div>
            )}

            {/* The card's own bottom strip - weakness / resistance / retreat - holding the year's peaks. */}
            <div
                className="grid grid-cols-3 border-y"
                style={{ borderColor: body.line, marginTop: s.pad / 2.8, padding: `${s.pad / 4}px 0`, opacity: at(t, 2.9, 0.4) }}
            >
                {strip.map(([name, value, sub], i) => (
                    <div
                        key={name}
                        className={i ? 'border-l pl-[0.6em]' : ''}
                        style={{ borderColor: body.line, fontSize: s.strip, ...rise(at(t, 3.0 + i * 0.12), 20) }}
                    >
                        <p className="font-['PCG_Cond'] tracking-wide uppercase" style={label(body.muted)}>
                            {name}
                        </p>
                        <p className="truncate font-['PCG'] leading-tight font-bold" style={{ color: body.fg }}>
                            {value}
                        </p>
                        {sub && (
                            <p className="truncate" style={label(body.muted)}>
                                {sub}
                            </p>
                        )}
                    </div>
                ))}
            </div>

            {stats.langs.length > 0 && (
                <div style={{ marginTop: s.pad / 2.8, ...rise(at(t, 3.5), 16) }}>
                    <div
                        className="flex overflow-hidden rounded-full"
                        style={{ height: s.label * 0.8, transform: `scaleX(${at(t, 3.6, 0.9)})`, transformOrigin: 'left' }}
                    >
                        {stats.langs.map((l) => (
                            <span key={l.name} style={{ flexGrow: Math.max(1, l.pct), background: langColor(l.name) }} />
                        ))}
                    </div>
                    <div className="mt-[0.5em] flex flex-wrap gap-x-[1em] gap-y-1" style={{ fontSize: s.body, color: body.fg }}>
                        {stats.langs.map((l) => (
                            <span key={l.name} className="flex items-center gap-[0.3em]">
                                <img src={`/img/types/${langType(l.name)}.png`} alt="" style={{ width: s.body, height: s.body }} />
                                {l.name} <span style={{ color: body.muted }}>{l.pct}%</span>
                            </span>
                        ))}
                    </div>
                </div>
            )}

            <div style={{ marginTop: s.pad / 2.8 }}>
                <Heatmap
                    days={stats.days}
                    year={year}
                    gap={s.gap}
                    ink={body}
                    reveal={t === undefined ? 1 : Math.min(1, Math.max(0, (t - 3.9) / 1.1))}
                />
            </div>
        </>
    );

    const stats_ = look.panel ? (
        <div style={{ ...look.panel, padding: wide ? 22 : 28, marginTop: wide ? 0 : 20 }}>{statsBlock}</div>
    ) : (
        <div style={{ marginTop: wide ? 0 : 26 }}>{statsBlock}</div>
    );

    const brand = (
        <span>
            <span style={{ color: theme === 'holo' ? 'hsl(187 82% 52%)' : top.fg }}>Poke</span>
            <span style={{ color: theme === 'holo' ? '#fbbf24' : top.ink }}>Hub</span>
        </span>
    );

    return (
        <div className="wrapped-frame relative overflow-hidden" style={{ width: w, height: h, background: look.bg, color: top.fg }}>
            {/* The card's own transitions would smear a stepped animation; the video sets every frame. */}
            {t !== undefined && <style>{'.wrapped-frame .card, .wrapped-frame .card * { transition: none !important; }'}</style>}
            {look.border && (
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute"
                    style={{ inset: wide ? 10 : 18, border: `${wide ? 8 : 14}px solid ${look.border}`, borderRadius: wide ? 22 : 40 }}
                />
            )}
            <AppLogoIcon
                aria-hidden="true"
                className="absolute"
                style={{ width: h * 0.9, height: h * 0.9, right: -h * 0.3, top: -h * 0.2, color: look.watermark }}
                strokeWidth={1}
            />

            {layout === 'og' ? (
                <div className="relative grid h-full grid-cols-[auto_1fr] items-center" style={{ padding: s.pad, gap: s.pad }}>
                    <div style={{ width: s.card }}>
                        <TiltedCard t={t}>{cardFace}</TiltedCard>
                    </div>
                    <div className="flex h-full min-w-0 flex-col justify-center">
                        <span className="flex items-center gap-3 font-['PCG_Cond'] tracking-wide uppercase" style={{ fontSize: s.label * 1.3 }}>
                            {brand}
                            {wrappedChip()}
                        </span>
                        <p className="mt-3 truncate font-['PCG'] leading-tight font-bold" style={{ fontSize: 54, color: top.fg }}>
                            {profile.name}
                        </p>
                        <p className="mt-2 flex items-center gap-3" style={{ fontSize: s.body, color: top.muted }}>
                            @{profile.login}
                            {rankChip}
                        </p>
                        <p className="mt-6 flex items-end gap-4">
                            <span
                                className="font-['Cabin'] leading-[0.8] font-bold tracking-[-0.03em] tabular-nums"
                                style={{ fontSize: s.hero, color: top.ink }}
                            >
                                {num(stats.total)}
                            </span>
                            <span className="pb-2 font-['PCG_Cond'] leading-tight uppercase" style={label(top.muted, s.label * 1.5)}>
                                contributions
                                <br />
                                in {year}
                            </span>
                        </p>
                        <div className="mt-7 flex flex-wrap gap-3">
                            {(
                                [
                                    [`CP ${num(cp)}`, 'power level'],
                                    [`${num(stats.streak)}-day`, 'streak'],
                                    [`★ ${num(stats.stars)}`, 'new-repo stars'],
                                ] as const
                            ).map(([value, name]) => (
                                <span key={name} className="rounded-2xl border px-4 py-2" style={{ borderColor: top.edge, background: top.surface }}>
                                    <span className="font-['PCG'] font-bold" style={{ fontSize: s.strip, color: top.fg }}>
                                        {value}
                                    </span>{' '}
                                    <span className="font-['PCG_Cond'] uppercase" style={label(top.muted)}>
                                        {name}
                                    </span>
                                </span>
                            ))}
                        </div>
                        <p className="mt-auto" style={label(top.muted)}>
                            {url}
                        </p>
                    </div>
                </div>
            ) : wide ? (
                <div className="relative grid h-full grid-cols-[auto_1fr]" style={{ padding: s.pad, gap: s.pad }}>
                    <div className="flex flex-col" style={{ width: s.card }}>
                        <TiltedCard t={t}>{cardFace}</TiltedCard>
                        {identity}
                        <p className="mt-auto" style={label(top.muted)}>
                            {url}
                        </p>
                    </div>
                    <div className="flex min-w-0 flex-col">
                        <div className="mb-3 flex items-center justify-between" style={rise(at(t, 0))}>
                            <span className="flex items-center gap-3 font-['PCG_Cond'] tracking-wide uppercase" style={{ fontSize: s.label * 1.3 }}>
                                {brand}
                                {wrappedChip()}
                            </span>
                            <span className="flex items-center gap-2">
                                {chip(<>CP {num(cp)}</>)}
                                {rankChip}
                            </span>
                        </div>
                        {stats_}
                    </div>
                </div>
            ) : (
                <div className="relative flex h-full flex-col" style={{ padding: `${STORY_EDGE}px ${s.pad}px` }}>
                    <div className="flex items-center justify-between" style={rise(at(t, 0))}>
                        <span className="flex items-center gap-3 font-black tracking-tight" style={{ fontSize: 44 }}>
                            <AppLogoIcon style={{ width: 44, height: 44 }} strokeWidth={5} />
                            {brand}
                        </span>
                        {wrappedChip(30)}
                    </div>

                    <div className="min-h-0 flex-1 py-8">
                        <FitColumn>
                            {/* Smaller on the Pokedex: its screen panel costs the stats the height the card gives up. */}
                            <div className="mx-auto" style={{ width: look.panel ? 400 : s.card }}>
                                <TiltedCard t={t}>{cardFace}</TiltedCard>
                            </div>
                            {identity}
                            {stats_}
                        </FitColumn>
                    </div>

                    <p className="text-center" style={{ fontSize: s.body, color: top.muted, ...rise(at(t, 4.6), 12) }}>
                        {url}
                    </p>
                </div>
            )}
        </div>
    );
}
