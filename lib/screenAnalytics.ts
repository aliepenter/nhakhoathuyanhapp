export type ScreenEvent = { event_id: string; screen: string; visits: number; duration_ms: number };
export type VideoTab = 'shorts' | 'videos' | 'saved';
let videoTab: VideoTab = 'shorts';
const listeners = new Set<() => void>();
const identityListeners = new Set<(paused: boolean) => void>();
export function subscribeAnalyticsIdentity(listener: (paused: boolean) => void) {
    identityListeners.add(listener);
    return () => { identityListeners.delete(listener); };
}
export function pauseAnalyticsIdentity(paused: boolean) {
    identityListeners.forEach(listener => listener(paused));
}
export const getVideoAnalyticsTab = () => videoTab;
export const subscribeVideoAnalyticsTab = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};
export function setVideoAnalyticsTab(tab: VideoTab) {
    if (videoTab === tab) return;
    videoTab = tab;
    listeners.forEach(listener => listener());
}

// Only fixed feature names leave the device: never route params, patient IDs or titles.
export function screenForRoute(segments: readonly string[], tab: VideoTab): string | null {
    const parts = segments.filter(part => !part.startsWith('(') && part !== 'index');
    const first = parts[0];
    if (!first) return segments.includes('(tabs)') ? 'home' : null;
    if (first === 'video') return tab === 'saved' ? 'saved_videos' : tab;
    if (first === 'profile') return parts.length > 1 ? 'account_settings' : 'account';
    const routes: Record<string, string> = {
        'lich-hen': 'appointments', 'dat-lich': 'booking', payment: 'payments',
        loving: 'orthodontic_time', 'image-gallery': 'gallery', notification: 'notifications',
        branches: 'branches', 'kien-thuc': 'knowledge', 'chinh-nha': 'knowledge',
        'tin-tuc': 'news', 'gioi-thieu': 'referral', 'chinh-sach': 'policies',
        'loi-dan': 'instructions', 'hop-dong': 'contracts', chat: 'chat', camera: 'camera',
        'play-video': 'videos',
    };
    return routes[first] ?? null;
}

export function createScreenTracker({ send, now = Date.now, makeId }: {
    send: (token: string, events: ScreenEvent[], signal: AbortSignal) => Promise<unknown>;
    now?: () => number;
    makeId: () => string;
}) {
    let active = false;
    let token: string | null = null;
    let screen: string | null = null;
    let since = now();
    let queue: ScreenEvent[] = [];
    let pending: AbortController | null = null;
    const add = (visits: number, duration_ms: number) => {
        if (!screen || !token) return;
        if (queue.length >= 50) queue.shift();
        queue.push({ event_id: makeId(), screen, visits, duration_ms });
        while (queue.reduce((total, event) => total + event.duration_ms, 0) > 120000) queue.shift();
    };
    const accrue = () => {
        const time = now();
        // A suspended JS runtime must not count an unobserved long gap as usage.
        const elapsed = Math.max(0, time - since);
        if (active && elapsed > 0 && elapsed <= 60000) add(0, Math.floor(elapsed));
        since = time;
    };
    const flush = async () => {
        accrue();
        if (pending || !token || !queue.length) return;
        const events = queue;
        const owner = token;
        queue = [];
        const controller = new AbortController();
        pending = controller;
        try { await send(owner, events, controller.signal); } catch { /* Best effort; never replay offline visits. */ }
        finally { if (pending === controller) pending = null; }
    };
    const update = (nextScreen: string | null, nextActive: boolean, nextToken: string | null) => {
        if (token !== nextToken) {
            // Never attach buffered activity from a previous login to a new account.
            queue = [];
            pending?.abort();
            pending = null;
            token = nextToken;
            screen = null;
            since = now();
        }
        accrue();
        const entering = nextActive && !!nextScreen && (!active || screen !== nextScreen);
        screen = nextScreen;
        active = nextActive;
        if (entering) add(1, 0);
        if (!active) {
            // Do not retain a tail batch across a potentially long background suspension.
            if (pending) queue = [];
            else void flush();
        }
    };
    return { update, flush };
}
