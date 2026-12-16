/**
 * Offline support: keeps the app (and, on the owner's devices, the card art) on the phone
 * so games against the computer work without a connection.
 * - The page itself: network first (updates arrive), cached copy when offline.
 * - Built assets, icons, fonts: cache first (asset names are content-hashed).
 * - Card art from the relay: cache first, stored without the room/token query.
 */
const APP_CACHE = 'compile-app-v1';
const ART_CACHE = 'compile-art'; // kept across app versions: the art does not change

self.addEventListener('install', event => {
    event.waitUntil((async () => {
        const cache = await caches.open(APP_CACHE);
        const html = await (await fetch('./', { cache: 'no-store' })).text();
        const assets = [...html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map(m => m[1]);
        await cache.addAll(['./', ...new Set(assets)]);
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        for (const key of await caches.keys()) {
            if (key !== APP_CACHE && key !== ART_CACHE) await caches.delete(key);
        }
        await self.clients.claim();
    })());
});

const isArt = url => /\/art\/[a-z]+-(?:[0-6]|tile)\.webp$/.test(url.pathname);
const artKey = url => url.origin + url.pathname;

// Prefer a readable (CORS) copy; the relay may not allow it, then an opaque one still displays.
const fetchArt = url => fetch(url, { mode: 'cors' }).catch(() => fetch(url, { mode: 'no-cors' }));

async function cacheFirst(cacheName, key, load) {
    const cache = await caches.open(cacheName);
    const hit = await cache.match(key);
    if (hit) return hit;
    const res = await load();
    if (res.ok || res.type === 'opaque') cache.put(key, res.clone()).catch(() => {});
    return res;
}

self.addEventListener('fetch', event => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);

    if (req.mode === 'navigate') {
        event.respondWith((async () => {
            try {
                const res = await fetch(req);
                if (res.ok) (await caches.open(APP_CACHE)).put('./', res.clone());
                return res;
            } catch {
                return (await caches.match('./')) || Response.error();
            }
        })());
        return;
    }
    if (isArt(url)) {
        event.respondWith(cacheFirst(ART_CACHE, artKey(url), () => fetchArt(req.url)));
        return;
    }
    if (url.origin === self.location.origin || url.hostname.endsWith('fonts.googleapis.com') || url.hostname.endsWith('fonts.gstatic.com')) {
        event.respondWith(cacheFirst(APP_CACHE, req, () => fetch(req)));
    }
});

// The page sends the full art list once it reaches the relay's private door (owner's devices only).
self.addEventListener('message', event => {
    if (event.data?.type !== 'cache-art') return;
    event.waitUntil((async () => {
        const cache = await caches.open(ART_CACHE);
        for (const u of event.data.urls) {
            const url = new URL(u);
            if (!isArt(url) || await cache.match(artKey(url))) continue;
            try {
                const res = await fetchArt(u);
                if (res.ok || res.type === 'opaque') await cache.put(artKey(url), res);
            } catch {
                // offline or quota: the rest still displays, retried next launch
            }
        }
    })());
});
