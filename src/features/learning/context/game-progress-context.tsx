import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { clearCache, progressApi, readCache, writeCache, type ApiProgressTrack } from '@/shared/api';
import { useUser } from '@/features/auth/context/user-context';
import { useClass } from '@/features/teacher/context/class-context';
import { useStudentResults } from '@/features/results/context/student-results-context';
import { useClassContent } from './class-content-context';
import {
  activitiesInLevel,
  applyAttemptToTrack,
  isLocalTrack,
  parseSlotMarker,
  slotMarker,
  type LevelSizes,
  type LocalTrack,
} from '../lib/attempt-rules';
import { LEVELS_PER_TYPE } from '@/features/results/lib/game-limits';
import { levelSize } from '@/features/results/lib/quiz-sizes';

/**
 * Unlock state, now owned by the server.
 *
 * The unlock rule — all of a level's activities (6, or a quiz level's N with
 * custom questions), passed or out of attempts, open the next, capped at 5 —
 * lives in juanwise-be `progress-rules.ts`, so it cannot be tampered with
 * client-side, and progress survives a reinstall or a change of device.
 *
 * Reads stay synchronous against a local mirror of the fetched tracks: the
 * Level Map and Activity List render straight from it, exactly as they did when
 * this was in-memory React state. Slots are kept as the server's
 * `"{level}_{activityNum}"` markers.
 */
// `v2`: tracks cached under the old key held `(level - 1) * 6 + n` ids, which
// collide once a level has a 7th question. They are never read back; the
// server's tracks replace them on the first refresh.
const PROGRESS_CACHE_KEY = 'progress-v2';
const LEGACY_PROGRESS_CACHE_KEY = 'progress';

type TrackKey = string; // `${category}_${activityType}`

type TrackMap = Record<TrackKey, LocalTrack>;

const makeKey = (category: string, activityType: string): TrackKey => `${category}_${activityType}`;

const markers = (list: string[] | undefined) => (list ?? []).filter((m) => parseSlotMarker(m) !== null);

function toLocal(tracks: ApiProgressTrack[]): TrackMap {
  const out: TrackMap = {};
  for (const track of tracks) {
    const attempts: Record<string, number> = {};
    for (const [slot, used] of Object.entries(track.attempts ?? {})) {
      if (parseSlotMarker(slot)) attempts[slot] = used;
    }
    out[makeKey(track.category, track.activityType)] = {
      unlockedLevel: track.unlockedLevel,
      completed: markers(track.completedActivities),
      failed: markers(track.failedActivities),
      exhausted: markers(track.exhaustedActivities),
      attempts,
    };
  }
  return out;
}

/** A cached map, keeping only tracks in the current shape. */
function fromCache(cached: unknown): TrackMap | null {
  if (!cached || typeof cached !== 'object') return null;
  const out: TrackMap = {};
  for (const [key, track] of Object.entries(cached)) {
    if (isLocalTrack(track)) out[key] = track;
  }
  return out;
}

const EMPTY_TRACK: LocalTrack = { unlockedLevel: 1, completed: [], failed: [], exhausted: [], attempts: {} };

type GameProgressContextType = {
  ready: boolean;
  /** Completed activity numbers (1..N) within `level`. */
  getProgress: (categoryKey: string, activityType: string, level: number) => number[];
  /** Attempted-but-not-yet-passed activity numbers within `level` — the red cards. */
  getFailed: (categoryKey: string, activityType: string, level: number) => number[];
  /** Out-of-attempts activity numbers within `level` — locked cards that still count toward the level. */
  getExhausted: (categoryKey: string, activityType: string, level: number) => number[];
  /** Attempts already used on one activity (0-3). */
  getAttemptsUsed: (categoryKey: string, activityType: string, level: number, activityNum: number) => number;
  isLevelUnlocked: (categoryKey: string, activityType: string, level: number) => boolean;
  unlockedLevel: (categoryKey: string, activityType: string) => number;
  /** Applies a finished attempt locally, then reconciles with the server in the background. */
  recordOutcome: (
    categoryKey: string,
    activityType: string,
    level: number,
    activityNum: number,
    passed: boolean,
    attemptSeq: number,
    options?: { queued?: boolean },
  ) => void;
  refresh: () => Promise<void>;
};

const GameProgressContext = createContext<GameProgressContextType | undefined>(undefined);

export function GameProgressProvider({ children }: { children: React.ReactNode }) {
  const { signedIn, ready: userReady, uid } = useUser();
  const { classId } = useClass();
  const { quizSizes } = useClassContent();
  const [tracks, setTracks] = useState<TrackMap>({});
  const [ready, setReady] = useState(false);
  const mounted = useRef(true);

  useEffect(() => () => { mounted.current = false; }, []);

  const refresh = useCallback(async () => {
    if (!signedIn) {
      setTracks({});
      return;
    }
    try {
      const { tracks: apiTracks } = await progressApi.get(undefined, classId ?? undefined);
      if (!mounted.current) return;
      const local = toLocal(apiTracks);
      setTracks(local);
      writeCache(`${PROGRESS_CACHE_KEY}:${uid}`, local);
    } catch (e) {
      // Keep the cached tracks on screen; a wrong "locked" beats a crash.
      console.warn('progress: refresh failed', e);
    }
  }, [signedIn, uid, classId]);

  useEffect(() => {
    if (!userReady) return;

    (async () => {
      if (!signedIn) {
        setTracks({});
        setReady(true);
        return;
      }
      clearCache(`${LEGACY_PROGRESS_CACHE_KEY}:${uid}`);
      const cached = fromCache(await readCache<unknown>(`${PROGRESS_CACHE_KEY}:${uid}`));
      if (cached && mounted.current) setTracks(cached);
      await refresh();
      if (mounted.current) setReady(true);
    })();
  }, [userReady, signedIn, uid, refresh]);

  // Queued offline attempts reached the server (or were refused) and nothing is
  // still queued, so server progress is now complete — adopt it. Skipped while
  // anything is queued, since that refresh would wipe the optimistic attempts.
  const { outboxSettledVersion } = useStudentResults();
  useEffect(() => {
    if (outboxSettledVersion) void refresh();
  }, [outboxSettledVersion, refresh]);

  const trackFor = useCallback(
    (categoryKey: string, activityType: string) => tracks[makeKey(categoryKey, activityType)] ?? EMPTY_TRACK,
    [tracks],
  );

  const getProgress: GameProgressContextType['getProgress'] = useCallback(
    (categoryKey, activityType, level) => activitiesInLevel(trackFor(categoryKey, activityType).completed, level),
    [trackFor],
  );

  const getFailed: GameProgressContextType['getFailed'] = useCallback(
    (categoryKey, activityType, level) => activitiesInLevel(trackFor(categoryKey, activityType).failed, level),
    [trackFor],
  );

  const unlockedLevel: GameProgressContextType['unlockedLevel'] = useCallback(
    (categoryKey, activityType) => trackFor(categoryKey, activityType).unlockedLevel,
    [trackFor],
  );

  const isLevelUnlocked: GameProgressContextType['isLevelUnlocked'] = useCallback(
    (categoryKey, activityType, level) => level <= 1 || level <= trackFor(categoryKey, activityType).unlockedLevel,
    [trackFor],
  );

  const getExhausted: GameProgressContextType['getExhausted'] = useCallback(
    (categoryKey, activityType, level) => activitiesInLevel(trackFor(categoryKey, activityType).exhausted, level),
    [trackFor],
  );

  const getAttemptsUsed: GameProgressContextType['getAttemptsUsed'] = useCallback(
    (categoryKey, activityType, level, activityNum) =>
      trackFor(categoryKey, activityType).attempts[slotMarker(level, activityNum)] ?? 0,
    [trackFor],
  );

  /**
   * `POST /results` already advanced progress on the server, so this only
   * mirrors the rule locally for an instant Activity List, then refreshes.
   */
  const recordOutcome: GameProgressContextType['recordOutcome'] = useCallback(
    (categoryKey, activityType, level, activityNum, passed, attemptSeq, options) => {
      const key = makeKey(categoryKey, activityType);
      const sizes: Record<number, number> = {};
      for (let lvl = 1; lvl <= LEVELS_PER_TYPE; lvl += 1) {
        sizes[lvl] = levelSize(activityType, quizSizes, categoryKey, lvl);
      }
      const levelSizes: LevelSizes = sizes;
      setTracks((prev) => {
        const next = {
          ...prev,
          [key]: applyAttemptToTrack(prev[key] ?? EMPTY_TRACK, level, activityNum, passed, attemptSeq, levelSizes),
        };
        writeCache(`${PROGRESS_CACHE_KEY}:${uid}`, next);
        return next;
      });
      // A queued attempt is not on the server yet; a refresh that beat the
      // outbox would replace the optimistic track with state missing it.
      if (!options?.queued) void refresh();
    },
    [uid, refresh, quizSizes],
  );

  const value = useMemo<GameProgressContextType>(
    () => ({
      ready,
      getProgress,
      getFailed,
      isLevelUnlocked,
      getExhausted,
      getAttemptsUsed,
      unlockedLevel,
      recordOutcome,
      refresh,
    }),
    [ready, getProgress, getFailed, getExhausted, getAttemptsUsed, isLevelUnlocked, unlockedLevel, recordOutcome, refresh],
  );

  return <GameProgressContext.Provider value={value}>{children}</GameProgressContext.Provider>;
}

export function useGameProgress() {
  const context = useContext(GameProgressContext);
  if (!context) throw new Error('useGameProgress must be used within GameProgressProvider');
  return context;
}
