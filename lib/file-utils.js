/**
 * lib/file-utils.js
 * Client-side helpers for resizing/compressing uploaded photos and extracting text from PDFs.
 */

export const MAX_UPLOAD_IMAGES = 5;
const MAX_IMAGE_DIMENSION = 1600;
const SUPPORTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

/**
 * Resizes/compresses an uploaded image client-side so camera photos remain sharp
 * for Gemini Vision while staying well within Vercel's 4.5 MB request payload limit.
 */
export function processImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Failed to read image "${file.name}".`));
    reader.onload = () => {
      const originalDataUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () =>
        reject(new Error(`Could not load "${file.name}". Please use a JPG, PNG, or WEBP image.`));
      img.onload = () => {
        const normalizedType = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
        const needsResize =
          img.width > MAX_IMAGE_DIMENSION ||
          img.height > MAX_IMAGE_DIMENSION ||
          file.size > 600 * 1024 ||
          !SUPPORTED_IMAGE_TYPES.has(normalizedType);

        if (!needsResize) {
          const base64Data = originalDataUrl.split(',')[1] || '';
          resolve({
            id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            name: file.name || 'Image',
            mimeType: normalizedType || 'image/jpeg',
            data: base64Data,
            previewUrl: originalDataUrl,
          });
          return;
        }

        try {
          let targetW = img.width;
          let targetH = img.height;
          if (targetW > MAX_IMAGE_DIMENSION || targetH > MAX_IMAGE_DIMENSION) {
            if (targetW >= targetH) {
              targetH = Math.round((targetH * MAX_IMAGE_DIMENSION) / targetW);
              targetW = MAX_IMAGE_DIMENSION;
            } else {
              targetW = Math.round((targetW * MAX_IMAGE_DIMENSION) / targetH);
              targetH = MAX_IMAGE_DIMENSION;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            throw new Error('Canvas context unavailable');
          }
          ctx.drawImage(img, 0, 0, targetW, targetH);

          const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.85);
          const base64Data = compressedDataUrl.split(',')[1] || '';
          resolve({
            id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            name: file.name || 'Image',
            mimeType: 'image/jpeg',
            data: base64Data,
            previewUrl: compressedDataUrl,
          });
        } catch {
          const base64Data = originalDataUrl.split(',')[1] || '';
          resolve({
            id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            name: file.name || 'Image',
            mimeType: SUPPORTED_IMAGE_TYPES.has(normalizedType) ? normalizedType : 'image/jpeg',
            data: base64Data,
            previewUrl: originalDataUrl,
          });
        }
      };
      img.src = originalDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Extracts readable text from a PDF file using global window.pdfjsLib.
 */
export async function extractTextFromPdf(file, maxChars = 100000) {
  if (!file || (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf'))) {
    throw new Error('Please upload a valid PDF document.');
  }

  if (typeof window === 'undefined' || !window.pdfjsLib) {
    throw new Error('PDF reader engine is still initializing. Please try again in a moment.');
  }

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = window.pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;

  let extracted = '';
  let truncated = false;

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const pageString = content.items.map((item) => item.str).join(' ');
    extracted += `--- Page ${pageNum} ---\n${pageString}\n\n`;

    if (extracted.length >= maxChars) {
      extracted = extracted.slice(0, maxChars);
      truncated = true;
      break;
    }
  }

  if (!extracted.trim()) {
    throw new Error(
      'Could not extract readable text from this PDF. It may be a scanned PDF — try uploading a photo or screenshot of the syllabus instead.'
    );
  }

  return {
    text: extracted,
    pageCount: pdf.numPages,
    truncated,
  };
}
