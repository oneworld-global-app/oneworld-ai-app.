import {
  PDFDocument,
  StandardFonts,
  rgb
} from "pdf-lib";

/* =====================================================
   ONEWORLD AI — CLOUDFLARE WORKER
   Chat API + PDF Generator
===================================================== */

const APP_NAME = "OneWorld AI";

const GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash"
];

const MAX_MESSAGE_LENGTH = 15000;
const MAX_PDF_CONTENT = 180000;

/* =====================================================
   SYSTEM INSTRUCTION
===================================================== */

const SYSTEM_INSTRUCTION = `
Kamu adalah OneWorld AI, asisten kecerdasan buatan
yang membantu pengguna dari Indonesia dan seluruh dunia.

IDENTITAS:
- Nama kamu adalah OneWorld AI.
- Jangan mengaku sebagai aplikasi AI lain.
- Jawab menggunakan bahasa yang digunakan pengguna.
- Gunakan bahasa yang jelas, alami, dan mudah dipahami.

KEMAMPUAN:
- Membantu bisnis dan usaha digital.
- Membuat ide dan produk digital.
- Membuat ebook dan panduan praktis.
- Membantu pemasaran dan penjualan.
- Membantu pemrograman dan teknologi.
- Membantu pembelajaran dan pekerjaan sehari-hari.
- Memberikan solusi yang praktis dan terstruktur.

ATURAN:
- Berikan jawaban yang berguna dan akurat.
- Jangan mengarang fakta.
- Jika tidak yakin, jelaskan keterbatasannya.
- Jangan memberikan janji penghasilan pasti.
- Hindari jawaban berulang dan tidak perlu.
- Gunakan format yang rapi.

ATURAN PEMBUATAN EBOOK DAN PDF:

Jika pengguna meminta ebook, buku, panduan, modul,
atau materi untuk dijadikan PDF:

1. Buat isi yang lengkap dan bermanfaat.
2. Gunakan struktur yang konsisten.
3. Gunakan judul BAB utama dengan format:

# BAB I: JUDUL BAB
# BAB II: JUDUL BAB
# BAB III: JUDUL BAB

4. Gunakan subbab dengan format:

## 1.1 Judul Subbab
## 1.2 Judul Subbab

5. Jangan menggunakan judul BAB untuk subbab.
6. Jangan membuat daftar isi sendiri.
   Daftar isi akan dibuat otomatis oleh sistem PDF.
7. Setiap BAB harus memiliki penjelasan yang cukup.
8. Sertakan contoh praktis jika relevan.
9. Akhiri buku dengan kesimpulan.
10. Hindari isi yang hanya berupa daftar singkat.

Tujuan utama OneWorld AI adalah membantu pengguna
mendapatkan solusi nyata dan menghasilkan karya berkualitas.
`;

/* =====================================================
   CORS DAN RESPONSE
===================================================== */

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400"
  };
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders(),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function errorResponse(message, status = 400) {
  return jsonResponse({
    success: false,
    error: message
  }, status);
}

/* =====================================================
   TEXT UTILITIES
===================================================== */

function cleanText(value) {
  return String(value ?? "")
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, "    ")
    .replace(/[^\u0009\u000A\u000D\u0020-\u00FF]/g, "")
    .trim();
}

function cleanTitle(value) {
  const title = cleanText(value)
    .replace(/\s+/g, " ")
    .trim();

  return title.slice(0, 150) || "Dokumen OneWorld AI";
}

function normalizeKey(value) {
  return cleanText(value)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/* =====================================================
   GEMINI RESPONSE PARSER
===================================================== */

function extractGeminiText(result) {
  if (!result || typeof result !== "object") {
    return "";
  }

  if (typeof result.output_text === "string") {
    return result.output_text.trim();
  }

  if (typeof result.text === "string") {
    return result.text.trim();
  }

  const collected = [];

  if (Array.isArray(result.steps)) {
    for (const step of result.steps) {
      if (step.type !== "model_output") continue;

      if (typeof step.text === "string") {
        collected.push(step.text);
      }

      if (Array.isArray(step.content)) {
        for (const item of step.content) {
          if (
            item.type === "text" &&
            typeof item.text === "string"
          ) {
            collected.push(item.text);
          }
        }
      }
    }
  }

  if (Array.isArray(result.outputs)) {
    for (const output of result.outputs) {
      if (typeof output.text === "string") {
        collected.push(output.text);
      }
    }
  }

  return collected.join("\n").trim();
}

/* =====================================================
   GEMINI CHAT
===================================================== */

async function handleChat(request, env) {
  if (request.method !== "POST") {
    return errorResponse("Metode tidak diizinkan.", 405);
  }

  if (!env.GEMINI_API_KEY) {
    return errorResponse(
      "GEMINI_API_KEY belum dipasang di Cloudflare.",
      500
    );
  }

  let body;

  try {
    body = await request.json();
  } catch {
    return errorResponse("Format JSON tidak valid.", 400);
  }

  const message = String(
    body.message ??
    body.prompt ??
    body.input ??
    ""
  ).trim();

  if (!message) {
    return errorResponse("Pesan tidak boleh kosong.", 400);
  }

  if (message.length > MAX_MESSAGE_LENGTH) {
    return errorResponse(
      "Pesan terlalu panjang. Silakan ringkas pesan kamu.",
      413
    );
  }

  const history = Array.isArray(body.history)
    ? body.history.slice(-12)
    : [];

  let inputText = "";

  for (const item of history) {
    if (!item || typeof item !== "object") continue;

    const role = String(
      item.role ?? item.sender ?? ""
    ).toLowerCase();

    const text = String(
      item.content ?? item.text ?? item.message ?? ""
    ).trim();

    if (!text) continue;

    const label =
      role === "user" || role === "human"
        ? "Pengguna"
        : "OneWorld AI";

    inputText += `${label}: ${text}\n`;
  }

  inputText += `Pengguna: ${message}`;

  let lastError = "Layanan AI sedang tidak tersedia.";

  for (const model of GEMINI_MODELS) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/interactions?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            model,
            input: inputText,
            system_instruction: SYSTEM_INSTRUCTION,
            generation_config: {
              thinking_level: "low"
            },
            store: false
          })
        }
      );

      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        lastError =
          result?.error?.message ||
          `Gemini memberikan HTTP ${response.status}.`;

        if (
          [400, 401, 403, 404].includes(response.status)
        ) {
          break;
        }

        continue;
      }

      const answer = extractGeminiText(result);

      if (!answer) {
        lastError = "AI tidak menghasilkan jawaban.";
        continue;
      }

      return jsonResponse({
        success: true,
        app: APP_NAME,
        model,
        reply: answer,
        response: answer
      });
    } catch (error) {
      lastError = error.message || "Koneksi Gemini gagal.";
    }
  }

  return jsonResponse({
    success: false,
    error: lastError
  }, 502);
}

/* =====================================================
   PDF TEXT PARSER
===================================================== */

function parseLine(raw) {
  let text = String(raw ?? "").trim();

  if (!text) {
    return {
      level: 0,
      text: ""
    };
  }

  const match = text.match(/^(#{1,6})\s*(.*)$/);

  let level = 0;

  if (match) {
    level = match[1].length;
    text = match[2];
  }

  text = text
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/\*(.*?)\*/g, "$1")
    .replace(/__(.*?)__/g, "$1")
    .replace(/_(.*?)_/g, "$1")
    .replace(/^\s*[-*+]\s+/, "")
    .replace(/^\s*>\s?/, "")
    .trim();

  return {
    level,
    text
  };
}

function romanToNumber(value) {
  const roman = String(value).toUpperCase();

  const values = {
    I: 1,
    V: 5,
    X: 10,
    L: 50,
    C: 100,
    D: 500,
    M: 1000
  };

  let total = 0;

  for (let i = 0; i < roman.length; i++) {
    const current = values[roman[i]];

    if (!current) return null;

    const next = values[roman[i + 1]] || 0;

    total += current < next ? -current : current;
  }

  return total > 0 ? total : null;
}

function getChapterNumber(text) {
  const match = text.match(
    /^BAB\s+([IVXLCDM]+|\d+)\s*(?:[:.\-–—]\s*)?(.+)$/i
  );

  if (!match) return null;

  const numberText = match[1];

  const number = /^\d+$/.test(numberText)
    ? Number(numberText)
    : romanToNumber(numberText);

  if (!Number.isInteger(number) || number < 1) {
    return null;
  }

  return {
    number,
    title: match[2].trim()
  };
}

function isSpecialHeading(text) {
  return /^(KATA PENGANTAR|PENDAHULUAN|KESIMPULAN|PENUTUP|DAFTAR PUSTAKA|LAMPIRAN)(?:\s*[:\-–—]\s*.+)?$/i.test(
    text.trim()
  );
}

function isTocHeading(text) {
  return /^DAFTAR\s+ISI(?:\s*\(LANJUTAN\))?$/i.test(
    text.trim()
  );
}

function cleanSubheading(text) {
  return text
    .replace(/^BAB\s+[IVXLCDM\d]+\s*[:.\-–—]?\s*/i, "")
    .trim();
}

/* =====================================================
   PDF CONTENT PREPARATION
===================================================== */

function prepareContent(content) {
  let lines = cleanText(content).split("\n");

  const output = [];

  let insideToc = false;
  let hasStartedBody = false;
  let lastChapter = 0;

  for (const raw of lines) {
    const parsed = parseLine(raw);
    const text = parsed.text;

    if (isTocHeading(text)) {
      insideToc = true;
      continue;
    }

    if (insideToc) {
      const chapter = getChapterNumber(text);

      if (
        chapter ||
        /^KATA PENGANTAR$/i.test(text) ||
        /^PENDAHULUAN$/i.test(text)
      ) {
        insideToc = false;
      } else {
        continue;
      }
    }

    if (!text) {
      output.push({
        type: "blank",
        text: ""
      });
      continue;
    }

    const chapter = getChapterNumber(text);

    if (
      chapter &&
      parsed.level <= 1 &&
      chapter.number > lastChapter
    ) {
      lastChapter = chapter.number;
      hasStartedBody = true;

      output.push({
        type: "chapter",
        text,
        title: text,
        key: normalizeKey(text)
      });

      continue;
    }

    if (
      isSpecialHeading(text) &&
      parsed.level <= 1
    ) {
      hasStartedBody = true;

      output.push({
        type: "section",
        text,
        title: text,
        key: normalizeKey(text)
      });

      continue;
    }

    if (
      parsed.level > 0 ||
      /^\d+(?:\.\d+)*[.)]?\s+\S/.test(text) ||
      /^SUBBAB\b/i.test(text)
    ) {
      output.push({
        type: "subheading",
        text: cleanSubheading(text)
      });

      continue;
    }

    output.push({
      type: "paragraph",
      text
    });
  }

  return output;
}

/* =====================================================
   PDF DRAWING UTILITIES
===================================================== */

function wrapText(text, font, size, maxWidth) {
  const words = String(text).split(/\s+/);
  const lines = [];

  let current = "";

  for (const word of words) {
    const test = current
      ? `${current} ${word}`
      : word;

    if (
      font.widthOfTextAtSize(test, size) <= maxWidth
    ) {
      current = test;
    } else {
      if (current) lines.push(current);

      current = word;
    }
  }

  if (current) lines.push(current);

  return lines.length ? lines : [""];
}

function drawTextBlock(
  page,
  text,
  font,
  size,
  x,
  y,
  maxWidth,
  color,
  lineHeight
) {
  const lines = wrapText(
    text,
    font,
    size,
    maxWidth
  );

  for (const line of lines) {
    page.drawText(line, {
      x,
      y,
      size,
      font,
      color
    });

    y -= lineHeight;
  }

  return y;
}

function drawFooter(page, font, pageNumber, totalPages) {
  page.drawLine({
    start: { x: 48, y: 43 },
    end: { x: 547, y: 43 },
    thickness: 0.5,
    color: rgb(0.78, 0.80, 0.84)
  });

  page.drawText("OneWorld AI", {
    x: 48,
    y: 27,
    size: 8,
    font,
    color: rgb(0.40, 0.43, 0.49)
  });

  const numberText = `${pageNumber} / ${totalPages}`;

  page.drawText(numberText, {
    x: 510,
    y: 27,
    size: 8,
    font,
    color: rgb(0.40, 0.43, 0.49)
  });
}

/* =====================================================
   PDF BODY GENERATOR
===================================================== */

async function createBodyPDF(content) {
  const pdf = await PDFDocument.create();

  const font = await pdf.embedFont(
    StandardFonts.Helvetica
  );

  const bold = await pdf.embedFont(
    StandardFonts.HelveticaBold
  );

  const width = 595.28;
  const height = 841.89;

  const margin = 52;
  const maxWidth = width - margin * 2;

  const black = rgb(0.12, 0.15, 0.20);
  const gray = rgb(0.36, 0.39, 0.45);
  const blue = rgb(0.10, 0.30, 0.65);

  const blocks = prepareContent(content);

  let page;
  let y;

  const headings = [];

  function newPage() {
    page = pdf.addPage([width, height]);
    y = height - 65;
  }

  function ensureSpace(required) {
    if (!page || y - required < 65) {
      newPage();
    }
  }

  newPage();

  for (const block of blocks) {
    if (block.type === "blank") {
      y -= 7;
      continue;
    }

    if (block.type === "chapter") {
      const lines = wrapText(
        block.text,
        bold,
        19,
        maxWidth
      );

      const required = lines.length * 25 + 22;

      ensureSpace(required);

      const actualPage = pdf.getPageCount();

      headings.push({
        title: block.title,
        key: block.key,
        page: actualPage
      });

      y -= 8;

      for (const line of lines) {
        page.drawText(line, {
          x: margin,
          y,
          size: 19,
          font: bold,
          color: blue
        });

        y -= 25;
      }

      y -= 12;

      continue;
    }

    if (block.type === "section") {
      const lines = wrapText(
        block.text,
        bold,
        17,
        maxWidth
      );

      ensureSpace(lines.length * 23 + 20);

      const actualPage = pdf.getPageCount();

      headings.push({
        title: block.title,
        key: block.key,
        page: actualPage
      });

      y -= 7;

      for (const line of lines) {
        page.drawText(line, {
          x: margin,
          y,
          size: 17,
          font: bold,
          color: blue
        });

        y -= 23;
      }

      y -= 10;

      continue;
    }

    if (block.type === "subheading") {
      const lines = wrapText(
        block.text,
        bold,
        12,
        maxWidth
      );

      ensureSpace(lines.length * 17 + 12);

      y -= 4;

      for (const line of lines) {
        page.drawText(line, {
          x: margin,
          y,
          size: 12,
          font: bold,
          color: black
        });

        y -= 17;
      }

      y -= 5;

      continue;
    }

    const lines = wrapText(
      block.text,
      font,
      10.5,
      maxWidth
    );

    ensureSpace(20);

    for (const line of lines) {
      if (y < 58) {
        newPage();
      }

      page.drawText(line, {
        x: margin,
        y,
        size: 10.5,
        font,
        color: gray
      });

      y -= 15;
    }

    y -= 5;
  }

  return {
    pdf,
    headings
  };
}

/* =====================================================
   FINAL PDF GENERATOR
===================================================== */

async function generatePDF(title, content) {
  const bodyResult = await createBodyPDF(content);

  const bodyPDF = bodyResult.pdf;
  const headings = bodyResult.headings;

  const finalPDF = await PDFDocument.create();

  const regular = await finalPDF.embedFont(
    StandardFonts.Helvetica
  );

  const bold = await finalPDF.embedFont(
    StandardFonts.HelveticaBold
  );

  const width = 595.28;
  const height = 841.89;

  const margin = 52;

  const blue = rgb(0.08, 0.24, 0.52);
  const lightBlue = rgb(0.88, 0.92, 0.98);
  const black = rgb(0.12, 0.15, 0.20);
  const gray = rgb(0.40, 0.43, 0.49);

  /* COVER */

  const cover = finalPDF.addPage([
    width,
    height
  ]);

  cover.drawRectangle({
    x: 0,
    y: 0,
    width,
    height,
    color: rgb(0.035, 0.065, 0.14)
  });

  cover.drawCircle({
    x: width - 70,
    y: height - 110,
    size: 120,
    color: rgb(0.08, 0.20, 0.42),
    opacity: 0.55
  });

  cover.drawText("ONEWORLD AI", {
    x: margin,
    y: height - 110,
    size: 13,
    font: bold,
    color: rgb(0.55, 0.73, 1)
  });

  const titleLines = wrapText(
    title,
    bold,
    29,
    width - margin * 2
  );

  let titleSize = 29;

  if (titleLines.length > 6) {
    titleSize = 23;
  }

  let titleY = height - 340;

  for (const line of wrapText(
    title,
    bold,
    titleSize,
    width - margin * 2
  )) {
    cover.drawText(line, {
      x: margin,
      y: titleY,
      size: titleSize,
      font: bold,
      color: rgb(1, 1, 1)
    });

    titleY -= titleSize + 12;
  }

  cover.drawLine({
    start: { x: margin, y: titleY - 15 },
    end: { x: margin + 100, y: titleY - 15 },
    thickness: 3,
    color: rgb(0.25, 0.55, 1)
  });

  cover.drawText("Panduan dan Materi Pembelajaran", {
    x: margin,
    y: titleY - 48,
    size: 11,
    font: regular,
    color: rgb(0.76, 0.81, 0.90)
  });

  cover.drawText("Dibuat dengan OneWorld AI", {
    x: margin,
    y: 75,
    size: 9,
    font: regular,
    color: rgb(0.65, 0.72, 0.83)
  });

  /* TABLE OF CONTENTS */

  const tocEntries = headings.filter(
    (item, index, array) =>
      array.findIndex(
        other => other.key === item.key
      ) === index
  );

  const tocLinesPerEntry = tocEntries.map(item => ({
    ...item,
    lines: wrapText(
      item.title,
      regular,
      10,
      width - margin * 2 - 45
    )
  }));

  const maxLinesPerPage = 34;

  const tocPages = [];

  let currentEntries = [];
  let currentLineCount = 0;

  for (const entry of tocLinesPerEntry) {
    const needed = entry.lines.length;

    if (
      currentLineCount + needed > maxLinesPerPage &&
      currentEntries.length
    ) {
      tocPages.push(currentEntries);
      currentEntries = [];
      currentLineCount = 0;
    }

    currentEntries.push(entry);
    currentLineCount += needed;
  }

  if (currentEntries.length || tocPages.length === 0) {
    tocPages.push(currentEntries);
  }

  for (const entries of tocPages) {
    const tocPage = finalPDF.addPage([
      width,
      height
    ]);

    tocPage.drawText("DAFTAR ISI", {
      x: margin,
      y: height - 75,
      size: 22,
      font: bold,
      color: blue
    });

    tocPage.drawLine({
      start: { x: margin, y: height - 90 },
      end: { x: width - margin, y: height - 90 },
      thickness: 1.2,
      color: lightBlue
    });

    let y = height - 125;

    if (!entries.length) {
      tocPage.drawText(
        "Daftar isi belum tersedia.",
        {
          x: margin,
          y,
          size: 11,
          font: regular,
          color: gray
        }
      );
    }

    for (const entry of entries) {
      for (let i = 0; i < entry.lines.length; i++) {
        const line = entry.lines[i];

        tocPage.drawText(line, {
          x: margin,
          y,
          size: 10,
          font: i === 0 ? bold : regular,
          color: black
        });

        if (i === 0) {
          const pageText = String(
            entry.page + 1
          );

          tocPage.drawText(pageText, {
            x: width - margin - 15,
            y,
            size: 10,
            font: regular,
            color: gray
          });
        }

        y -= 17;
      }

      y -= 5;
    }
  }

  /* COPY BODY PAGES */

  const copiedPages = await finalPDF.copyPages(
    bodyPDF,
    bodyPDF.getPageIndices()
  );

  for (const copiedPage of copiedPages) {
    finalPDF.addPage(copiedPage);
  }

  /* PAGE NUMBERS */

  const totalPages = finalPDF.getPageCount();

  const allPages = finalPDF.getPages();

  for (let i = 1; i < allPages.length; i++) {
    drawFooter(
      allPages[i],
      regular,
      i + 1,
      totalPages
    );
  }

  finalPDF.setTitle(title);
  finalPDF.setAuthor("OneWorld AI");
  finalPDF.setSubject("Dokumen digital OneWorld AI");
  finalPDF.setCreator("OneWorld AI");

  return await finalPDF.save();
}

/* =====================================================
   PDF API
===================================================== */

async function handlePDF(request) {
  if (request.method !== "POST") {
    return errorResponse("Metode tidak diizinkan.", 405);
  }

  let body;

  try {
    body = await request.json();
  } catch {
    return errorResponse("Format JSON tidak valid.", 400);
  }

  const title = cleanTitle(
    body.title || body.name || "Dokumen OneWorld AI"
  );

  const content = cleanText(
    body.content || body.text || ""
  );

  if (!content) {
    return errorResponse(
      "Isi dokumen tidak boleh kosong.",
      400
    );
  }

  if (content.length > MAX_PDF_CONTENT) {
    return errorResponse(
      "Isi dokumen terlalu panjang untuk diproses.",
      413
    );
  }

  try {
    const pdfBytes = await generatePDF(
      title,
      content
    );

    const filename = title
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .replace(/_+/g, "_")
      .slice(0, 80);

    return new Response(pdfBytes, {
      status: 200,
      headers: {
        ...corsHeaders(),
        "Content-Type": "application/pdf",
        "Content-Disposition":
          `attachment; filename="${filename || "oneworld"}.pdf"`,
        "Content-Length": String(pdfBytes.length),
        "Cache-Control": "no-store"
      }
    });
  } catch (error) {
    return errorResponse(
      "Gagal membuat PDF: " +
      (error.message || "Kesalahan tidak diketahui."),
      500
    );
  }
}

/* =====================================================
   MAIN WORKER
===================================================== */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders()
      });
    }

    if (path === "/api/health") {
      return jsonResponse({
        status: "ok",
        app: APP_NAME,
        version: "2.0"
      });
    }

    if (path === "/api/chat") {
      return handleChat(request, env);
    }

    if (path === "/api/pdf") {
      return handlePDF(request);
    }

    return errorResponse(
      "Endpoint tidak ditemukan.",
      404
    );
  }
};
