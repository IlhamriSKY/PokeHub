/**
 * Screenshot a Wrapped frame (`/{slug}/{year}?frame=story|wide`) as a PNG at exactly its size, or
 * with `--video` record the story's animation as an H.264 MP4.
 *
 *   node scripts/capture-wrapped.mjs <url> <out.png> <width> <height>
 *   node scripts/capture-wrapped.mjs <url&video=1> <out.mp4> 1080 1920 --video
 *
 * The frame page draws nothing but the frame, pinned to the top-left corner at its real pixel size,
 * so the viewport IS the image and no downscale is needed. Browser flags and the signal handling
 * are capture-card.mjs's, for the same reasons given there.
 *
 * The video is not a screen recording. The page exposes `__wrappedSeek(t)`, everything on the
 * frame is a pure function of `t`, and each frame is set, painted and shot in turn - so a slow box
 * makes a slow render, never a juddery video. Frames are piped to ffmpeg as JPEGs; the file is
 * written under a temporary name and renamed at the end, so a half-written MP4 is never served.
 * Progress (0-99) goes to `<out>.progress` for the page polling it.
 */
import { spawn } from 'node:child_process';
import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';

const [url, out, wArg, hArg, flag] = process.argv.slice(2);
const width = Number(wArg);
const height = Number(hArg);
const VIDEO = flag === '--video';
const FPS = 30;
/** The original soundtrack (scripts/wrapped-music.mjs). Optional: without it the video is silent. */
const MUSIC = fileURLToPath(new URL('../public/audio/wrapped-theme.m4a', import.meta.url));

if (!url || !out || !width || !height) {
    console.error('usage: capture-wrapped.mjs <url> <out.png|out.mp4> <width> <height> [--video]');
    process.exit(2);
}

/**
 * Browsers rendering video frames side by side. One Chromium paints one frame at a time on one
 * core, and the frames do not depend on each other (each is a pure function of `t`), so they are
 * dealt round-robin to separate browsers - separate processes, since pages of one site would share
 * a renderer - and written to ffmpeg back in order. Four took a 14s story from ~135s to ~45s on the
 * 16-core server; CardCapture's VIDEO_SLOTS bounds how many of these run at once.
 */
const WORKERS = Math.max(1, Number(process.env.WRAPPED_WORKERS) || 4);

const browsers = [];
let ffmpeg = null;
const tmp = out + '.tmp.mp4';

for (const [sig, code] of [
    ['SIGTERM', 143],
    ['SIGINT', 130],
    ['SIGHUP', 129],
]) {
    process.once(sig, () => {
        browsers.forEach((b) => b.process()?.kill('SIGKILL'));
        ffmpeg?.kill('SIGKILL');
        process.exit(code);
    });
}

const paint = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

/** A fresh browser with the frame page loaded, every image decoded and every font in. */
async function openFrame() {
    const browser = await puppeteer.launch({
        headless: 'new',
        args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--disable-software-rasterizer'],
    });
    browsers.push(browser);
    const page = await browser.newPage();
    await page.setViewport({ width, height, deviceScaleFactor: 1 });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);

    await page.goto(url, { waitUntil: 'networkidle2', timeout: 45000 });
    await page.waitForSelector('.wrapped-frame .card .pcg', { timeout: 20000 });
    // /api/options lands after the first paint and pulls the frame art in with it (see capture-card.mjs).
    await page.waitForNetworkIdle({ idleTime: 300, timeout: 15000 }).catch(() => {});
    await page.evaluate(() => Promise.all([...document.images].filter((i) => !i.complete).map((i) => i.decode().catch(() => {}))));
    await page.evaluate(() => document.fonts.ready);

    return page;
}

try {
    if (!VIDEO) {
        const page = await openFrame();
        // Pointer dead centre: zero tilt, but on the card, which is what lights the foil.
        const box = await (await page.$('.wrapped-frame .card')).boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await paint(page);
        await new Promise((r) => setTimeout(r, 150));

        const png = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width, height } });
        writeFileSync(out, png);
        console.log(JSON.stringify({ format: 'png', width, height, bytes: png.length }));
    } else {
        const pages = await Promise.all(Array.from({ length: WORKERS }, openFrame));
        await Promise.all(pages.map((p) => p.waitForFunction(() => typeof window.__wrappedSeek === 'function', { timeout: 10000 })));
        const seconds = await pages[0].evaluate(() => window.__wrappedSeconds);
        const frames = Math.round(seconds * FPS);

        ffmpeg = spawn(
            process.env.FFMPEG_BIN || 'ffmpeg',
            // yuv420p + faststart: what Instagram, WhatsApp and every phone player expect.
            [
                '-y',
                '-loglevel',
                'error',
                '-f',
                'image2pipe',
                '-framerate',
                String(FPS),
                '-c:v',
                'mjpeg',
                '-i',
                '-',
                ...(existsSync(MUSIC) ? ['-i', MUSIC, '-map', '0:v', '-map', '1:a', '-c:a', 'copy', '-shortest'] : []),
                '-c:v',
                'libx264',
                '-preset',
                'veryfast',
                '-crf',
                '20',
                '-vf',
                // JPEG frames are full-range; phones and Instagram expect TV range.
                'scale=in_range=pc:out_range=tv,format=yuv420p',
                '-movflags',
                '+faststart',
                tmp,
            ],
            { stdio: ['pipe', 'ignore', 'inherit'] },
        );
        const done = new Promise((resolve, reject) => {
            ffmpeg.on('error', reject);
            ffmpeg.on('close', (code) => (code === 0 ? resolve() : reject(new Error('ffmpeg exited ' + code))));
        });

        // Frames finish out of order; this hands them to ffmpeg in order, one writer at a time.
        const shots = new Array(frames);
        let next = 0;
        let shot = 0;
        let writing = Promise.resolve();
        const flush = async () => {
            while (next < frames && shots[next]) {
                const jpg = shots[next];
                shots[next++] = undefined;
                if (!ffmpeg.stdin.write(jpg)) await new Promise((r) => ffmpeg.stdin.once('drain', r));
            }
        };

        await Promise.all(
            pages.map(async (page, w) => {
                for (let i = w; i < frames; i += WORKERS) {
                    await page.evaluate((t) => window.__wrappedSeek(t), i / FPS);
                    await paint(page);
                    shots[i] = await page.screenshot({ type: 'jpeg', quality: 90, optimizeForSpeed: true, clip: { x: 0, y: 0, width, height } });
                    writing = writing.then(flush);
                    if (++shot % 10 === 0) writeFileSync(out + '.progress', String(Math.floor((shot / frames) * 99)));
                }
            }),
        );
        await writing;
        ffmpeg.stdin.end();
        await done;
        renameSync(tmp, out);
        console.log(JSON.stringify({ format: 'mp4', width, height, frames, workers: WORKERS }));
    }
} finally {
    rmSync(tmp, { force: true });
    await Promise.all(browsers.map((b) => Promise.race([b.close(), new Promise((r) => setTimeout(r, 5000))]).catch(() => {})));
    browsers.forEach((b) => b.process()?.kill('SIGKILL'));
}
