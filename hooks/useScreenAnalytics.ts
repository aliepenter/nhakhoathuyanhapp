import { useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { useSegments } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import * as Application from 'expo-application';
import * as Updates from 'expo-updates';
import axios from 'axios';
import { SERVER_URI } from '@/utils/uri';
import { createScreenTracker, getVideoAnalyticsTab, subscribeVideoAnalyticsTab, screenForRoute, subscribeAnalyticsIdentity } from '@/lib/screenAnalytics';

export default function useScreenAnalytics() {
    const segments = useSegments();
    const tab = useSyncExternalStore(subscribeVideoAnalyticsTab, getVideoAnalyticsTab, getVideoAnalyticsTab);
    const screen = screenForRoute(segments, tab);
    const screenRef = useRef(screen);
    const syncRef = useRef<(() => void) | null>(null);
    screenRef.current = screen;
    useEffect(() => {
        if (Platform.OS !== 'android' && Platform.OS !== 'ios') return;
        let disposed = false;
        let revision = 0;
        let token: string | null = null;
        let paused = false;
        let active = AppState.currentState === 'active';
        let sequence = 0;
        // Collision-resistant batch IDs, not a device identifier; no new native dependency.
        const session = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
        const tracker = createScreenTracker({
            makeId: () => `${session}-${++sequence}`,
            send: (owner, events, signal) => axios.post(`${SERVER_URI}/app-activity/screens`, {
                platform: Platform.OS,
                app_version: Application.nativeApplicationVersion ?? 'unknown',
                is_development: __DEV__ || (!!Updates.channel && Updates.channel !== 'production'),
                events,
            }, { headers: { Authorization: `Bearer ${owner}` }, timeout: 5000, signal }),
        });
        const sync = async (flush = false) => {
            const current = ++revision;
            try {
                const nextToken = await SecureStore.getItemAsync('Dat.2624');
                if (disposed || paused || current !== revision) return;
                token = nextToken;
                tracker.update(screenRef.current, active, token);
                if (flush) await tracker.flush();
            } catch { /* Analytics must never interrupt navigation. */ }
        };
        syncRef.current = () => { void sync(); };
        const unsubscribeIdentity = subscribeAnalyticsIdentity(value => {
            paused = value;
            ++revision;
            if (paused) {
                token = null;
                tracker.update(null, false, null);
            } else void sync();
        });
        void sync();
        const listener = AppState.addEventListener('change', state => {
            active = state === 'active';
            ++revision;
            if (!active) tracker.update(screenRef.current, false, token);
            else void sync();
        });
        const timer = setInterval(() => { if (active) void sync(true); }, 30000);
        return () => {
            disposed = true; ++revision;
            clearInterval(timer); listener.remove(); unsubscribeIdentity(); syncRef.current = null;
            tracker.update(screenRef.current, false, token);
        };
    }, []);
    useEffect(() => { syncRef.current?.(); }, [screen]);
}
