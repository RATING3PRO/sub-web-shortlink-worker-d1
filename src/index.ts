import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { sign, verify as verifyJwt } from 'hono/jwt';
import { generateSecret, generateURI, verify } from 'otplib';
import { adminPage, publicPage, interstitialPage, maintenancePage } from './html';

type Bindings = {
    DB: D1Database;
    ROOT_REDIRECT: string;
    FALLBACK_URL: string;
    ADMIN_PASSWORD: string;
    // Optional
    TURNSTILE_SECRET_KEY?: string;
    TURNSTILE_SITE_KEY?: string;
    ALLOW_PUBLIC_API?: string;
    ALLOWED_ORIGINS?: string;
    API_KEY?: string;
    TG_BOT_TOKEN?: string;
    TG_CHAT_ID?: string;
};

type Link = {
    slug: string;
    url: string;
    created_at: number;
    expires_at: number | null;
    status: 'active' | 'paused' | 'disabled';
    interstitial: number;
    visit_count: number;
    source?: string | null;
};

type Config = {
    tg_notify_create: number;
    tg_notify_login: number;
    tg_notify_update: number;
    admin_2fa_secret?: string;
    admin_2fa_enabled?: number;
};

// Reserved slugs: routes that must not collide with user slugs
const RESERVED = new Set(['a', 'c', 'short', 'api', 'robots.txt', 'favicon.ico']);
const SLUG_PATTERN = /^[a-zA-Z0-9-_]{1,64}$/;

const app = new Hono<{ Bindings: Bindings }>();

app.onError((err, c) => {
    console.error(err);
    return c.json({ error: err.message }, 500);
});

// Global security headers
app.use('*', async (c, next) => {
    await next();
    c.header('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://api.qrserver.com; style-src 'self' 'unsafe-inline'; frame-src https://challenges.cloudflare.com; img-src 'self' data: https://api.qrserver.com;");
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
});

// CORS for the public /short endpoint used by sub-web-modify
app.use('/short', async (c, next) => {
    const allowed = c.env.ALLOWED_ORIGINS || '*';
    return cors({
        origin: allowed === '*' ? '*' : allowed.split(',').map((s) => s.trim()),
        allowMethods: ['POST', 'OPTIONS'],
        allowHeaders: ['Content-Type', 'X-API-Key'],
        maxAge: 86400,
    })(c, next);
});

// ---------------- Helpers ----------------

function escapeHtml(str: string): string {
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function sendTgMessage(env: Bindings, text: string): Promise<boolean> {
    if (!env.TG_BOT_TOKEN || !env.TG_CHAT_ID) return false;
    try {
        const resp = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: env.TG_CHAT_ID, text, parse_mode: 'HTML' }),
        });
        if (!resp.ok) {
            console.error('TG API error', resp.status, await resp.text());
            return false;
        }
        return true;
    } catch (e) {
        console.error('Failed to send TG message', e);
        return false;
    }
}

async function getConfig(db: D1Database): Promise<Config> {
    try {
        const row = await db.prepare('SELECT * FROM config LIMIT 1').first<Config>();
        if (row) return row;
    } catch {}
    return { tg_notify_create: 0, tg_notify_login: 0, tg_notify_update: 0, admin_2fa_enabled: 0 };
}

async function validateTurnstile(token: string, secret: string, ip: string): Promise<boolean> {
    const formData = new FormData();
    formData.append('secret', secret);
    formData.append('response', token);
    formData.append('remoteip', ip);
    const result = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        body: formData,
        method: 'POST',
    });
    const outcome = (await result.json()) as { success?: boolean };
    return !!outcome.success;
}

function decodeBase64Url(input: string): string {
    // Tolerate URL-safe variants and padding stripping (the frontend uses btoa() which is standard base64).
    const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    return atob(padded);
}

function isValidHttpUrl(url: string, currentHost?: string): { ok: true } | { ok: false; reason: string } {
    let u: URL;
    try {
        u = new URL(url);
    } catch {
        return { ok: false, reason: 'Invalid URL format' };
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        return { ok: false, reason: 'Only http(s) protocols are allowed' };
    }
    if (currentHost && u.host === currentHost) {
        return { ok: false, reason: 'Cannot redirect to self' };
    }
    return { ok: true };
}

function buildShortUrl(c: any, slug: string): string {
    const reqUrl = new URL(c.req.url);
    // Honor forwarded proto when running behind proxies
    const proto = c.req.header('x-forwarded-proto') || reqUrl.protocol.replace(':', '');
    return `${proto}://${reqUrl.host}/${slug}`;
}

async function generateUniqueSlug(db: D1Database, length = 6, attempts = 6): Promise<string | null> {
    for (let i = 0; i < attempts; i++) {
        const candidate = Math.random().toString(36).substring(2, 2 + length);
        if (candidate.length < length) continue;
        if (RESERVED.has(candidate)) continue;
        const exists = await db.prepare('SELECT slug FROM links WHERE slug = ?').bind(candidate).first();
        if (!exists) return candidate;
    }
    return null;
}

function isAuthorizedApi(c: any): boolean {
    // If public API is enabled, anyone may call /short. Otherwise require X-API-Key.
    const isPublic = (c.env.ALLOW_PUBLIC_API ?? '1') === '1';
    if (isPublic) return true;
    const expected = c.env.API_KEY;
    if (!expected) return false;
    return c.req.header('X-API-Key') === expected;
}

// ---------------- Public pages ----------------

app.get('/', (c) => c.redirect(c.env.ROOT_REDIRECT || 'https://github.com/cmliu/sub-web-modify'));

app.get('/robots.txt', (c) => c.text('User-agent: *\nDisallow: /a\nDisallow: /api/admin\nDisallow: /short'));

app.get('/c', (c) => {
    let html = publicPage;
    if (c.env.TURNSTILE_SITE_KEY) {
        html = html.replace('YOUR_TURNSTILE_SITE_KEY_HERE', c.env.TURNSTILE_SITE_KEY);
    }
    return c.html(html);
});

app.get('/a', (c) => c.html(adminPage));

// ---------------- MyURLs-compatible API for sub-web-modify ----------------
// Frontend (Subconverter.vue):
//   POST FormData { longUrl: btoa(url), shortKey?: string }
//   -> { Code: 1, Message: '', ShortUrl: 'https://host/abc123' }
// Failure returns Code: 0 and a Message.

app.post('/short', async (c) => {
    if (!isAuthorizedApi(c)) {
        return c.json({ Code: 0, Message: 'Forbidden', ShortUrl: '' }, 403);
    }

    let longUrlRaw = '';
    let shortKey = '';
    const contentType = c.req.header('content-type') || '';
    try {
        if (contentType.includes('application/json')) {
            const body = await c.req.json();
            longUrlRaw = (body.longUrl || '').toString();
            shortKey = (body.shortKey || '').toString().trim();
        } else {
            const form = await c.req.formData();
            longUrlRaw = (form.get('longUrl') || '').toString();
            shortKey = (form.get('shortKey') || '').toString().trim();
        }
    } catch {
        return c.json({ Code: 0, Message: 'Invalid request body', ShortUrl: '' }, 400);
    }

    if (!longUrlRaw) {
        return c.json({ Code: 0, Message: 'longUrl is required', ShortUrl: '' }, 400);
    }

    let longUrl: string;
    try {
        longUrl = decodeBase64Url(longUrlRaw);
    } catch {
        return c.json({ Code: 0, Message: 'longUrl must be base64-encoded', ShortUrl: '' }, 400);
    }

    if (longUrl.length === 0 || longUrl.length > 8000) {
        return c.json({ Code: 0, Message: 'longUrl length out of range', ShortUrl: '' }, 400);
    }

    const reqHost = new URL(c.req.url).host;
    const urlCheck = isValidHttpUrl(longUrl, reqHost);
    if (!urlCheck.ok) {
        return c.json({ Code: 0, Message: urlCheck.reason, ShortUrl: '' }, 400);
    }

    let finalSlug = shortKey;
    if (finalSlug) {
        if (!SLUG_PATTERN.test(finalSlug)) {
            return c.json({ Code: 0, Message: 'Invalid shortKey (1-64 chars, [A-Za-z0-9-_])', ShortUrl: '' }, 400);
        }
        if (RESERVED.has(finalSlug)) {
            return c.json({ Code: 0, Message: 'Reserved shortKey', ShortUrl: '' }, 400);
        }
        const existing = await c.env.DB.prepare('SELECT slug FROM links WHERE slug = ?').bind(finalSlug).first();
        if (existing) {
            return c.json({ Code: 0, Message: 'shortKey already taken', ShortUrl: '' }, 409);
        }
    } else {
        const generated = await generateUniqueSlug(c.env.DB);
        if (!generated) {
            return c.json({ Code: 0, Message: 'Failed to generate unique slug', ShortUrl: '' }, 500);
        }
        finalSlug = generated;
    }

    const now = Date.now();
    const ip = c.req.header('CF-Connecting-IP') || '127.0.0.1';
    await c.env.DB.prepare(
        'INSERT INTO links (slug, url, created_at, expires_at, status, interstitial, visit_count, creator_ip, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(finalSlug, longUrl, now, null, 'active', 0, 0, ip, 'sub-web').run();

    const shortUrl = buildShortUrl(c, finalSlug);

    c.executionCtx.waitUntil((async () => {
        const conf = await getConfig(c.env.DB);
        if (conf.tg_notify_create) {
            await sendTgMessage(
                c.env,
                `<b>New Sub Short Link</b>\nSlug: <code>${escapeHtml(finalSlug)}</code>\nURL: ${escapeHtml(longUrl)}\nIP: ${escapeHtml(ip)}`
            );
        }
    })());

    return c.json({ Code: 1, Message: '', ShortUrl: shortUrl });
});

// ---------------- Public /api/create (Turnstile-protected web form) ----------------

app.post('/api/create', async (c) => {
    const body = await c.req.json();
    const { url, slug, expires, 'cf-turnstile-response': turnstileToken } = body;

    if (!c.env.TURNSTILE_SECRET_KEY) {
        return c.json({ error: 'Turnstile not configured on server' }, 500);
    }
    const ip = c.req.header('CF-Connecting-IP') || '127.0.0.1';
    const valid = await validateTurnstile(turnstileToken, c.env.TURNSTILE_SECRET_KEY, ip);
    if (!valid) return c.json({ error: 'Invalid captcha' }, 400);

    if (!url) return c.json({ error: 'URL required' }, 400);
    if (url.length > 8000) return c.json({ error: 'URL too long (max 8000 chars)' }, 400);

    const reqHost = c.req.header('host') || undefined;
    const urlCheck = isValidHttpUrl(url, reqHost);
    if (!urlCheck.ok) return c.json({ error: urlCheck.reason }, 400);

    let finalSlug = (slug || '').toString().trim();
    if (finalSlug) {
        if (!SLUG_PATTERN.test(finalSlug)) return c.json({ error: 'Invalid slug characters' }, 400);
        if (RESERVED.has(finalSlug)) return c.json({ error: 'Reserved slug' }, 400);
    } else {
        const generated = await generateUniqueSlug(c.env.DB);
        if (!generated) return c.json({ error: 'Failed to generate slug' }, 500);
        finalSlug = generated;
    }

    const existing = await c.env.DB.prepare('SELECT slug FROM links WHERE slug = ?').bind(finalSlug).first();
    if (existing) return c.json({ error: 'Slug already taken' }, 409);

    const now = Date.now();
    let expiresAt: number | null = null;
    if (expires) {
        expiresAt = new Date(expires).getTime();
        if (Number.isNaN(expiresAt) || expiresAt < now) return c.json({ error: 'Expiration must be in future' }, 400);
    }

    await c.env.DB.prepare(
        'INSERT INTO links (slug, url, created_at, expires_at, status, interstitial, visit_count, creator_ip, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(finalSlug, url, now, expiresAt, 'active', 1, 0, ip, 'web').run();

    c.executionCtx.waitUntil((async () => {
        const conf = await getConfig(c.env.DB);
        if (conf.tg_notify_create) {
            await sendTgMessage(
                c.env,
                `<b>New Link Created</b>\nSlug: <code>${escapeHtml(finalSlug)}</code>\nURL: ${escapeHtml(url)}\nIP: ${escapeHtml(ip)}`
            );
        }
    })());

    return c.json({ success: true, slug: finalSlug });
});

// ---------------- Admin login ----------------

app.post('/api/admin/login', async (c) => {
    const { password, code } = await c.req.json();
    if (password !== c.env.ADMIN_PASSWORD) {
        return c.json({ error: 'Unauthorized' }, 401);
    }
    const conf = await getConfig(c.env.DB);
    if (conf.admin_2fa_enabled) {
        if (!code) return c.json({ error: '2fa_required' }, 401);
        try {
            const isValid = await verify({ token: code, secret: conf.admin_2fa_secret || '' });
            if (!isValid?.valid) return c.json({ error: 'Invalid 2FA code' }, 401);
        } catch {
            return c.json({ error: 'Invalid 2FA code' }, 401);
        }
    }
    const payload = {
        role: 'admin',
        exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7,
    };
    const token = await sign(payload, c.env.ADMIN_PASSWORD, 'HS256');

    c.executionCtx.waitUntil((async () => {
        if (conf.tg_notify_login) {
            const ip = c.req.header('CF-Connecting-IP') || 'unknown';
            await sendTgMessage(c.env, `<b>Admin Login</b>\nIP: ${ip}\n2FA: ${conf.admin_2fa_enabled ? 'Yes' : 'No'}`);
        }
    })());

    return c.json({ token });
});

// ---------------- Admin auth middleware ----------------

app.use('/api/admin/*', async (c, next) => {
    if (c.req.path === '/api/admin/login') {
        await next();
        return;
    }
    const authHeader = c.req.header('Authorization');
    if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.split(' ')[1];
        try {
            await verifyJwt(token, c.env.ADMIN_PASSWORD, 'HS256');
            await next();
            return;
        } catch {}
    }
    const auth = c.req.header('x-admin-auth');
    if (auth === c.env.ADMIN_PASSWORD) {
        const conf = await getConfig(c.env.DB);
        if (!conf.admin_2fa_enabled) {
            await next();
            return;
        }
    }
    return c.json({ error: 'Unauthorized' }, 401);
});

// ---------------- Admin: 2FA ----------------

app.post('/api/admin/2fa/setup', (c) => {
    const secret = generateSecret();
    const otpauth = generateURI({ issuer: 'SubWebShortlink', label: 'admin', secret });
    return c.json({ secret, otpauth });
});

app.post('/api/admin/2fa/enable', async (c) => {
    const { secret, code } = await c.req.json();
    if (!secret || !code) return c.json({ error: 'Missing secret or code' }, 400);
    try {
        const isValid = await verify({ token: code, secret });
        if (!isValid?.valid) return c.json({ error: 'Invalid code' }, 400);
    } catch {
        return c.json({ error: 'Invalid code or secret' }, 400);
    }
    await c.env.DB.prepare('UPDATE config SET admin_2fa_secret = ?, admin_2fa_enabled = 1 WHERE id = 1')
        .bind(secret)
        .run();
    return c.json({ success: true });
});

app.post('/api/admin/2fa/disable', async (c) => {
    const { password } = await c.req.json();
    if (password !== c.env.ADMIN_PASSWORD) return c.json({ error: 'Invalid password' }, 401);
    await c.env.DB.prepare('UPDATE config SET admin_2fa_enabled = 0 WHERE id = 1').run();
    return c.json({ success: true });
});

// ---------------- Admin: Config ----------------

app.get('/api/admin/config', async (c) => {
    const conf = await getConfig(c.env.DB);
    const hasTg = !!(c.env.TG_BOT_TOKEN && c.env.TG_CHAT_ID);
    return c.json({ ...conf, has_tg: hasTg });
});

app.post('/api/admin/config', async (c) => {
    const { tg_notify_create, tg_notify_login, tg_notify_update } = await c.req.json();
    if (!c.env.TG_BOT_TOKEN || !c.env.TG_CHAT_ID) {
        return c.json({ error: 'Telegram secrets not configured' }, 400);
    }
    await c.env.DB.prepare(
        'UPDATE config SET tg_notify_create = ?, tg_notify_login = ?, tg_notify_update = ? WHERE id = 1'
    ).bind(tg_notify_create ? 1 : 0, tg_notify_login ? 1 : 0, tg_notify_update ? 1 : 0).run();
    return c.json({ success: true });
});

app.post('/api/admin/test-tg', async (c) => {
    if (!c.env.TG_BOT_TOKEN || !c.env.TG_CHAT_ID) {
        return c.json({ error: 'Telegram secrets not configured' }, 400);
    }
    const ok = await sendTgMessage(c.env, '<b>Test Message</b>\nThis is a test from your sub-web-shortlink-worker.');
    if (!ok) return c.json({ error: 'Failed to send Telegram message' }, 502);
    return c.json({ success: true });
});

// ---------------- Admin: Links CRUD ----------------

app.post('/api/admin/create', async (c) => {
    const body = await c.req.json();
    const { url, slug, expires, interstitial } = body;
    const ip = c.req.header('CF-Connecting-IP') || '127.0.0.1';

    if (!url) return c.json({ error: 'URL required' }, 400);
    if (url.length > 8000) return c.json({ error: 'URL too long (max 8000 chars)' }, 400);

    const reqHost = c.req.header('host') || undefined;
    const urlCheck = isValidHttpUrl(url, reqHost);
    if (!urlCheck.ok) return c.json({ error: urlCheck.reason }, 400);

    let finalSlug = (slug || '').toString().trim();
    if (finalSlug) {
        if (!SLUG_PATTERN.test(finalSlug)) return c.json({ error: 'Invalid slug characters' }, 400);
        if (RESERVED.has(finalSlug)) return c.json({ error: 'Reserved slug' }, 400);
    } else {
        const generated = await generateUniqueSlug(c.env.DB);
        if (!generated) return c.json({ error: 'Failed to generate slug' }, 500);
        finalSlug = generated;
    }

    const existing = await c.env.DB.prepare('SELECT slug FROM links WHERE slug = ?').bind(finalSlug).first();
    if (existing) return c.json({ error: 'Slug already taken' }, 409);

    const now = Date.now();
    let expiresAt: number | null = null;
    if (expires) {
        expiresAt = new Date(expires).getTime();
        if (Number.isNaN(expiresAt) || expiresAt < now) return c.json({ error: 'Expiration must be in future' }, 400);
    }

    await c.env.DB.prepare(
        'INSERT INTO links (slug, url, created_at, expires_at, status, interstitial, visit_count, creator_ip, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(finalSlug, url, now, expiresAt, 'active', interstitial ? 1 : 0, 0, ip, 'admin').run();

    c.executionCtx.waitUntil((async () => {
        const conf = await getConfig(c.env.DB);
        if (conf.tg_notify_create) {
            await sendTgMessage(
                c.env,
                `<b>Admin Link Created</b>\nSlug: <code>${escapeHtml(finalSlug)}</code>\nURL: ${escapeHtml(url)}`
            );
        }
    })());

    return c.json({ success: true, slug: finalSlug });
});

app.get('/api/admin/links', async (c) => {
    const page = Math.max(1, parseInt(c.req.query('page') || '1'));
    const search = c.req.query('search') || '';
    const limit = 20;
    const offset = (page - 1) * limit;

    let query = 'SELECT * FROM links';
    const params: any[] = [];
    if (search) {
        query += ' WHERE slug LIKE ? OR url LIKE ?';
        params.push(`%${search}%`, `%${search}%`);
    }
    query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    const { results } = await c.env.DB.prepare(query).bind(...params).all();
    return c.json({ links: results });
});

app.post('/api/admin/update', async (c) => {
    const { slug, status, interstitial } = await c.req.json();
    if (!slug) return c.json({ error: 'slug required' }, 400);

    const changes: string[] = [];
    if (status) {
        if (!['active', 'paused', 'disabled'].includes(status)) {
            return c.json({ error: 'Invalid status' }, 400);
        }
        await c.env.DB.prepare('UPDATE links SET status = ? WHERE slug = ?').bind(status, slug).run();
        changes.push(`Status: ${status}`);
    }
    if (typeof interstitial === 'boolean') {
        await c.env.DB.prepare('UPDATE links SET interstitial = ? WHERE slug = ?')
            .bind(interstitial ? 1 : 0, slug)
            .run();
        changes.push(`Interstitial: ${interstitial}`);
    }

    if (changes.length > 0) {
        c.executionCtx.waitUntil((async () => {
            const conf = await getConfig(c.env.DB);
            if (conf.tg_notify_update) {
                await sendTgMessage(
                    c.env,
                    `<b>Link Updated</b>\nSlug: <code>${escapeHtml(slug)}</code>\n${changes.join('\n')}`
                );
            }
        })());
    }
    return c.json({ success: true });
});

app.post('/api/admin/delete', async (c) => {
    const { slug } = await c.req.json();
    if (!slug) return c.json({ error: 'slug required' }, 400);
    await c.env.DB.prepare('DELETE FROM links WHERE slug = ?').bind(slug).run();
    c.executionCtx.waitUntil((async () => {
        const conf = await getConfig(c.env.DB);
        if (conf.tg_notify_update) {
            await sendTgMessage(c.env, `<b>Link Deleted</b>\nSlug: <code>${escapeHtml(slug)}</code>`);
        }
    })());
    return c.json({ success: true });
});

// ---------------- Redirect handler (catch-all) ----------------

app.get('/:slug', async (c) => {
    const slug = c.req.param('slug');
    if (RESERVED.has(slug)) {
        return c.redirect(c.env.FALLBACK_URL || '/');
    }

    const link = await c.env.DB.prepare('SELECT * FROM links WHERE slug = ?').bind(slug).first<Link>();
    if (!link) {
        return c.redirect(c.env.FALLBACK_URL || '/');
    }
    if (link.expires_at && link.expires_at < Date.now()) {
        return c.redirect(c.env.FALLBACK_URL || '/');
    }
    if (link.status === 'disabled') {
        return c.redirect(c.env.FALLBACK_URL || '/');
    }
    if (link.status === 'paused') {
        return c.html(maintenancePage, 503);
    }

    c.executionCtx.waitUntil(
        c.env.DB.prepare('UPDATE links SET visit_count = visit_count + 1 WHERE slug = ?').bind(slug).run()
    );

    if (link.interstitial) {
        return c.html(interstitialPage(link.url));
    }
    return c.redirect(link.url, 302);
});

export default app;
