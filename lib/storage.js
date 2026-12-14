/**
 * lib/storage.js
 * Multi-user storage manager with Supabase database synchronization and safe localStorage caching.
 * Isolates data (chat history, quiz history, settings) per authenticated user.
 */

import { supabase, isSupabaseConfigured } from './supabaseClient';

const isBrowser = () => typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';

// Safe localStorage access
export function getItem(key, defaultValue = null) {
  if (!isBrowser()) return defaultValue;
  try {
    const item = window.localStorage.getItem(key);
    return item ? JSON.parse(item) : defaultValue;
  } catch (error) {
    console.warn(`[storage] Error reading key "${key}":`, error);
    return defaultValue;
  }
}

export function setItem(key, value) {
  if (!isBrowser()) return false;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.warn(`[storage] Error writing key "${key}":`, error);
    return false;
  }
}

export function removeItem(key) {
  if (!isBrowser()) return false;
  try {
    window.localStorage.removeItem(key);
    return true;
  } catch (error) {
    console.warn(`[storage] Error removing key "${key}":`, error);
    return false;
  }
}

// Active user session ID cache in browser
let cachedUserId = null;

export function setActiveUserId(userId) {
  cachedUserId = userId || null;
}

export function getActiveUserId() {
  return cachedUserId;
}

// Helper to get scoped keys per user
export function getUserStorageKey(type, userId = null) {
  const uid = userId || cachedUserId || 'guest';
  return `vidya_mitra_${uid}_${type}`;
}

// Settings Defaults & Helpers
export const DEFAULT_SETTINGS = {
  language: 'gu', // 'gu' | 'hi' | 'en'
  subject: 'DBMS', // 'DBMS' | 'Operating Systems' | 'Computer Networks' | 'Python' | 'DSA' | 'Web Development' | 'Other'
  difficulty: 'Beginner', // 'Beginner' | 'Intermediate' | 'Advanced'
  theme: 'light', // 'light' | 'dark'
};

export function getStoredSettings(userId = null) {
  const key = getUserStorageKey('settings', userId);
  const stored = getItem(key, null);
  if (!stored) return DEFAULT_SETTINGS;
  return { ...DEFAULT_SETTINGS, ...stored };
}

export function saveStoredSettings(settings, userId = null) {
  const key = getUserStorageKey('settings', userId);
  const ok = setItem(key, settings);

  const uid = userId || cachedUserId;
  if (uid && isSupabaseConfigured) {
    supabase
      .from('user_settings')
      .upsert({
        user_id: uid,
        language: settings.language,
        subject: settings.subject,
        difficulty: settings.difficulty,
        theme: settings.theme,
        updated_at: new Date().toISOString(),
      })
      .then(({ error }) => {
        if (error) console.warn('[storage] Error syncing settings to Supabase:', error);
      });
  }
  return ok;
}

export async function fetchRemoteUserSettings(userId) {
  if (!userId || !isSupabaseConfigured) return getStoredSettings(userId);
  try {
    const { data, error } = await supabase
      .from('user_settings')
      .select('*')
      .eq('user_id', userId)
      .single();

    if (!error && data) {
      const merged = {
        language: data.language || DEFAULT_SETTINGS.language,
        subject: data.subject || DEFAULT_SETTINGS.subject,
        difficulty: data.difficulty || DEFAULT_SETTINGS.difficulty,
        theme: data.theme || DEFAULT_SETTINGS.theme,
      };
      saveStoredSettings(merged, userId);
      return merged;
    }
  } catch (err) {
    console.warn('[storage] Error fetching remote settings:', err);
  }
  return getStoredSettings(userId);
}

// ==============================================================================
// Chat History Helpers (persists conversations isolated per user)
// ==============================================================================

export function getStoredChatHistory(userId = null) {
  const key = getUserStorageKey('chat_history', userId);
  return getItem(key, []);
}

export function saveStoredChatHistory(history, userId = null) {
  const key = getUserStorageKey('chat_history', userId);
  const capped = Array.isArray(history) ? history.slice(-50) : [];
  return setItem(key, capped);
}

export async function syncChatMessageToSupabase(userId, message, language = 'gu', subject = 'DBMS') {
  if (!userId || !isSupabaseConfigured) return;
  try {
    await supabase.from('chat_history').insert({
      user_id: userId,
      role: message.role,
      content: message.content,
      language,
      subject,
    });
  } catch (err) {
    console.warn('[storage] Error inserting chat message to Supabase:', err);
  }
}

export async function fetchRemoteChatHistory(userId) {
  if (!userId || !isSupabaseConfigured) return getStoredChatHistory(userId);
  try {
    const { data, error } = await supabase
      .from('chat_history')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true })
      .limit(50);

    if (!error && Array.isArray(data)) {
      const formatted = data.map((d) => ({
        role: d.role,
        content: d.content,
      }));
      saveStoredChatHistory(formatted, userId);
      return formatted;
    }
  } catch (err) {
    console.warn('[storage] Error loading remote chat history:', err);
  }
  return getStoredChatHistory(userId);
}

export async function clearStoredChatHistory(userId = null) {
  const key = getUserStorageKey('chat_history', userId);
  removeItem(key);

  const uid = userId || cachedUserId;
  if (uid && isSupabaseConfigured) {
    try {
      await supabase.from('chat_history').delete().eq('user_id', uid);
    } catch (err) {
      console.warn('[storage] Error clearing remote chat history:', err);
    }
  }
  return true;
}

// ==============================================================================
// Quiz History Helpers (persists quiz attempts per user)
// ==============================================================================

export function getStoredQuizHistory(userId = null) {
  const key = getUserStorageKey('quiz_history', userId);
  return getItem(key, []);
}

export async function saveStoredQuizAttempt(attempt, userId = null) {
  const key = getUserStorageKey('quiz_history', userId);
  const current = getStoredQuizHistory(userId);
  const updated = [attempt, ...current].slice(0, 100);
  setItem(key, updated);

  const uid = userId || cachedUserId;
  if (uid && isSupabaseConfigured) {
    try {
      await supabase.from('quiz_history').insert({
        user_id: uid,
        subject: attempt.subject || 'General',
        topic: attempt.topic || 'General',
        language: attempt.language || 'gu',
        score: attempt.score,
        total: attempt.total,
        percentage: attempt.percentage,
        date: attempt.date || new Date().toISOString(),
      });
    } catch (err) {
      console.warn('[storage] Error syncing quiz attempt to Supabase:', err);
    }
  }
  return updated;
}

export async function fetchRemoteQuizHistory(userId) {
  if (!userId || !isSupabaseConfigured) return getStoredQuizHistory(userId);
  try {
    const { data, error } = await supabase
      .from('quiz_history')
      .select('*')
      .eq('user_id', userId)
      .order('date', { ascending: false })
      .limit(100);

    if (!error && Array.isArray(data)) {
      const formatted = data.map((d) => ({
        id: d.id,
        subject: d.subject,
        topic: d.topic,
        language: d.language,
        score: d.score,
        total: d.total,
        percentage: d.percentage,
        date: d.date || d.created_at,
      }));
      const key = getUserStorageKey('quiz_history', userId);
      setItem(key, formatted);
      return formatted;
    }
  } catch (err) {
    console.warn('[storage] Error loading remote quiz history:', err);
  }
  return getStoredQuizHistory(userId);
}

export async function clearStoredQuizHistory(userId = null) {
  const key = getUserStorageKey('quiz_history', userId);
  removeItem(key);

  const uid = userId || cachedUserId;
  if (uid && isSupabaseConfigured) {
    try {
      await supabase.from('quiz_history').delete().eq('user_id', uid);
    } catch (err) {
      console.warn('[storage] Error clearing remote quiz history:', err);
    }
  }
  return true;
}

// ==============================================================================
// Study Activity, Daily Streak & Weak-Topic Insights Helpers
// ==============================================================================

export function getLocalDateKey(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return null;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getStoredStudyActivity(userId = null) {
  const key = getUserStorageKey('study_activity', userId);
  const data = getItem(key, {});
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
}

export function recordStudyActivity(type = 'study', userId = null) {
  if (!isBrowser()) return null;
  const dateKey = getLocalDateKey(new Date());
  if (!dateKey) return null;

  const key = getUserStorageKey('study_activity', userId);
  const current = getStoredStudyActivity(userId);
  const existing = current[dateKey] || {
    quizzes: 0,
    doubts: 0,
    summaries: 0,
    flashcards: 0,
    tasks: 0,
    total: 0,
  };

  const validTypes = ['quizzes', 'doubts', 'summaries', 'flashcards', 'tasks'];
  const bucket = validTypes.includes(type) ? type : 'tasks';

  const updated = {
    ...current,
    [dateKey]: {
      ...existing,
      [bucket]: (existing[bucket] || 0) + 1,
      total: (existing.total || 0) + 1,
    },
  };

  // Prune to most recent 120 active days
  const sortedKeys = Object.keys(updated).sort().slice(-120);
  const pruned = {};
  for (const k of sortedKeys) {
    pruned[k] = updated[k];
  }

  setItem(key, pruned);
  return pruned;
}

export function computeStudyStreak(quizHistory = [], activityMap = {}) {
  const countsByDate = {};

  if (activityMap && typeof activityMap === 'object') {
    for (const [dateKey, info] of Object.entries(activityMap)) {
      if (info && info.total > 0) {
        countsByDate[dateKey] = (countsByDate[dateKey] || 0) + info.total;
      }
    }
  }

  if (Array.isArray(quizHistory)) {
    for (const q of quizHistory) {
      const dateKey = getLocalDateKey(q.date);
      if (dateKey && !countsByDate[dateKey]) {
        countsByDate[dateKey] = 1;
      }
    }
  }

  const activeDates = Object.keys(countsByDate).sort();
  const activeSet = new Set(activeDates);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayKey = getLocalDateKey(today);

  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayKey = getLocalDateKey(yesterday);

  const studiedToday = activeSet.has(todayKey);

  // Compute current streak (ending today, or yesterday if not studied yet today)
  let currentStreak = 0;
  let cursor = new Date(today);
  if (!studiedToday && activeSet.has(yesterdayKey)) {
    cursor = new Date(yesterday);
  }
  if (studiedToday || activeSet.has(yesterdayKey)) {
    while (activeSet.has(getLocalDateKey(cursor))) {
      currentStreak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
  }

  // Compute longest streak across all recorded dates
  let longestStreak = 0;
  let running = 0;
  let prevTime = null;
  for (const dk of activeDates) {
    const [y, m, d] = dk.split('-').map(Number);
    const dt = new Date(y, m - 1, d).getTime();
    if (prevTime !== null && Math.round((dt - prevTime) / 86400000) === 1) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > longestStreak) longestStreak = running;
    prevTime = dt;
  }

  // Build 14-day activity strip (oldest -> today)
  const recentDays = [];
  for (let offset = 13; offset >= 0; offset--) {
    const dt = new Date(today);
    dt.setDate(dt.getDate() - offset);
    const dk = getLocalDateKey(dt);
    recentDays.push({
      dateKey: dk,
      shortDay: dt.toLocaleDateString([], { weekday: 'narrow' }),
      label: dt.toLocaleDateString([], { month: 'short', day: 'numeric' }),
      count: countsByDate[dk] || 0,
      isToday: offset === 0,
    });
  }

  return {
    currentStreak,
    longestStreak,
    studiedToday,
    totalActiveDays: activeDates.length,
    recentDays,
  };
}

export function computeWeakTopicInsights(quizHistory = []) {
  if (!Array.isArray(quizHistory) || quizHistory.length === 0) {
    return {
      weakTopics: [],
      strongTopics: [],
      weakSubjects: [],
      subjectBreakdown: [],
    };
  }

  const bySubject = {};
  const byTopic = {};

  for (const item of quizHistory) {
    const subject = item.subject || 'Other';
    const topic = (item.topic || 'General').trim();
    const pct = typeof item.percentage === 'number'
      ? item.percentage
      : item.total > 0
      ? Math.round(((item.score || 0) / item.total) * 100)
      : 0;

    if (!bySubject[subject]) {
      bySubject[subject] = { subject, sumPct: 0, attempts: 0 };
    }
    bySubject[subject].sumPct += pct;
    bySubject[subject].attempts += 1;

    const topicKey = `${subject}::${topic.toLowerCase()}`;
    if (!byTopic[topicKey]) {
      byTopic[topicKey] = {
        subject,
        topic,
        sumPct: 0,
        attempts: 0,
        lastDate: item.date,
      };
    }
    byTopic[topicKey].sumPct += pct;
    byTopic[topicKey].attempts += 1;
    if (item.date && (!byTopic[topicKey].lastDate || new Date(item.date) > new Date(byTopic[topicKey].lastDate))) {
      byTopic[topicKey].lastDate = item.date;
    }
  }

  const subjectBreakdown = Object.values(bySubject)
    .map((s) => {
      const avg = Math.round(s.sumPct / s.attempts);
      return {
        subject: s.subject,
        avgPercentage: avg,
        attempts: s.attempts,
        status: avg >= 80 ? 'Mastered' : avg >= 60 ? 'Developing' : 'Needs Focus',
      };
    })
    .sort((a, b) => a.avgPercentage - b.avgPercentage);

  const weakSubjects = subjectBreakdown.filter((s) => s.avgPercentage < 70);

  const topicStats = Object.values(byTopic).map((t) => ({
    subject: t.subject,
    topic: t.topic,
    avgPercentage: Math.round(t.sumPct / t.attempts),
    attempts: t.attempts,
    lastDate: t.lastDate,
  }));

  const weakTopics = topicStats
    .filter((t) => t.avgPercentage < 75)
    .sort((a, b) => a.avgPercentage - b.avgPercentage);

  const strongTopics = topicStats
    .filter((t) => t.avgPercentage >= 80)
    .sort((a, b) => b.avgPercentage - a.avgPercentage);

  return {
    weakTopics,
    strongTopics,
    weakSubjects,
    subjectBreakdown,
  };
}

// ==============================================================================
// Study Plans & Exam Countdown Helpers (per-user isolated storage)
// ==============================================================================

export function getStoredStudyPlans(userId = null) {
  const key = getUserStorageKey('study_plans', userId);
  const data = getItem(key, []);
  return Array.isArray(data) ? data : [];
}

export function saveStoredStudyPlans(plans, userId = null) {
  const key = getUserStorageKey('study_plans', userId);
  const normalized = Array.isArray(plans) ? plans.slice(0, 20) : [];
  return setItem(key, normalized);
}
