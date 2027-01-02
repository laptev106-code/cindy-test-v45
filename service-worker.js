const CACHE_PREFIX = 'cindy-test-v45-';
const CACHE_NAME = 'cindy-test-v45-da22ccee3eff-shell';
const APP_SHELL = ["./", "./index.html", "./manifest.webmanifest", "./styles/base.css", "./styles/theme.css", "./styles/bevel.css", "./icons/icon.svg", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/icon-maskable-512.png", "./coach_core_v3/coach_core_v3.js", "./coach_core_v3/coach_integration_v3.js", "./coach_core_v3/program_pack_v3.js", "./src/application/coach/coach_application_service_v3.js", "./src/application/heart_rate/heart_rate_service.js", "./src/application/program/program_service_v3.js", "./src/application/variety/variety_rotation_engine.js", "./src/application/workout/workout_history_service_v3.js", "./src/composition/bootstrap_v3.js", "./src/domain/exercises/exercise_catalog_v3.js", "./src/domain/history/history_provenance_v3.js", "./src/domain/workout/session_contract_v3.js", "./src/infrastructure/browser/feedback_v3.js", "./src/infrastructure/sensors/bluetooth_hr_adapter.js", "./src/infrastructure/storage/coach_state_migration_v3.js", "./src/infrastructure/storage/coach_state_repository_v3.js", "./src/infrastructure/storage/local_storage_v3.js", "./src/infrastructure/storage/program_meta_repository_v3.js", "./src/infrastructure/storage/repositories_v3.js", "./src/presentation/components/cindy_orb_renderer_v34.js", "./src/presentation/components/leaf_components_v3.js", "./src/presentation/components/progress_visuals_v32.js", "./src/presentation/navigation/screen_presenter_v3.js", "./src/presentation/navigation/screen_router_v3.js", "./src/presentation/screens/screen_hosts_v3.js"];
const APP_SHELL_SET = new Set(APP_SHELL.map((entry) => new URL(entry, self.location.href).href));

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const staged = await Promise.all(APP_SHELL.map(async (asset) => {
      const req = new Request(asset, { cache: 'reload' });
      const res = await fetch(req);
      if (!res || !res.ok) {
        throw new Error(`Precache failed for ${asset}: ${res ? res.status : 'no response'}`);
      }
      return [req, res];
    }));
    const cache = await caches.open(CACHE_NAME);
    try {
      for (const [req, res] of staged) {
        await cache.put(req, res);
      }
    } catch (err) {
      await caches.delete(CACHE_NAME);
      throw err;
    }
    const clientsList = await self.clients.matchAll({ includeUncontrolled: true });
    if (!clientsList.length) {
      await self.skipWaiting();
    }
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

async function serveImmutableShell(request, isNavigate) {
  const cache = await caches.open(CACHE_NAME);
  if (isNavigate) {
    const cachedNav =
      (await cache.match(request, { ignoreSearch: true })) ||
      (await cache.match('./index.html', { ignoreSearch: true })) ||
      (await cache.match('./', { ignoreSearch: true }));
    if (cachedNav) return cachedNav;
  } else {
    const cachedAsset = await cache.match(request, { ignoreSearch: true });
    if (cachedAsset) return cachedAsset;
  }
  try {
    return await fetch(request);
  } catch (_) {
    if (isNavigate) {
      return (
        (await cache.match('./index.html', { ignoreSearch: true })) ||
        (await cache.match('./', { ignoreSearch: true })) ||
        Response.error()
      );
    }
    return Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  if (event.request.cache === 'only-if-cached' && event.request.mode !== 'same-origin') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  const isNavigate = event.request.mode === 'navigate';
  const cleanUrl = url.origin + url.pathname;
  if (isNavigate || APP_SHELL_SET.has(cleanUrl) || APP_SHELL_SET.has(url.href)) {
    event.respondWith(serveImmutableShell(event.request, isNavigate));
    return;
  }
  event.respondWith(fetch(event.request));
});
