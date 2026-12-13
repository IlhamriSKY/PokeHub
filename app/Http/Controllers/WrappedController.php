<?php

namespace App\Http\Controllers;

use App\Services\CardCapture;
use App\Services\GithubWrapped;
use App\Services\PublicCardLookup;
use App\Support\Seo;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Inertia\Inertia;
use Throwable;

/**
 * `/{slug}/{year}`: a card's year on GitHub, with the card on top and the year underneath.
 *
 * Only for cards that already exist, through the same lookup as the card page, so a hidden or
 * deleted card has no Wrapped either and this never becomes a second way to generate one.
 */
class WrappedController extends Controller
{
    /** Must match THEMES in wrapped-frame.tsx. The first of each is the default. */
    private const THEMES = ['holo', 'dex', 'classic'];

    private const MODES = ['dark', 'light'];

    /** How far back the year links go. Older years still answer, they are just not offered. */
    private const YEARS_OFFERED = 5;

    public function show(Request $request, string $slug, string $year, PublicCardLookup $lookup, GithubWrapped $wrapped)
    {
        [$found, $year, $stats, $first] = $this->load($slug, $year, $lookup, $wrapped);
        $frame = $request->query('frame');
        $frame = is_string($frame) && isset(CardCapture::WRAPPED[$frame]) ? $frame : null;
        $now = (int) date('Y');

        return Inertia::render('wrapped', $found + $this->look($request) + [
            'year' => $year,
            'years' => range($now, max($first, $now - self::YEARS_OFFERED + 1)),
            'stats' => $stats,
            'frame' => $frame,
            'video' => $frame === 'story' && $request->boolean('video'),
            'seo' => $this->seo($found, $year, $stats, $frame !== null, $this->look($request)),
        ]);
    }

    /**
     * `/{slug}/{year}/{story|wide}.png` and `/{slug}/{year}/story.mp4`, each `?theme=&mode=`,
     * rendered by CardCapture from the `?frame=` page above.
     *
     * The MP4 answers 202 with its progress until it exists: see CardCapture::wrappedVideo.
     */
    public function image(Request $request, string $slug, string $year, string $layout, string $format, PublicCardLookup $lookup, GithubWrapped $wrapped, CardCapture $capture)
    {
        abort_if($format === 'mp4' && $layout !== 'story', 404);
        [$found, $year, $stats] = $this->load($slug, $year, $lookup, $wrapped);
        abort_if($stats === null, 503, 'GitHub stats are unavailable right now.');
        ['theme' => $theme, 'mode' => $mode] = $this->look($request);
        $data = [$found['card'], $stats];

        if ($format === 'mp4') {
            [$path, $progress] = $capture->wrappedVideo($found['owner']['slug'], $year, $theme, $mode, $data);

            return $path === null
                ? response()->json(['status' => 'rendering', 'progress' => $progress], 202, ['Retry-After' => '4', 'Cache-Control' => 'no-store'])
                : response()->file($path, ['Content-Type' => 'video/mp4', 'Cache-Control' => 'public, max-age=1800, s-maxage=1800']);
        }

        try {
            $path = $capture->ensureWrapped($found['owner']['slug'], $year, $layout, $theme, $mode, $data);
        } catch (Throwable $e) {
            Log::warning('wrapped capture failed', ['slug' => $slug, 'year' => $year, 'layout' => $layout, 'error' => $e->getMessage()]);

            abort(502, 'Wrapped image could not be rendered.');
        }

        return response()->file($path, [
            'Content-Type' => 'image/png',
            'Cache-Control' => 'public, max-age=1800, s-maxage=1800',
        ]);
    }

    /**
     * The theme and mode asked for, falling back to the defaults for anything not on the list.
     *
     * @return array{theme: string, mode: string}
     */
    private function look(Request $request): array
    {
        $pick = fn (string $key, array $allowed) => in_array($v = $request->query($key), $allowed, true) ? $v : $allowed[0];

        return ['theme' => $pick('theme', self::THEMES), 'mode' => $pick('mode', self::MODES)];
    }

    /** @return array{0: array, 1: int, 2: ?array, 3: int} [found, year, stats, firstYear] */
    private function load(string $slug, string $year, PublicCardLookup $lookup, GithubWrapped $wrapped): array
    {
        $found = $lookup->find($slug);
        abort_if(! $found, 404);

        $profile = $found['card']['profile'] ?? [];
        // GitHub opened in 2008, and older rows have no join year.
        $first = max(2008, (int) ($profile['join_year'] ?? 2008));
        $year = (int) $year;
        abort_unless($year >= $first && $year <= (int) date('Y'), 404);

        return [$found, $year, $wrapped->forYear((string) ($profile['login'] ?? $slug), $year), $first];
    }

    /** @param array{theme: string, mode: string} $look */
    private function seo(array $found, int $year, ?array $stats, bool $frame, array $look): array
    {
        $slug = $found['owner']['slug'];
        $name = (string) ($found['owner']['name'] ?: $slug);
        $lang = $stats['langs'][0]['name'] ?? '';

        return Seo::make([
            'title' => sprintf("%s's %d on GitHub | PokeHub Wrapped", $name, $year),
            'description' => $stats
                ? sprintf(
                    '%s contributions in %d, a %d-day streak%s. Trainer rank: %s.',
                    number_format($stats['total']),
                    $year,
                    $stats['streak'],
                    $lang !== '' ? ', mostly '.$lang : '',
                    $stats['rank'],
                )
                : sprintf("%s's %d on GitHub, as a Pokemon card.", $name, $year),
            'canonical' => url("/{$slug}/{$year}"),
            // The link-preview cut, in the look of the link that was shared: a story shared from
            // the Pokedex theme previews as the Pokedex theme. Defaults stay off the URL.
            'image' => url("/{$slug}/{$year}/og.png").($look === ['theme' => self::THEMES[0], 'mode' => self::MODES[0]] ? '' : '?'.http_build_query($look)),
            'imageWidth' => CardCapture::WRAPPED['og'][0],
            'imageHeight' => CardCapture::WRAPPED['og'][1],
            'imageAlt' => sprintf("%s's %d on GitHub as a Pokemon card", $name, $year),
            // The frame-only render exists for the screenshotter, not for search.
            'robots' => $frame ? 'noindex, nofollow' : 'index, follow, max-image-preview:large',
        ]);
    }
}
