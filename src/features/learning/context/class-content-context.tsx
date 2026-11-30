// src/features/learning/context/class-content-context.tsx
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  classesApi,
  contentApi,
  errorMessage,
  readCache,
  writeCache,
  type ApiJigsawPieceCount,
} from '@/shared/api';
import { getQuizQuestion, QuizQuestion } from '@/shared/content/quiz-content';
import categoryContent from '@/shared/content/category-content';
import { useClass } from '@/features/teacher/context/class-context';
import { useUser } from '@/features/auth/context/user-context';
import {
  resolveEffectiveCategoryContent,
  resolveEffectiveQuestion,
  resolveJigsawPieceCount,
  slotId,
  type CategoryOverrides,
  type EffectiveCategoryContent,
  type QuestionOverrides,
} from '@/features/admin/lib/content-resolution';
import { localizeQuestion } from '@/shared/content/localize-question';
import { useLanguage } from '@/shared/i18n/language-context';
import { NO_EXTRAS, levelSize, quizSize, sizesFromQuestions, type QuizSizes } from '@/features/results/lib/quiz-sizes';

/**
 * Student-facing content, resolved through the class the student joined —
 * `GET /classes/:id/content/categories` and `.../questions` resolve the
 * class's assigned pack server-side (falling back to the system pack when
 * none is assigned), so this context never addresses a pack directly.
 *
 * `showMiniLesson` is a documented exception: the backend has no class- or
 * pack-scoped read surface for it yet (see the design spec's "known
 * limitations"), so it still reads the old unscoped `/content/settings`
 * shim — the same toggle every student has always shared, regardless of
 * which pack their class actually plays.
 */
const QUESTIONS_CACHE_KEY = 'class-content-questions';
const CATEGORIES_CACHE_KEY = 'class-content-categories';
const SETTINGS_CACHE_KEY = 'class-content-mini-lesson';

type ClassContentContextType = {
  ready: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  showMiniLesson: boolean;
  getEffectiveQuestion: (category: string, level: number, activityNum: number) => QuizQuestion;
  getEffectiveCategoryContent: (category: string, level?: number, activityNum?: number) => EffectiveCategoryContent;
  getJigsawPieceCount: (category: string, level: number, activityNum: number) => ApiJigsawPieceCount;
  /**
   * How many questions each quiz level of the class's pack has: 6, or up to
   * 10 with custom questions. Read from the questions list itself — a level's
   * size is how many questions it returned. Jigsaw levels are always 6.
   */
  quizSizes: QuizSizes;
  getQuizLevelSize: (category: string, level: number) => number;
};

const ClassContentContext = createContext<ClassContentContextType | undefined>(undefined);

export function ClassContentProvider({ children }: { children: React.ReactNode }) {
  const { t, language } = useLanguage();
  const { classId, currentClass, ready: classReady } = useClass();
  const { signedIn } = useUser();

  const [questions, setQuestions] = useState<QuestionOverrides>({});
  const [categories, setCategories] = useState<CategoryOverrides>({});
  const [showMiniLesson, setShowMiniLesson] = useState(true);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => () => { mounted.current = false; }, []);

  /**
   * With no class a student plays the system pack, and the server sizes their
   * quiz levels by its custom questions — so its questions are read too, or
   * the app would show 6 where the server waits for N before unlocking.
   */
  const refreshSystemQuestions = useCallback(async () => {
    setCategories({});
    if (!signedIn) {
      setQuestions({});
      return;
    }
    try {
      const questionList = await contentApi.systemQuestions();
      if (!mounted.current) return;
      const questionMap: QuestionOverrides = {};
      for (const q of questionList) questionMap[q.id] = q;
      setQuestions(questionMap);
      setError(null);
      writeCache(`${QUESTIONS_CACHE_KEY}:system`, questionMap);
    } catch (err) {
      if (!mounted.current) return;
      setError(errorMessage(err, t('contentLoadFailedMsg')));
    }
  }, [signedIn, t]);

  const refresh = useCallback(async () => {
    if (!classId) {
      await refreshSystemQuestions();
      return;
    }
    try {
      const [categoryList, questionList, settings] = await Promise.all([
        classesApi.categories(classId),
        classesApi.questions(classId),
        contentApi.settings(),
      ]);
      if (!mounted.current) return;

      const questionMap: QuestionOverrides = {};
      for (const q of questionList) questionMap[q.id] = q;
      const categoryMap: CategoryOverrides = {};
      for (const c of categoryList) categoryMap[c.key] = c;

      setQuestions(questionMap);
      setCategories(categoryMap);
      setShowMiniLesson(settings.showMiniLesson);
      setError(null);

      writeCache(`${QUESTIONS_CACHE_KEY}:${classId}`, questionMap);
      writeCache(`${CATEGORIES_CACHE_KEY}:${classId}`, categoryMap);
      writeCache(SETTINGS_CACHE_KEY, settings.showMiniLesson);
    } catch (err) {
      if (!mounted.current) return;
      setError(errorMessage(err, t('contentLoadFailedMsg')));
    }
  }, [classId, currentClass?.packId, t, refreshSystemQuestions]);

  useEffect(() => {
    if (!classReady) return;

    (async () => {
      if (!classId) {
        setCategories({});
        const cached = signedIn ? await readCache<QuestionOverrides>(`${QUESTIONS_CACHE_KEY}:system`) : null;
        if (mounted.current) setQuestions(cached ?? {});
        await refresh();
        if (mounted.current) setReady(true);
        return;
      }

      const [cachedQuestions, cachedCategories, cachedSetting] = await Promise.all([
        readCache<QuestionOverrides>(`${QUESTIONS_CACHE_KEY}:${classId}`),
        readCache<CategoryOverrides>(`${CATEGORIES_CACHE_KEY}:${classId}`),
        readCache<boolean>(SETTINGS_CACHE_KEY),
      ]);
      if (mounted.current) {
        if (cachedQuestions) setQuestions(cachedQuestions);
        if (cachedCategories) setCategories(cachedCategories);
        if (cachedSetting != null) setShowMiniLesson(cachedSetting);
      }

      await refresh();
      if (mounted.current) setReady(true);
    })();
  }, [classReady, classId, signedIn, refresh]);

  const getEffectiveQuestion: ClassContentContextType['getEffectiveQuestion'] = useCallback(
    (category, level, activityNum) => {
      const local = getQuizQuestion(category, level, activityNum);
      const api = questions[slotId(category, level, activityNum)];
      return localizeQuestion(resolveEffectiveQuestion(local, api), language);
    },
    [questions, language],
  );

  const getEffectiveCategoryContent: ClassContentContextType['getEffectiveCategoryContent'] = useCallback(
    (category, level, activityNum) => {
      const base = categoryContent[category] || categoryContent.history;
      return resolveEffectiveCategoryContent(base, categories[category], language, level, activityNum);
    },
    [categories, language],
  );

  const getJigsawPieceCount: ClassContentContextType['getJigsawPieceCount'] = useCallback(
    (category, level, activityNum) => resolveJigsawPieceCount(categories[category], level, activityNum),
    [categories],
  );

  const quizSizes = useMemo<QuizSizes>(() => {
    const list = Object.values(questions);
    return list.length ? sizesFromQuestions(list) : NO_EXTRAS;
  }, [questions]);

  const getQuizLevelSize: ClassContentContextType['getQuizLevelSize'] = useCallback(
    (category, level) => quizSize(quizSizes, category, level),
    [quizSizes],
  );

  const value = useMemo<ClassContentContextType>(
    () => ({
      ready,
      error,
      refresh,
      showMiniLesson,
      getEffectiveQuestion,
      getEffectiveCategoryContent,
      getJigsawPieceCount,
      quizSizes,
      getQuizLevelSize,
    }),
    [ready, error, refresh, showMiniLesson, getEffectiveQuestion, getEffectiveCategoryContent, getJigsawPieceCount, quizSizes, getQuizLevelSize],
  );

  return <ClassContentContext.Provider value={value}>{children}</ClassContentContext.Provider>;
}

export function useClassContent() {
  const context = useContext(ClassContentContext);
  if (!context) throw new Error('useClassContent must be used within ClassContentProvider');
  return context;
}

/**
 * How many activities one level has: a quiz level's N (6 plus its custom
 * questions), or 6 for a jigsaw level.
 */
export function useLevelSize(category: string, activityType: string, level: number): number {
  const { quizSizes } = useClassContent();
  return levelSize(activityType, quizSizes, category, level);
}
