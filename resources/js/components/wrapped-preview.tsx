import { FRAME_SIZE, VIDEO_SECONDS, WrappedFrame, type WrappedLayout, type WrappedStats } from '@/components/wrapped-frame';
import { autoDualType, resolveOverrides, type Axes } from '@/lib/cardModel';
import { useCardOptions } from '@/lib/options';
import { langType, raritiesFromOptions, rarityOf, typeColor, type Profile } from '@/lib/rarities';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

/**
 * What every page that shows a Wrapped frame shares: the card's look, the scaled-down frame and its
 * playback. The Wrapped page, the profile page and the landing all draw the same story through
 * these, so the three can never disagree about what a year looks like.
 */

export type WrappedCard = { profile: Profile; rarity: string; axes: Partial<Axes> };

/** The original soundtrack the MP4 carries (scripts/wrapped-music.mjs). */
const MUSIC = '/audio/wrapped-theme.m4a';

/** Pause between two plays of a looping preview, resting on the finished frame. */
const LOOP_REST = 2.5;

/** The card a frame wears and its colours, derived the same way the card page derives them. */
export function useWrappedLook(card: WrappedCard) {
    const { options } = useCardOptions();
    // Stable references, so the frame's memoised card is not rebuilt on every animation frame.
    const rarity = useMemo(() => rarityOf(raritiesFromOptions(options), card.rarity), [options, card.rarity]);
    const profile: Profile = useMemo(() => ({ ...card.profile, rarity: card.rarity }), [card]);
    const overrides = useMemo(() => resolveOverrides(options, card.axes, rarity), [options, card.axes, rarity]);

    const element = overrides.element ?? langType(profile.top_lang);
    const dualElement = overrides.dualType ?? autoDualType(profile.langs, overrides.generation ?? '1-gen', element);
    const elements = dualElement && dualElement !== element ? [element, dualElement] : [element];

    return {
        profile,
        rarity,
        overrides,
        elements,
        accent: typeColor(element),
        accent2: elements.length > 1 ? typeColor(dualElement) : null,
    };
}

/** Draws a fixed-size frame scaled down to whatever width its box has. */
export function Scaled({ layout, className = '', children }: { layout: WrappedLayout; className?: string; children: ReactNode }) {
    const [w, h] = FRAME_SIZE[layout];
    const ref = useRef<HTMLDivElement>(null);
    const [scale, setScale] = useState(0);

    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        const ro = new ResizeObserver(([e]) => setScale(e.contentRect.width / w));
        ro.observe(el);

        return () => ro.disconnect();
    }, [w]);

    return (
        <div ref={ref} className={`w-full overflow-hidden ${className}`} style={{ height: h * scale }}>
            {/* Its own composited layer: 3D card transforms inside a scaled box flicker on phone browsers otherwise. */}
            <div
                style={{
                    width: w,
                    height: h,
                    transform: `scale(${scale}) translateZ(0)`,
                    transformOrigin: '0 0',
                    backfaceVisibility: 'hidden',
                    willChange: 'transform',
                }}
            >
                {children}
            </div>
        </div>
    );
}

/**
 * Plays the animation in real time; `undefined` when idle, which is the finished frame.
 * `autoplay` starts it silently, and `loop` replays it after a short rest on the finished frame.
 * The returned play adds the soundtrack, which browsers only allow after a click.
 */
export function usePlayback(autoplay: boolean, loop = false): [number | undefined, () => void] {
    const [t, setT] = useState<number | undefined>(undefined);
    const raf = useRef(0);
    const audio = useRef<HTMLAudioElement | null>(null);

    const run = useCallback(
        (withSound: boolean) => {
            cancelAnimationFrame(raf.current);
            if (withSound) {
                audio.current ??= new Audio(MUSIC);
                audio.current.currentTime = 0;
                audio.current.play().catch(() => {});
            }
            const start = performance.now();
            let shown = -1;
            const tick = () => {
                const elapsed = (performance.now() - start) / 1000;
                const s = loop ? elapsed % (VIDEO_SECONDS + LOOP_REST) : elapsed;
                // Stepped at the video's 30fps: a 120Hz phone re-rendering the whole frame every refresh
                // could not keep up, and the dropped paints read as flicker.
                const frame = Math.floor(s * 30);
                if (s >= VIDEO_SECONDS) {
                    shown = -1;
                    setT(undefined);
                } else if (frame !== shown) setT((shown = frame) / 30);
                if (loop || s < VIDEO_SECONDS) raf.current = requestAnimationFrame(tick);
            };
            tick();
        },
        [loop],
    );

    useEffect(() => {
        if (autoplay) run(false);

        return () => {
            cancelAnimationFrame(raf.current);
            audio.current?.pause();
        };
    }, [autoplay, run]);

    return [t, useCallback(() => run(true), [run])];
}

/**
 * The story in a phone, looping on its own: the preview the profile page and the landing lead with.
 * It only plays while it is on screen, since every frame re-renders the whole story.
 */
export function StoryPhone({ card, stats, year, slug }: { card: WrappedCard; stats: WrappedStats; year: number; slug: string }) {
    const look = useWrappedLook(card);
    const ref = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(false);

    useEffect(() => {
        const el = ref.current;
        if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting));
        io.observe(el);

        return () => io.disconnect();
    }, []);
    const [t] = usePlayback(visible, true);
    const host = typeof window === 'undefined' ? '' : window.location.host;

    return (
        <div ref={ref} className="rounded-[28px] border bg-neutral-950 p-2 shadow-sm">
            <Scaled layout="story" className="rounded-[20px]">
                <WrappedFrame layout="story" t={t} year={year} stats={stats} {...look} url={`${host}/${slug}/${year}`} />
            </Scaled>
        </div>
    );
}
