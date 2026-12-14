'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import Script from 'next/script';
import SettingsBar from '@/components/SettingsBar';
import Loader from '@/components/Loader';
import Toast from '@/components/Toast';
import { useSettings, SUBJECTS } from '@/lib/settings-context';
import { useAuth } from '@/lib/auth-context';
import {
  getStoredStudyPlans,
  saveStoredStudyPlans,
  fetchRemoteQuizHistory,
  computeWeakTopicInsights,
  recordStudyActivity,
  getLocalDateKey,
} from '@/lib/storage';
import { processImageFile, extractTextFromPdf, MAX_UPLOAD_IMAGES } from '@/lib/file-utils';

const MAX_SYLLABUS_CHARS = 100000;

function getDefaultExamDate(daysAhead = 7) {
  const dt = new Date();
  dt.setDate(dt.getDate() + daysAhead);
  return getLocalDateKey(dt) || '';
}

function getDaysRemaining(examDateStr) {
  if (!examDateStr) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const examDt = new Date(`${examDateStr}T00:00:00`);
  if (Number.isNaN(examDt.getTime())) return null;
  return Math.ceil((examDt.getTime() - today.getTime()) / 86400000);
}

export default function PlannerPage() {
  const { user } = useAuth();
  const { settings, currentLangInfo } = useSettings();

  const [plans, setPlans] = useState([]);
  const [selectedPlanId, setSelectedPlanId] = useState(null);
  const [weakTopics, setWeakTopics] = useState([]);
  const [mounted, setMounted] = useState(false);

  // Form states
  const [examName, setExamName] = useState('');
  const [subject, setSubject] = useState(settings.subject || 'DBMS');
  const [examDate, setExamDate] = useState(() => getDefaultExamDate(7));
  const [dailyHours, setDailyHours] = useState(2);
  const [syllabus, setSyllabus] = useState('');
  const [syllabusImages, setSyllabusImages] = useState([]);
  const [extractingPdf, setExtractingPdf] = useState(false);
  const [processingImages, setProcessingImages] = useState(false);
  const [pdfPageCount, setPdfPageCount] = useState(null);
  const [pdfTruncated, setPdfTruncated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const pdfInputRef = useRef(null);
  const imageInputRef = useRef(null);

  const initPdfWorker = () => {
    if (typeof window !== 'undefined' && window.pdfjsLib) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }
  };

  useEffect(() => {
    initPdfWorker();
  }, []);

  useEffect(() => {
    setSubject(settings.subject || 'DBMS');
  }, [settings.subject]);

  useEffect(() => {
    let active = true;
    async function loadData() {
      const uid = user?.id || null;
      const savedPlans = getStoredStudyPlans(uid);
      const quizHistory = await fetchRemoteQuizHistory(uid);
      const insights = computeWeakTopicInsights(quizHistory);

      if (active) {
        setPlans(savedPlans);
        if (savedPlans.length > 0) {
          setSelectedPlanId((prev) =>
            prev && savedPlans.some((p) => p.id === prev) ? prev : savedPlans[0].id
          );
        } else {
          setSelectedPlanId(null);
        }
        setWeakTopics(insights.weakTopics || []);
        setMounted(true);
      }
    }
    loadData();
    return () => {
      active = false;
    };
  }, [user]);

  const handleLoadSampleSyllabus = () => {
    setExamName(`${subject} Mid-Sem Exam`);
    const samples = {
      DBMS: 'Unit 1: ER Model & Relational Algebra\nUnit 2: SQL Queries, Joins & Views\nUnit 3: Functional Dependencies & Normalization (1NF, 2NF, 3NF, BCNF)\nUnit 4: Transaction Management, ACID Properties & Two-Phase Locking\nUnit 5: B-Tree Indexing & Query Optimization',
      'Operating Systems':
        'Unit 1: Process States & Threads\nUnit 2: CPU Scheduling (FCFS, SJF, Round Robin)\nUnit 3: Process Synchronization, Mutex & Semaphores\nUnit 4: Deadlock Prevention & Banker Algorithm\nUnit 5: Virtual Memory, Paging & Page Replacement',
      'Computer Networks':
        'Unit 1: OSI & TCP/IP Reference Models\nUnit 2: Data Link Layer, Framing & Error Detection\nUnit 3: IP Addressing, Subnetting & Routing (RIP, OSPF)\nUnit 4: TCP 3-Way Handshake, Flow & Congestion Control\nUnit 5: DNS, HTTP/HTTPS & Application Protocols',
      DSA: 'Unit 1: Time & Space Complexity (Big-O)\nUnit 2: Arrays, Linked Lists, Stacks & Queues\nUnit 3: Binary Trees, BST & AVL Rotations\nUnit 4: Graphs (BFS, DFS, Dijkstra)\nUnit 5: Sorting Algorithms & Dynamic Programming',
      Python:
        'Unit 1: Data Types, Lists, Tuples, Sets & Dictionaries\nUnit 2: Functions, Lambdas & Decorators\nUnit 3: Object-Oriented Programming & Inheritance\nUnit 4: File Handling & Exception Handling\nUnit 5: Generators, Iterators & Modules',
      'Web Development':
        'Unit 1: Semantic HTML5 & Responsive CSS (Flexbox/Grid)\nUnit 2: Modern JavaScript, DOM & Event Loop\nUnit 3: Async/Await, Fetch & REST APIs\nUnit 4: React Components, Hooks & State Management\nUnit 5: Authentication, CORS & Deployment',
      Other: 'Unit 1: Core Fundamentals & Architecture\nUnit 2: Key Algorithms & Design Principles\nUnit 3: Practical Case Studies & Problem Solving\nUnit 4: Full Revision & Mock Questions',
    };
    setSyllabus(samples[subject] || samples.Other);
  };

  const handleImportWeakTopics = () => {
    if (weakTopics.length === 0) return;
    const formatted = weakTopics
      .map((w) => `${w.topic} (${w.subject} - ${w.avgPercentage}% avg)`)
      .join('\n');
    setSyllabus((prev) => (prev.trim() ? `${prev.trim()}\n${formatted}` : formatted));
  };

  const handlePdfUpload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setExtractingPdf(true);
    setError(null);
    setPdfTruncated(false);

    try {
      const { text, pageCount, truncated } = await extractTextFromPdf(file, MAX_SYLLABUS_CHARS);
      setPdfPageCount(pageCount);
      setPdfTruncated(truncated);
      setSyllabus(text);
    } catch (err) {
      console.error('[Planner PDF] Extraction error:', err);
      setError(err.message || 'Failed to extract text from the syllabus PDF.');
    } finally {
      setExtractingPdf(false);
      if (pdfInputRef.current) pdfInputRef.current.value = '';
    }
  };

  const addSyllabusImages = async (fileList) => {
    const files = Array.from(fileList || []).filter((f) => f && f.type.startsWith('image/'));
    if (files.length === 0) {
      setError('Please select valid image files (JPG, PNG, WEBP).');
      return;
    }

    const remainingSlots = MAX_UPLOAD_IMAGES - syllabusImages.length;
    if (remainingSlots <= 0) {
      setError(`Maximum ${MAX_UPLOAD_IMAGES} syllabus images allowed at once.`);
      return;
    }

    const filesToProcess = files.slice(0, remainingSlots);
    if (files.length > remainingSlots) {
      setError(`Only ${remainingSlots} more image(s) can be added (max ${MAX_UPLOAD_IMAGES}).`);
    } else {
      setError(null);
    }

    setProcessingImages(true);
    try {
      const processed = await Promise.all(filesToProcess.map((file) => processImageFile(file)));
      setSyllabusImages((prev) => [...prev, ...processed]);
    } catch (err) {
      console.error('[Planner Image] Processing error:', err);
      setError(err.message || 'Failed to process the selected syllabus image.');
    } finally {
      setProcessingImages(false);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  };

  const handleImageUpload = async (event) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    await addSyllabusImages(files);
  };

  const handleRemoveImage = (id) => {
    setSyllabusImages((prev) => prev.filter((img) => img.id !== id));
  };

  const handlePaste = async (event) => {
    const items = event.clipboardData?.items;
    if (!items) return;
    const pastedImages = [];
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) pastedImages.push(file);
      }
    }
    if (pastedImages.length > 0) {
      event.preventDefault();
      await addSyllabusImages(pastedImages);
    }
  };

  const handleGeneratePlan = async (e) => {
    e.preventDefault();
    const trimmedSyllabus = syllabus.trim();
    if (!trimmedSyllabus && syllabusImages.length === 0) {
      setError('Please enter your syllabus topics, upload a syllabus PDF, or attach a syllabus image.');
      return;
    }
    if (syllabusImages.length === 0 && trimmedSyllabus.length < 5) {
      setError('Please enter more syllabus details or click "Load Sample Syllabus".');
      return;
    }

    const daysLeft = getDaysRemaining(examDate);
    if (daysLeft === null || daysLeft < 0) {
      setError('Please select today or a future exam date.');
      return;
    }

    const effectiveDays = Math.max(1, daysLeft);

    setLoading(true);
    setError(null);

    try {
      const relevantWeak = weakTopics
        .filter((w) => w.subject === subject)
        .map((w) => w.topic);

      const res = await fetch('/api/planner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          examName: examName.trim() || `${subject} Exam`,
          subject,
          syllabus: trimmedSyllabus.slice(0, MAX_SYLLABUS_CHARS),
          images: syllabusImages.map(({ data, mimeType }) => ({ data, mimeType })),
          daysLeft: effectiveDays,
          dailyHours,
          weakTopics: relevantWeak,
          language: settings.language,
          difficulty: settings.difficulty,
        }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to generate study plan.');
      }

      const newPlanRecord = {
        id: `plan-${Date.now()}`,
        examName: examName.trim() || `${subject} Exam`,
        subject,
        examDate,
        dailyHours,
        syllabus: trimmedSyllabus,
        language: settings.language,
        createdAt: new Date().toISOString(),
        plan: data,
        completedTasks: {},
      };

      const updatedPlans = [newPlanRecord, ...plans];
      setPlans(updatedPlans);
      setSelectedPlanId(newPlanRecord.id);
      saveStoredStudyPlans(updatedPlans, user?.id || null);
      recordStudyActivity('tasks', user?.id || null);
    } catch (err) {
      console.error('[PlannerPage] Error:', err);
      setError(err.message || 'Something went wrong while generating your study plan.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleTask = (planId, dayNum, taskIdx) => {
    const taskKey = `${dayNum}-${taskIdx}`;
    let becameCompleted = false;

    const updated = plans.map((p) => {
      if (p.id !== planId) return p;
      const currentMap = p.completedTasks || {};
      const nextVal = !currentMap[taskKey];
      if (nextVal) becameCompleted = true;
      return {
        ...p,
        completedTasks: {
          ...currentMap,
          [taskKey]: nextVal,
        },
      };
    });

    setPlans(updated);
    saveStoredStudyPlans(updated, user?.id || null);
    if (becameCompleted) {
      recordStudyActivity('tasks', user?.id || null);
    }
  };

  const handleDeletePlan = (planId) => {
    const updated = plans.filter((p) => p.id !== planId);
    setPlans(updated);
    saveStoredStudyPlans(updated, user?.id || null);
    if (selectedPlanId === planId) {
      setSelectedPlanId(updated[0]?.id || null);
    }
  };

  const activePlan = plans.find((p) => p.id === selectedPlanId) || null;

  const getPlanProgress = (planRecord) => {
    const days = planRecord?.plan?.days || [];
    let totalTasks = 0;
    let doneTasks = 0;
    const completed = planRecord?.completedTasks || {};
    days.forEach((d) => {
      (d.tasks || []).forEach((_, idx) => {
        totalTasks += 1;
        if (completed[`${d.day}-${idx}`]) doneTasks += 1;
      });
    });
    const pct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;
    return { totalTasks, doneTasks, pct };
  };

  if (!mounted) return null;

  const todayMinDate = getLocalDateKey(new Date()) || undefined;

  return (
    <div className="flex flex-col min-h-[calc(100vh-4rem)]">
      <Script
        src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"
        strategy="afterInteractive"
        onLoad={initPdfWorker}
      />

      <SettingsBar />

      {error && <Toast message={error} type="error" onClose={() => setError(null)} />}

      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
              <span>Study Plan &amp; Exam Countdown</span>
              <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 font-semibold uppercase tracking-wider">
                {currentLangInfo.label}
              </span>
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Add upcoming exam dates and syllabus topics to get a day-by-day revision schedule with live countdowns and task tracking.
            </p>
          </div>
          <Link
            href="/progress"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors self-start"
          >
            <span>🔥 View Study Streak &amp; Insights →</span>
          </Link>
        </div>

        {/* Active Exam Countdown Strip */}
        {plans.length > 0 && (
          <div className="flex gap-3 overflow-x-auto pb-2">
            {plans.map((p) => {
              const daysLeft = getDaysRemaining(p.examDate);
              const { doneTasks, totalTasks } = getPlanProgress(p);
              const isSelected = p.id === selectedPlanId;

              let countdownText = '';
              let badgeColor = 'bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300';
              if (daysLeft === null) {
                countdownText = 'Scheduled';
              } else if (daysLeft < 0) {
                countdownText = 'Completed';
                badgeColor = 'bg-slate-100 dark:bg-slate-800 text-slate-500';
              } else if (daysLeft === 0) {
                countdownText = 'Exam Today!';
                badgeColor = 'bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300';
              } else if (daysLeft <= 3) {
                countdownText = `${daysLeft}d left`;
                badgeColor = 'bg-amber-100 dark:bg-amber-950/80 text-amber-700 dark:text-amber-300';
              } else {
                countdownText = `${daysLeft} days left`;
              }

              return (
                <div
                  key={p.id}
                  onClick={() => setSelectedPlanId(p.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setSelectedPlanId(p.id);
                  }}
                  className={`min-w-[230px] max-w-[270px] p-4 rounded-2xl border cursor-pointer transition-all flex-shrink-0 ${
                    isSelected
                      ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-400 dark:border-indigo-600 shadow-sm'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${badgeColor}`}>
                      ⏳ {countdownText}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeletePlan(p.id);
                      }}
                      aria-label={`Delete ${p.examName}`}
                      className="text-slate-400 hover:text-rose-500 text-sm leading-none px-1"
                    >
                      ×
                    </button>
                  </div>
                  <h3 className="mt-2 font-bold text-sm text-slate-900 dark:text-white truncate">
                    {p.examName}
                  </h3>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{p.subject}</span>
                    <span>
                      {doneTasks}/{totalTasks} tasks
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Two-Column Builder + Schedule */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Create Exam Plan Form */}
          <form
            onSubmit={handleGeneratePlan}
            className="lg:col-span-5 p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                New Exam Countdown
              </span>
              <button
                type="button"
                onClick={handleLoadSampleSyllabus}
                className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline font-medium"
              >
                Load Sample Syllabus
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Exam Name
              </label>
              <input
                type="text"
                value={examName}
                onChange={(e) => setExamName(e.target.value)}
                placeholder={`e.g. GTU ${subject} Mid-Sem`}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Subject
                </label>
                <select
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {SUBJECTS.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Exam Date
                </label>
                <input
                  type="date"
                  min={todayMinDate}
                  value={examDate}
                  onChange={(e) => setExamDate(e.target.value)}
                  required
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Daily Study Time
              </label>
              <div className="grid grid-cols-4 gap-2">
                {[1, 2, 3, 4].map((hrs) => (
                  <button
                    key={hrs}
                    type="button"
                    onClick={() => setDailyHours(hrs)}
                    className={`py-2 rounded-xl text-xs font-semibold border transition-all ${
                      dailyHours === hrs
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-indigo-400'
                    }`}
                  >
                    {hrs} {hrs === 1 ? 'hr/day' : 'hrs/day'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Syllabus (Text, PDF, or Photo/Image)
                </label>
                <div className="flex items-center gap-2">
                  {weakTopics.length > 0 && (
                    <button
                      type="button"
                      onClick={handleImportWeakTopics}
                      className="text-[11px] text-rose-600 dark:text-rose-400 hover:underline font-semibold"
                    >
                      + Weak Topics ({weakTopics.length})
                    </button>
                  )}
                  {(syllabus || syllabusImages.length > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSyllabus('');
                        setSyllabusImages([]);
                        setPdfPageCount(null);
                        setPdfTruncated(false);
                      }}
                      className="text-[11px] text-slate-400 hover:text-rose-500 font-medium"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* PDF & Image Upload Boxes */}
              <div className="grid grid-cols-2 gap-2.5 mb-3">
                <div className="relative border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-3 text-center hover:border-indigo-500 dark:hover:border-indigo-400 transition-colors bg-slate-50/50 dark:bg-slate-950/40">
                  <input
                    ref={pdfInputRef}
                    type="file"
                    accept="application/pdf"
                    onChange={handlePdfUpload}
                    disabled={extractingPdf || loading}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
                    id="planner-pdf-input"
                  />
                  <div className="flex flex-col items-center justify-center space-y-0.5">
                    <svg className="w-5 h-5 text-indigo-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                    </svg>
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      {extractingPdf ? 'Reading PDF...' : 'Syllabus PDF'}
                    </p>
                    <p className="text-[10px] text-slate-400">Up to 100k chars</p>
                  </div>
                </div>

                <div className="relative border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-3 text-center hover:border-violet-500 dark:hover:border-violet-400 transition-colors bg-slate-50/50 dark:bg-slate-950/40">
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleImageUpload}
                    disabled={processingImages || loading || syllabusImages.length >= MAX_UPLOAD_IMAGES}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
                    id="planner-image-input"
                  />
                  <div className="flex flex-col items-center justify-center space-y-0.5">
                    <svg className="w-5 h-5 text-violet-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                    </svg>
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      {processingImages ? 'Processing...' : 'Syllabus Photo'}
                    </p>
                    <p className="text-[10px] text-slate-400">Up to {MAX_UPLOAD_IMAGES} images</p>
                  </div>
                </div>
              </div>

              {pdfPageCount && (
                <div className="mb-2 text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1 font-medium">
                  <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                  <span>
                    Extracted from {pdfPageCount} PDF page{pdfPageCount === 1 ? '' : 's'}
                    {pdfTruncated ? ` (capped at ${MAX_SYLLABUS_CHARS.toLocaleString()} chars)` : ''}
                  </span>
                </div>
              )}

              {syllabusImages.length > 0 && (
                <div className="mb-3 grid grid-cols-3 gap-2">
                  {syllabusImages.map((img) => (
                    <div
                      key={img.id}
                      className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800"
                    >
                      <img src={img.previewUrl} alt={img.name} className="w-full h-16 object-cover" />
                      <button
                        type="button"
                        onClick={() => handleRemoveImage(img.id)}
                        disabled={loading}
                        aria-label={`Remove ${img.name}`}
                        className="absolute top-1 right-1 w-5 h-5 rounded-full bg-slate-900/75 hover:bg-rose-600 text-white flex items-center justify-center text-xs transition-colors"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <textarea
                rows={5}
                value={syllabus}
                onChange={(e) => setSyllabus(e.target.value.slice(0, MAX_SYLLABUS_CHARS))}
                onPaste={handlePaste}
                disabled={loading || extractingPdf}
                placeholder="Paste your exam units, topics, or paste a syllabus screenshot (Ctrl+V) here..."
                className="w-full p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 leading-relaxed"
              />
            </div>

            <button
              type="submit"
              disabled={loading || extractingPdf || processingImages || (!syllabus.trim() && syllabusImages.length === 0)}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-semibold shadow-md shadow-indigo-500/20 disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2"
            >
              {loading ? (
                <span>Generating Study Plan...</span>
              ) : (
                <>
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <span>Generate Plan in {currentLangInfo.label}</span>
                </>
              )}
            </button>
          </form>

          {/* Right Column: Active Study Plan & Checklist */}
          <div className="lg:col-span-7 p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm min-h-[480px]">
            {loading ? (
              <Loader message={`તમારો અભ્યાસ પ્લાન તૈયાર થઈ રહ્યો છે (${currentLangInfo.label})...`} />
            ) : activePlan ? (
              <div className="space-y-5">
                {/* Plan Header */}
                {(() => {
                  const daysLeft = getDaysRemaining(activePlan.examDate);
                  const { doneTasks, totalTasks, pct } = getPlanProgress(activePlan);
                  return (
                    <div className="pb-4 border-b border-slate-100 dark:border-slate-800 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300">
                              {activePlan.subject}
                            </span>
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              Exam Date: {new Date(`${activePlan.examDate}T00:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}
                            </span>
                            {daysLeft !== null && daysLeft >= 0 && (
                              <span className="text-xs font-bold text-amber-600 dark:text-amber-400">
                                • {daysLeft === 0 ? 'Exam Today!' : `${daysLeft} days remaining`}
                              </span>
                            )}
                          </div>
                          <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white mt-1.5">
                            {activePlan.plan?.title || activePlan.examName}
                          </h2>
                        </div>
                        <div className="text-right">
                          <span className="text-lg font-extrabold text-emerald-600 dark:text-emerald-400">
                            {pct}%
                          </span>
                          <p className="text-[11px] text-slate-400">
                            {doneTasks}/{totalTasks} tasks done
                          </p>
                        </div>
                      </div>

                      {/* Progress bar */}
                      <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-500 transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      {activePlan.plan?.strategyTip && (
                        <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900/60 text-xs text-indigo-900 dark:text-indigo-200 leading-relaxed">
                          <span className="font-bold">💡 Exam Tip: </span>
                          {activePlan.plan.strategyTip}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Day-by-Day Cards */}
                <div className="space-y-3 max-h-[640px] overflow-y-auto pr-1">
                  {(activePlan.plan?.days || []).map((dayItem) => {
                    const completed = activePlan.completedTasks || {};
                    const dayDoneCount = (dayItem.tasks || []).filter(
                      (_, idx) => completed[`${dayItem.day}-${idx}`]
                    ).length;
                    const allDayDone =
                      dayItem.tasks?.length > 0 && dayDoneCount === dayItem.tasks.length;

                    return (
                      <div
                        key={dayItem.day}
                        className={`p-4 rounded-xl border transition-colors ${
                          allDayDone
                            ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/60'
                            : 'bg-slate-50/70 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5">
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-2.5 py-0.5 rounded-lg text-xs font-bold ${
                                allDayDone
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-indigo-600 text-white'
                              }`}
                            >
                              Day {dayItem.day}
                            </span>
                            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                              {dayItem.focus}
                            </h3>
                          </div>

                          <div className="flex items-center gap-2">
                            <span className="text-[11px] text-slate-400 font-medium">
                              ~{dayItem.hours || activePlan.dailyHours} hrs
                            </span>
                            <Link
                              href={`/quiz?subject=${encodeURIComponent(activePlan.subject)}&topic=${encodeURIComponent(dayItem.focus)}`}
                              className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-slate-700 transition-colors"
                            >
                              Quiz Topic →
                            </Link>
                          </div>
                        </div>

                        <ul className="space-y-2">
                          {(dayItem.tasks || []).map((task, idx) => {
                            const isChecked = Boolean(completed[`${dayItem.day}-${idx}`]);
                            return (
                              <li key={idx}>
                                <label className="flex items-start gap-2.5 cursor-pointer group">
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => handleToggleTask(activePlan.id, dayItem.day, idx)}
                                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                                  />
                                  <span
                                    className={`text-xs sm:text-sm leading-relaxed transition-colors ${
                                      isChecked
                                        ? 'line-through text-slate-400 dark:text-slate-500'
                                        : 'text-slate-700 dark:text-slate-200 group-hover:text-slate-900 dark:group-hover:text-white'
                                    }`}
                                  >
                                    {task}
                                  </span>
                                </label>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="h-full min-h-[380px] flex flex-col items-center justify-center text-center p-8 text-slate-400">
                <div className="w-16 h-16 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-500 flex items-center justify-center mb-4">
                  <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                </div>
                <h2 className="text-base font-bold text-slate-700 dark:text-slate-200">
                  No Exam Study Plan Yet
                </h2>
                <p className="text-xs text-slate-400 max-w-sm mt-1">
                  Enter your upcoming exam date and syllabus topics on the left to generate a personalized day-by-day countdown plan in {currentLangInfo.label}.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
