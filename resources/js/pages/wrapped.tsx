import AppLogoIcon from '@/components/app-logo-icon';
import { ShareLinks } from '@/components/share-links';
import { Button } from '@/components/ui/button';
import {
    MAX_CP,
    month,
    num,
    powerLevel,
    shortDate,
    THEME_LABEL,
    THEMES,
    VIDEO_SECONDS,
    WEEKDAYS,
    WrappedFrame,
    type WrappedLayout,
    type WrappedMode,
    type WrappedStats,
    type WrappedTheme,
} from '@/components/wrapped-frame';
import { Scaled, usePlayback, useWrappedLook, type WrappedCard } from '@/components/wrapped-preview';
import { langColor, langType } from '@/lib/rarities';
import { Head, Link } from '@inertiajs/react';
import { ArrowLeft, Check, Copy, Download, Film, Loader2, Moon, Play, Sun, Volume2 } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';

type Props = {
    owner: { name: string; slug: string; avatar: string | null };
    card: WrappedCard;
    year: number;
    years: number[];
    stats: WrappedStats | null;
    frame: WrappedLayout | null;
    theme: WrappedTheme;
    mode: WrappedMode;
    /** The video renderer's view: the frame waits at t=0 for `__wrappedSeek`. */
    video: boolean;
};

declare global {
    interface Window {
        __wrappedSeek?: (t: number) => void;
        __wrappedSeconds?: number;
    }
}

/** Save a URL as a file. The first request renders in Chromium, so it is fetched, not linked. */
async function save(url: string, name: string) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(String(res.status));
    const href = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = href;
    a.download = name;
    a.click();
    URL.revokeObjectURL(href);
}

/** Two colours that say what each theme looks like, for its picker. */
const SWATCH: Record<WrappedTheme, [string, string]> = {
    holo: ['#0b0d12', '#a862b0'],
    dex: ['#b3102a', '#0f1519'],
    classic: ['#0f2560', '#f2c230'],
};

const EMBED = ['Markdown', 'HTML', 'Image URL'] as const;

/** One group of the controls panel; the panel draws the lines between them. */
function Group({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="space-y-3 py-5 first:pt-0 last:pb-0">
            <h2 className="text-muted-foreground text-xs font-medium">{title}</h2>
            {children}
        </section>
    );
}

const fmt = (n: number) => new Intl.NumberFormat('en').format(n);

/** What the wait shows besides the number: the year's own facts, told one at a time. */
function waitLines(stats: WrappedStats, year: number): string[] {
    const lines = [
        'Shuffling your deck…',
        `Counting ${fmt(stats.total)} contributions, one by one…`,
        `Catching all ${fmt(stats.commits)} commits…`,
        'Polishing the holo foil…',
        `Stamping ${fmt(stats.active_days)} active days onto the heatmap…`,
    ];
    if (stats.streak > 1) lines.push(`Re-living that ${stats.streak}-day streak…`);
    if (stats.best_month)
        lines.push(
            `${new Date(Date.UTC(year, stats.best_month - 1, 1)).toLocaleString('en', { month: 'long', timeZone: 'UTC' })} was your month. Framing it…`,
        );
    if (stats.top_repo) lines.push(`Teaching ${stats.top_repo.name} its signature move…`);
    if (stats.langs[0]) lines.push(`Tuning the ${stats.langs[0].name} energy…`);
    if (stats.prs > 0) lines.push(`Merging ${fmt(stats.prs)} pull requests into one story…`);

    return [...lines, 'Pressing play on your year…'];
}

/** The MP4 wait: the preview replays above it, this tells the year while the bar fills. */
function RenderWait({ progress, lines }: { progress: number; lines: string[] }) {
    const [secs, setSecs] = useState(0);

    useEffect(() => {
        const id = setInterval(() => setSecs((s) => s + 1), 1000);

        return () => clearInterval(id);
    }, []);
    const i = Math.floor(secs / 3) % lines.length;

    return (
        <div className="bg-card space-y-2 rounded-xl border p-3" role="status" aria-live="polite">
            <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground flex items-center gap-1.5">
                    <AppLogoIcon className="text-primary h-4 w-4 animate-spin [animation-duration:2.4s]" strokeWidth={5} />
                    Making your video
                </span>
                <span className="text-muted-foreground tabular-nums">
                    {progress}% · {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
                </span>
            </div>
            <div className="bg-muted h-1.5 overflow-hidden rounded-full">
                <div
                    className="bg-primary h-full rounded-full transition-[width] duration-700 ease-out"
                    style={{ width: `${Math.max(3, progress)}%` }}
                />
            </div>
            <p key={i} className="animate-in fade-in slide-in-from-bottom-1 text-sm font-medium duration-500">
                {lines[i]}
            </p>
        </div>
    );
}

export default function Wrapped(props: Props) {
    const { owner, card, year, years, stats, frame, video } = props;
    // Same derivation as the card page, so the frame wears the colours the card does.
    const cardLook = useWrappedLook(card);
    const { profile } = cardLook;

    const [theme, setTheme] = useState<WrappedTheme>(props.theme);
    const [mode, setMode] = useState<WrappedMode>(props.mode);
    // Not in frame mode: the renderer drives time itself, and a still must be the finished frame.
    // Silent autoplay, except for people who asked their phone for less motion.
    const reduceMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const [t, play] = usePlayback(!frame && !!stats && !reduceMotion);
    const [seekT, setSeekT] = useState<number | undefined>(video ? 0 : undefined);

    const origin = typeof window === 'undefined' ? '' : window.location.origin;
    const look = theme === 'holo' && mode === 'dark' ? '' : `?theme=${theme}&mode=${mode}`;
    // The share link carries the look, so its preview (og.png) comes out in the theme picked here.
    const pageUrl = `${origin}/${owner.slug}/${year}${look}`;
    const fileUrl = (layout: WrappedLayout, ext: 'png' | 'mp4') => `${origin}/${owner.slug}/${year}/${layout}.${ext}?theme=${theme}&mode=${mode}`;

    const [busy, setBusy] = useState<string | null>(null);
    const [progress, setProgress] = useState<number | null>(null);
    const [tab, setTab] = useState<(typeof EMBED)[number]>('Markdown');
    // The one preview on the page: the story, or the README embed.
    const [view, setView] = useState<'story' | 'wide'>('story');
    const [copied, setCopied] = useState<string | null>(null);

    // The renderer steps the frame through time itself; see scripts/capture-wrapped.mjs.
    useEffect(() => {
        if (!video) return;
        window.__wrappedSeconds = VIDEO_SECONDS;
        window.__wrappedSeek = setSeekT;
    }, [video]);

    // Warm the link preview so the first share has a picture (see public-card.tsx). Never in frame
    // mode: that page IS the capture, and asking for its own image would wait on its own lock.
    useEffect(() => {
        if (!frame && stats) fetch(`/${owner.slug}/${year}/og.png${look}`, { method: 'HEAD' }).catch(() => {});
    }, [frame, stats, owner.slug, year, look]);

    const frameFor = (layout: WrappedLayout, time?: number) =>
        stats && (
            <WrappedFrame
                layout={layout}
                t={time}
                {...cardLook}
                {...{ theme, mode, year, stats }}
                url={`${origin.replace(/^https?:\/\//, '')}/${owner.slug}/${year}`}
            />
        );

    // While the MP4 renders, the preview keeps replaying the animation being recorded.
    useEffect(() => {
        if (busy !== 'story.mp4') return;
        play();
        const id = setInterval(play, (VIDEO_SECONDS + 1.5) * 1000);

        return () => clearInterval(id);
    }, [busy, play]);
    const lines = useMemo(() => (stats ? waitLines(stats, year) : []), [stats, year]);

    // `?frame=` is the screenshotter's view: the bare frame at its real size, nothing else.
    if (stats && frame) return frameFor(frame, seekT);

    const downloadPng = async (layout: WrappedLayout) => {
        setBusy(`${layout}.png`);
        try {
            await save(fileUrl(layout, 'png'), `${owner.slug}-${year}-${layout}-${theme}-${mode}.png`);
        } catch {
            window.open(fileUrl(layout, 'png'), '_blank', 'noopener');
        } finally {
            setBusy(null);
        }
    };

    /*
     * The video takes a couple of minutes to render, far past what a request may hold open, so
     * the server answers 202 with its progress until the file exists. Polled every few seconds.
     */
    const downloadMp4 = async () => {
        setBusy('story.mp4');
        setProgress(0);
        try {
            for (let i = 0; i < 240; i++) {
                const res = await fetch(fileUrl('story', 'mp4'));
                if (res.status === 200) {
                    const href = URL.createObjectURL(await res.blob());
                    const a = document.createElement('a');
                    a.href = href;
                    a.download = `${owner.slug}-${year}-story-${theme}-${mode}.mp4`;
                    a.click();
                    URL.revokeObjectURL(href);

                    return;
                }
                if (res.status !== 202 && res.status !== 429) throw new Error(String(res.status));
                if (res.status === 202) setProgress(((await res.json()) as { progress: number }).progress);
                await new Promise((r) => setTimeout(r, 2000));
            }
            throw new Error('timeout');
        } catch {
            alert('The video could not be rendered right now. Try again in a minute.');
        } finally {
            setBusy(null);
            setProgress(null);
        }
    };

    const alt = `@${profile.login}'s ${year} on GitHub`;
    const snippet = {
        Markdown: `[![${alt}](${fileUrl('wide', 'png')})](${pageUrl})`,
        HTML: `<a href="${pageUrl}"><img src="${fileUrl('wide', 'png')}" alt="${alt}" width="600"></a>`,
        'Image URL': fileUrl('wide', 'png'),
    }[tab];

    const copy = (key: string, text: string) => {
        navigator.clipboard.writeText(text);
        setCopied(key);
        setTimeout(() => setCopied(null), 1500);
    };

    const segment = (active: boolean) =>
        `rounded-md px-3 py-1.5 text-sm whitespace-nowrap transition-colors ${active ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`;

    const lang = stats?.langs[0]?.name;
    const highlights: [string, ReactNode, string?][] = stats
        ? [
              ['Contributions', num(stats.total), `${num(stats.active_days)} active days`],
              [
                  'Longest streak',
                  `${num(stats.streak)} ${stats.streak === 1 ? 'day' : 'days'}`,
                  stats.streak_from && stats.streak_to ? `${shortDate(stats.streak_from)} – ${shortDate(stats.streak_to)}` : undefined,
              ],
              [
                  'Best month',
                  stats.best_month ? month(stats.best_month) : '—',
                  stats.best_weekday !== null ? `Busiest on ${WEEKDAYS[stats.best_weekday]}s` : undefined,
              ],
              ['Stars on new repos', `★ ${num(stats.stars)}`, `${num(stats.new_repos)} repos created`],
              ['Commits · PRs · Reviews', `${num(stats.commits)} · ${num(stats.prs)} · ${num(stats.reviews)}`],
              ['Signature repo', stats.top_repo?.name ?? '—', stats.top_repo ? `${num(stats.top_repo.commits)} commits` : undefined],
              ['Power level', `CP ${num(powerLevel(stats))}`, `of ${num(MAX_CP)}, from every kind of work`],
              ['Trainer rank', stats.rank],
          ]
        : [];

    return (
        <>
            <Head title={`${owner.name}'s ${year} - PokeHub Wrapped`} />

            <div className="bg-background text-foreground min-h-screen">
                <div className="mx-auto flex max-w-6xl flex-col gap-10 px-4 py-6 sm:px-6 lg:py-8">
                    <header className="flex items-center justify-between gap-4">
                        <Link
                            href={`/${owner.slug}`}
                            className="text-muted-foreground hover:text-foreground flex items-center gap-2 text-sm transition-colors"
                        >
                            <ArrowLeft className="size-4" />
                            Back to card
                        </Link>
                        <Link href="/" className="flex items-center gap-2">
                            <AppLogoIcon className="size-5" strokeWidth={5} />
                            <span className="text-xl font-black tracking-tight">
                                <span className="text-primary">Poke</span>
                                <span className="text-amber-400">Hub</span>
                            </span>
                        </Link>
                    </header>

                    {!stats ? (
                        <section className="bg-card mx-auto w-full max-w-lg rounded-2xl border p-8 text-center">
                            <h1 className="text-xl font-medium">
                                {owner.name}'s {year} on GitHub
                            </h1>
                            <p className="text-muted-foreground mt-2 text-sm">
                                GitHub's numbers for {year} are not available right now. Try again in a few minutes
                            </p>
                        </section>
                    ) : (
                        <>
                            <div className="space-y-3">
                                <p className="text-muted-foreground text-sm">PokeHub Wrapped</p>
                                <h1 className="text-3xl font-medium tracking-tight text-balance sm:text-4xl">
                                    {owner.name}'s {year} on GitHub
                                </h1>
                                <p className="text-muted-foreground max-w-2xl text-base text-pretty">
                                    {num(stats.total)} contributions, a {num(stats.streak)}-day streak
                                    {lang ? `, mostly ${lang}` : ''}. Trainer rank: <span className="text-foreground font-medium">{stats.rank}</span>
                                </p>
                            </div>

                            <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
                                {/* Preview: one at a time, the story or the embed, in the look picked beside it. */}
                                <section aria-label="Preview" className="bg-card space-y-4 rounded-2xl border p-4 sm:p-5">
                                    <div className="flex items-center justify-between gap-2">
                                        <div role="tablist" aria-label="Preview" className="bg-muted inline-flex gap-1 rounded-lg p-1">
                                            {(
                                                [
                                                    ['story', 'Story'],
                                                    ['wide', 'Embed'],
                                                ] as const
                                            ).map(([v, label]) => (
                                                <button
                                                    key={v}
                                                    type="button"
                                                    role="tab"
                                                    aria-selected={view === v}
                                                    onClick={() => setView(v)}
                                                    className={segment(view === v)}
                                                >
                                                    {label}
                                                </button>
                                            ))}
                                        </div>
                                        <Button variant="ghost" size="sm" onClick={play} disabled={t !== undefined}>
                                            {t !== undefined ? <Volume2 className="size-4" /> : <Play className="size-4" />}
                                            {t !== undefined ? 'Playing' : 'Replay with sound'}
                                        </Button>
                                    </div>
                                    {view === 'story' ? (
                                        <div className="mx-auto w-full max-w-[340px] rounded-[28px] border bg-neutral-950 p-2 shadow-sm">
                                            <Scaled layout="story" className="rounded-[20px]">
                                                {frameFor('story', t)}
                                            </Scaled>
                                        </div>
                                    ) : (
                                        <Scaled layout="wide" className="rounded-lg border">
                                            {frameFor('wide', t)}
                                        </Scaled>
                                    )}
                                </section>

                                {/* Every choice and every way out, in one panel. */}
                                <aside className="bg-card divide-y rounded-2xl border p-5 lg:sticky lg:top-6">
                                    <Group title="Year">
                                        <nav aria-label="Year" className="bg-muted flex flex-wrap gap-1 rounded-lg p-1">
                                            {years.map((y) => (
                                                <Link
                                                    key={y}
                                                    href={`/${owner.slug}/${y}`}
                                                    aria-current={y === year ? 'page' : undefined}
                                                    className={`${segment(y === year)} flex-1 text-center tabular-nums`}
                                                >
                                                    {y}
                                                </Link>
                                            ))}
                                        </nav>
                                    </Group>

                                    <Group title="Look">
                                        <div className="grid grid-cols-3 gap-2">
                                            {THEMES.map((th) => (
                                                <button
                                                    key={th}
                                                    type="button"
                                                    aria-pressed={theme === th}
                                                    onClick={() => setTheme(th)}
                                                    className={`focus-visible:ring-ring flex flex-col items-start gap-2 rounded-lg border p-3 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none ${theme === th ? 'border-primary bg-muted' : 'hover:bg-muted/60'}`}
                                                >
                                                    <span className="flex">
                                                        {SWATCH[th].map((c) => (
                                                            <span key={c} className="-mr-1 size-4 rounded-full border" style={{ background: c }} />
                                                        ))}
                                                    </span>
                                                    {THEME_LABEL[th]}
                                                </button>
                                            ))}
                                        </div>
                                        <div className="bg-muted flex gap-1 rounded-lg p-1" role="group" aria-label="Brightness">
                                            {(['dark', 'light'] as const).map((m) => (
                                                <button
                                                    key={m}
                                                    type="button"
                                                    aria-pressed={mode === m}
                                                    onClick={() => setMode(m)}
                                                    className={`${segment(mode === m)} flex flex-1 items-center justify-center gap-2 capitalize`}
                                                >
                                                    {m === 'dark' ? <Moon className="size-4" /> : <Sun className="size-4" />}
                                                    {m}
                                                </button>
                                            ))}
                                        </div>
                                    </Group>

                                    {view === 'story' ? (
                                        <Group title="Download the story">
                                            <div className="grid grid-cols-2 gap-2">
                                                <Button onClick={downloadMp4} disabled={busy !== null}>
                                                    {busy === 'story.mp4' ? <Loader2 className="size-4 animate-spin" /> : <Film className="size-4" />}
                                                    {busy === 'story.mp4' ? `${progress ?? 0}%` : 'Video'}
                                                </Button>
                                                <Button variant="outline" onClick={() => downloadPng('story')} disabled={busy !== null}>
                                                    {busy === 'story.png' ? (
                                                        <Loader2 className="size-4 animate-spin" />
                                                    ) : (
                                                        <Download className="size-4" />
                                                    )}
                                                    Image
                                                </Button>
                                            </div>
                                            {busy === 'story.mp4' && progress !== null ? (
                                                <RenderWait progress={progress} lines={lines} />
                                            ) : (
                                                <p className="text-muted-foreground text-xs">
                                                    1080×1920, {VIDEO_SECONDS} seconds with an original chiptune. Ready in under a minute
                                                </p>
                                            )}
                                        </Group>
                                    ) : (
                                        <Group title="Embed in a README">
                                            <div className="flex items-center justify-between gap-2">
                                                <div role="tablist" className="bg-muted inline-flex gap-1 rounded-lg p-1">
                                                    {EMBED.map((tb) => (
                                                        <button
                                                            key={tb}
                                                            type="button"
                                                            role="tab"
                                                            aria-selected={tab === tb}
                                                            onClick={() => setTab(tb)}
                                                            className={`${segment(tab === tb)} px-2 py-1 text-xs`}
                                                        >
                                                            {tb}
                                                        </button>
                                                    ))}
                                                </div>
                                                <Button variant="ghost" size="sm" onClick={() => downloadPng('wide')} disabled={busy !== null}>
                                                    {busy === 'wide.png' ? (
                                                        <Loader2 className="size-4 animate-spin" />
                                                    ) : (
                                                        <Download className="size-4" />
                                                    )}
                                                    Image
                                                </Button>
                                            </div>
                                            <div className="flex items-start gap-2">
                                                <code className="bg-muted/60 block max-h-32 min-w-0 flex-1 overflow-auto rounded-md border p-3 font-mono text-xs leading-5 break-all">
                                                    {snippet}
                                                </code>
                                                <Button
                                                    variant="outline"
                                                    size="icon"
                                                    onClick={() => copy('embed', snippet)}
                                                    aria-label="Copy snippet"
                                                >
                                                    {copied === 'embed' ? <Check className="size-4" /> : <Copy className="size-4" />}
                                                </Button>
                                            </div>
                                            <p className="text-muted-foreground text-xs">
                                                1200×630. It follows the year and re-renders as the numbers change
                                            </p>
                                        </Group>
                                    )}

                                    <Group title="Share the link">
                                        <div className="flex gap-2">
                                            <code className="bg-muted/60 min-w-0 flex-1 truncate rounded-md border px-3 py-2 font-mono text-xs leading-5">
                                                {pageUrl}
                                            </code>
                                            <Button variant="outline" size="icon" onClick={() => copy('link', pageUrl)} aria-label="Copy link">
                                                {copied === 'link' ? <Check className="size-4" /> : <Copy className="size-4" />}
                                            </Button>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <ShareLinks
                                                url={encodeURIComponent(pageUrl)}
                                                text={encodeURIComponent(`${owner.name}'s ${year} on GitHub, as a Pokémon card`)}
                                            />
                                        </div>
                                    </Group>
                                </aside>
                            </div>

                            {/* The year's numbers, all in one place. */}
                            <section aria-labelledby="year-numbers" className="space-y-4">
                                <h2 id="year-numbers" className="text-lg font-medium">
                                    The year in numbers
                                </h2>
                                <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-[color-mix(in_oklab,currentColor_8%,transparent)] lg:grid-cols-4">
                                    {highlights.map(([label, value, sub]) => (
                                        <div key={label} className="bg-background p-4">
                                            <dt className="text-muted-foreground text-xs">{label}</dt>
                                            <dd className="mt-1 truncate text-lg font-medium tabular-nums">{value}</dd>
                                            {sub && <dd className="text-muted-foreground truncate text-xs">{sub}</dd>}
                                        </div>
                                    ))}
                                </dl>
                                {stats.langs.length > 0 && (
                                    <div className="space-y-3">
                                        <div className="flex h-2 overflow-hidden rounded-full">
                                            {stats.langs.map((l) => (
                                                <span key={l.name} style={{ flexGrow: Math.max(1, l.pct), background: langColor(l.name) }} />
                                            ))}
                                        </div>
                                        <p className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                                            {stats.langs.map((l) => (
                                                <span key={l.name} className="flex items-center gap-2">
                                                    <img src={`/img/types/${langType(l.name)}.png`} alt="" className="size-4" />
                                                    <span className="text-foreground">{l.name}</span>
                                                    <span className="tabular-nums">{l.pct}%</span>
                                                </span>
                                            ))}
                                        </p>
                                    </div>
                                )}
                            </section>
                        </>
                    )}
                </div>
            </div>
        </>
    );
}
