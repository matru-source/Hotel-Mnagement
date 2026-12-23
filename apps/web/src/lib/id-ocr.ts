'use client';

export interface IdOcrResult {
  ocrText: string;
  matched: boolean;
  matchedTokens: string[];
  expectedTokens: string[];
  detectedIdNumber: string | null;
}

/**
 * Compresses an uploaded/captured ID card image on an HTML canvas so it
 * stays fast on mobile networks and small in audit storage.
 */
export async function compressImageToDataUrl(
  file: File,
  maxWidth = 850,
  quality = 0.72,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image format'));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const width = Math.round(img.width * scale);
        const height = Math.round(img.height * scale);

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function normalizeTokens(text: string): string[] {
  const stopWords = new Set(['mr', 'mrs', 'ms', 'dr', 'shri', 'smt', 'miss']);
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !stopWords.has(t));
}

function editDistance(a: string, b: string): number {
  const dp: number[][] = Array.from({ length: a.length + 1 }, () =>
    Array(b.length + 1).fill(0),
  );
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
    }
  }
  return dp[a.length][b.length];
}

export function matchGuestNameAgainstOcr(
  ocrText: string,
  guestFullName: string,
): { matched: boolean; matchedTokens: string[]; expectedTokens: string[] } {
  const expectedTokens = normalizeTokens(guestFullName);
  const ocrTokens = normalizeTokens(ocrText);
  const ocrCompact = ocrTokens.join(' ');

  if (expectedTokens.length === 0) {
    return { matched: false, matchedTokens: [], expectedTokens: [] };
  }

  const matchedTokens = expectedTokens.filter((expected) => {
    if (ocrCompact.includes(expected)) return true;
    if (expected.length >= 4) {
      return ocrTokens.some((tok) => editDistance(tok, expected) <= 1);
    }
    return false;
  });

  // Require all tokens if 1-2 words, or at least half (min 2) for longer names
  const requiredMatches =
    expectedTokens.length <= 2 ? expectedTokens.length : Math.ceil(expectedTokens.length / 2);

  return {
    matched: matchedTokens.length >= requiredMatches,
    matchedTokens,
    expectedTokens,
  };
}

export function detectIdNumberFromOcr(
  ocrText: string,
  idType: 'AADHAAR' | 'PAN',
): string | null {
  const upper = ocrText.toUpperCase();
  if (idType === 'PAN') {
    const panMatch = upper.match(/\b[A-Z]{5}[0-9]{4}[A-Z]\b/);
    return panMatch ? panMatch[0] : null;
  }
  const aadhaarMatch = upper.match(/\b\d{4}\s?\d{4}\s?\d{4}\b/);
  return aadhaarMatch ? aadhaarMatch[0].replace(/\s+/g, ' ').trim() : null;
}

/**
 * Runs client-side OCR via Tesseract.js and matches the guest name + ID number.
 */
export async function runIdOcrAndMatch(
  imageDataUrl: string,
  guestFullName: string,
  idType: 'AADHAAR' | 'PAN',
): Promise<IdOcrResult> {
  const Tesseract = await import('tesseract.js');
  const result = await Tesseract.recognize(imageDataUrl, 'eng');
  const ocrText = result?.data?.text ?? '';
  const { matched, matchedTokens, expectedTokens } = matchGuestNameAgainstOcr(
    ocrText,
    guestFullName,
  );
  const detectedIdNumber = detectIdNumberFromOcr(ocrText, idType);

  return {
    ocrText,
    matched,
    matchedTokens,
    expectedTokens,
    detectedIdNumber,
  };
}
