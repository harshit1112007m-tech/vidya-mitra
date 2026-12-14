import { generateGeminiContent } from "@/lib/gemini";
import { getStudyPlanSystemPrompt } from "@/lib/prompts";

export const maxDuration = 60;
export const runtime = "nodejs";

const MAX_SYLLABUS_CHARS = 100000;
const MAX_IMAGES = 5;
const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
]);

function cleanJsonText(raw) {
  let cleaned = (raw || "").trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  }
  return cleaned;
}

function validatePlanShape(parsed, expectedDays) {
  if (!parsed || typeof parsed.title !== "string" || !Array.isArray(parsed.days)) {
    return false;
  }
  if (parsed.days.length < expectedDays) return false;

  for (let i = 0; i < expectedDays; i++) {
    const d = parsed.days[i];
    if (!d || typeof d.focus !== "string" || d.focus.trim().length === 0) return false;
    if (!Array.isArray(d.tasks) || d.tasks.length < 1) return false;
    if (d.tasks.some((t) => typeof t !== "string" || t.trim().length === 0)) return false;
  }
  return true;
}

/**
 * POST /api/planner
 * Generates a structured day-by-day exam study schedule in the chosen regional language.
 */
export async function POST(request) {
  try {
    const body = await request.json().catch(() => null);
    if (!body) {
      return Response.json({ error: "Invalid JSON request body" }, { status: 400 });
    }

    const {
      examName = "",
      subject = "DBMS",
      syllabus = "",
      images = [],
      daysLeft = 7,
      dailyHours = 2,
      weakTopics = [],
      language = "gu",
      difficulty = "Intermediate",
    } = body;

    const trimmedSyllabus = String(syllabus || "").trim().slice(0, MAX_SYLLABUS_CHARS);

    const validImages = [];
    if (Array.isArray(images)) {
      if (images.length > MAX_IMAGES) {
        return Response.json(
          { error: `You can upload a maximum of ${MAX_IMAGES} syllabus images at a time.` },
          { status: 400 }
        );
      }

      for (const img of images) {
        if (!img || typeof img !== "object") continue;
        const rawMime = String(img.mimeType || "").toLowerCase().trim();
        const mimeType = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
        if (!ALLOWED_IMAGE_TYPES.has(mimeType)) {
          return Response.json(
            { error: "Unsupported image format. Please upload JPG, PNG, WEBP, or GIF images." },
            { status: 400 }
          );
        }

        const rawData = String(img.data || "").replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "").trim();
        if (!rawData) continue;

        validImages.push({ data: rawData, mimeType });
      }
    }

    if (!trimmedSyllabus && validImages.length === 0) {
      return Response.json(
        { error: "Please enter syllabus topics, upload a syllabus PDF, or attach a syllabus image." },
        { status: 400 }
      );
    }

    if (validImages.length === 0 && trimmedSyllabus.length < 5) {
      return Response.json(
        { error: "Please enter the syllabus topics or units you want to prepare for." },
        { status: 400 }
      );
    }

    const rawDays = Math.max(1, Number.parseInt(daysLeft, 10) || 7);
    const planDays = Math.min(14, rawDays);
    const hours = Math.min(12, Math.max(1, Number(dailyHours) || 2));

    const systemPrompt = getStudyPlanSystemPrompt({
      language,
      subject,
      difficulty,
      daysCount: planDays,
      dailyHours: hours,
    });

    const weakNote =
      Array.isArray(weakTopics) && weakTopics.length > 0
        ? `\nStudent's weak topics that need extra revision priority: ${weakTopics.slice(0, 8).join(", ")}`
        : "";

    const durationNote =
      rawDays > planDays
        ? `The exam is ${rawDays} days away, so structure this as ${planDays} progressive study days/blocks covering the full syllabus with buffer for revision.`
        : `The exam is in ${rawDays} day(s).`;

    let syllabusSection;
    if (trimmedSyllabus && validImages.length > 0) {
      syllabusSection = `Syllabus / Topics (read both the text below AND all units/topics shown in the attached syllabus image(s)):\n${trimmedSyllabus}`;
    } else if (validImages.length > 0) {
      syllabusSection = `Carefully read and extract all syllabus units, chapters, and topics from the attached syllabus image(s) and distribute them across the ${planDays} study days.`;
    } else {
      syllabusSection = `Syllabus / Topics to cover:\n${trimmedSyllabus}`;
    }

    const userPrompt = `Create a ${planDays}-day study plan for exam "${examName.trim() || `${subject} Exam`}" in subject "${subject}".
${durationNote}
Daily study time: ${hours} hours/day.
${syllabusSection}${weakNote}`;

    let parsedResult = null;
    let attempt = 0;

    while (attempt < 2 && !parsedResult) {
      attempt++;
      try {
        const rawText = await generateGeminiContent({
          userPrompt:
            attempt === 1
              ? userPrompt
              : `${userPrompt}\nNote: Output strict valid JSON matching {"title": "...", "strategyTip": "...", "days": [...]} with exactly ${planDays} day items and no markdown backticks.`,
          systemPrompt,
          jsonMode: true,
          images: validImages,
        });

        const cleaned = cleanJsonText(rawText);
        const parsed = JSON.parse(cleaned);

        if (validatePlanShape(parsed, planDays)) {
          parsedResult = {
            title: parsed.title.trim(),
            strategyTip: typeof parsed.strategyTip === "string" ? parsed.strategyTip.trim() : "",
            days: parsed.days.slice(0, planDays).map((d, idx) => ({
              day: idx + 1,
              focus: d.focus.trim(),
              hours: Number(d.hours) > 0 ? Number(d.hours) : hours,
              tasks: d.tasks.map((t) => String(t).trim()).filter(Boolean).slice(0, 5),
            })),
          };
          break;
        } else {
          console.warn(`[api/planner] Shape validation failed on attempt ${attempt}`);
        }
      } catch (genError) {
        if (genError.statusCode === 429 || genError.statusCode === 500) {
          throw genError;
        }
        console.warn(`[api/planner] Attempt ${attempt} failed:`, genError?.message);
      }
    }

    if (!parsedResult) {
      return Response.json(
        { error: "AI returned an invalid study plan format, please try again" },
        { status: 502 }
      );
    }

    return Response.json(parsedResult, { status: 200 });
  } catch (error) {
    console.error("[api/planner] Error:", error);
    const status = error.statusCode || 500;
    const message = error.message || "Failed to generate study plan. Please try again.";
    return Response.json({ error: message }, { status });
  }
}
