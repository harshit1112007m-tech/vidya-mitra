import { generateGeminiContent } from "@/lib/gemini";
import { getSummarizeSystemPrompt } from "@/lib/prompts";

export const maxDuration = 60;
export const runtime = "nodejs";

const MAX_CHAR_LIMIT = 200000;
const MAX_IMAGES = 5;
const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
]);

/**
 * POST /api/summarize
 * Notes Summarizer: Takes raw text, extracted PDF text, and/or notes images,
 * returns 5-7 key bullets, important terms, and a one-paragraph summary in the chosen regional language.
 */
export async function POST(request) {
  try {
    const body = await request.json().catch(() => null);
    if (!body) {
      return Response.json({ error: "Invalid JSON request body" }, { status: 400 });
    }

    const {
      text,
      images = [],
      language = "gu",
      subject = "Computer Science",
      difficulty = "Intermediate",
    } = body;

    const trimmedText = (text || "").trim();

    // Validate optional uploaded images
    const validImages = [];
    if (Array.isArray(images)) {
      if (images.length > MAX_IMAGES) {
        return Response.json(
          { error: `You can upload a maximum of ${MAX_IMAGES} images at a time.` },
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

    if (!trimmedText && validImages.length === 0) {
      return Response.json(
        { error: "Please provide notes, a PDF, or an image to summarize." },
        { status: 400 }
      );
    }

    if (validImages.length === 0 && trimmedText.length < 30) {
      return Response.json(
        { error: "The provided text is too short to generate a meaningful summary." },
        { status: 400 }
      );
    }

    // Cap text at 200,000 characters to stay well within Vercel's payload limit and model context budget
    const cappedText = trimmedText.slice(0, MAX_CHAR_LIMIT);

    const systemPrompt = getSummarizeSystemPrompt({ language, subject, difficulty });

    let userPrompt;
    if (cappedText && validImages.length > 0) {
      userPrompt = `Please summarize the following student notes along with the attached notes image(s) (read and transcribe all handwritten or printed text, formulas, and diagrams from the image(s)):\n\n---\n${cappedText}\n---`;
    } else if (validImages.length > 0) {
      userPrompt = `Please carefully read all handwritten or printed text, formulas, and diagrams in the attached notes image(s) and summarize the content clearly according to the required format.`;
    } else {
      userPrompt = `Please summarize the following student notes:\n\n---\n${cappedText}\n---`;
    }

    const summary = await generateGeminiContent({
      userPrompt,
      systemPrompt,
      jsonMode: false,
      images: validImages,
    });

    return Response.json({ summary }, { status: 200 });
  } catch (error) {
    console.error("[api/summarize] Error:", error);
    const status = error.statusCode || 500;
    const message = error.message || "Failed to generate summary. Please try again.";
    return Response.json({ error: message }, { status });
  }
}
