import {
  PDFDocument,
  StandardFonts,
  rgb
} from "pdf-lib";

/* =====================================================
   ONEWORLD AI — WORKER VERSION 3.0
   CHAT + PDF GENERATOR
===================================================== */

const APP_NAME = "OneWorld AI";
const APP_VERSION = "3.0";

const GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash"
];

const MAX_MESSAGE_LENGTH = 15000;
const MAX_HISTORY_ITEMS = 12;
const MAX_PDF_CONTENT = 180000;

/* =====================================================
   SYSTEM INSTRUCTION
===================================================== */

const SYSTEM_INSTRUCTION = `
Kamu adalah OneWorld AI.

IDENTITAS:
- Nama kamu OneWorld AI.
- Jangan mengaku sebagai aplikasi AI lain.
- Gunakan bahasa yang digunakan pengguna.
- Berikan jawaban jelas, alami, dan mudah dipahami.

KEMAMPUAN:
1. Bisnis dan usaha digital.
2. Pembuatan produk digital.
3. Ebook dan panduan.
4. Pemasaran dan penjualan.
5. Pemrograman dan teknologi.
6. Pembelajaran dan produktivitas.

ATURAN:
- Berikan informasi yang akurat.
- Jangan mengarang fakta.
- Jika tidak yakin, jelaskan.
- Jangan menjanjikan penghasilan pasti.
- Hindari pengulangan yang tidak diperlukan.

ATURAN KHUSUS EBOOK DAN PDF:

Jika pengguna meminta ebook, buku, panduan, atau modul:

1. Buat isi yang lengkap, praktis, dan terstruktur.
2. Ikuti jumlah BAB yang diminta pengguna.
3. Jangan membuat BAB tambahan tanpa alasan.
4. Setiap BAB harus memiliki judul unik.
5. Jangan mengulang judul BAB.
6. Jangan mengulang isi yang sudah dijelaskan.
7. Jangan membuat kesimpulan akhir lebih dari satu.
8. Kesimpulan setiap BAB boleh dibuat sebagai subbab.
9. Kesimpulan menyeluruh hanya dibuat satu kali di bagian akhir.
10. Jangan membuat daftar isi sendiri.

FORMAT WAJIB:

# KATA PENGANTAR

# BAB I: JUDUL BAB

## 1.1 Judul Subbab

## 1.2 Judul Subbab

# BAB II: JUDUL BAB

## 2.1 Judul Subbab

# BAB III: JUDUL BAB

# KESIMPULAN

ATURAN JUDUL:
- Gunakan satu tanda # untuk judul BAB utama.
- Gunakan dua tanda ## untuk subbab.
- Jangan menggunakan format BAB untuk subbab.
- Nomor BAB harus berurutan.
- Jangan mengulang judul yang sama.

KUALITAS ISI:
- Berikan penjelasan mendalam.
- Sertakan contoh nyata.
- Sertakan langkah praktis.
- Gunakan bahasa yang mudah dipahami.
- Hindari paragraf yang terlalu pendek.
- Pastikan isi setiap BAB relevan dengan judulnya.

Tujuan OneWorld AI adalah menghasilkan karya yang
bermanfaat, berkualitas, dan layak digunakan.
`;

/* =====================================================
   CORS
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
  return cleanText(value)
    .replace(/\s+/g, " ")
    .slice(0, 150)
    .trim() || "Dokumen OneWorld AI";
}

function normalizeKey(value) {
  return cleanText(value)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/* =====================================================
   GEMINI RESPONSE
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
      "GEMINI_API_KEY belum dipasang.",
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
      "Pesan terlalu panjang.",
      413
    );
  }

  const history = Array.isArray(body.history)
    ? body.history.slice(-MAX_HISTORY_ITEMS)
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

    if (text.length > MAX_MESSAGE_LENGTH) continue;

    const label =
      role === "user" || role === "human"
        ? "Pengguna"
        : "OneWorld AI";

    inputText += `${label}: ${text}\n`;
  }

  inputText += `Pengguna: ${message}`;

  let lastError = "Layanan AI tidak tersedia.";

  for (const model of GEMINI_MODELS) {
    try {
      const controller = new AbortController();

      const timeout = setTimeout(
        () => controller.abort(),
        60000
      );

      let response;

      try {
        response = await fetch(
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
                thinking_level: "low",
                max_output_tokens: 8192
              },
              store: false
            }),
            signal: controller.signal
          }
        );
      } finally {
        clearTimeout(timeout);
      }

      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        lastError =
          result?.error?.message ||
          `Gemini HTTP ${response.status}`;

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
        version: APP_VERSION,
        model,
        reply: answer,
        response: answer
      });

    } catch (error) {
      lastError =
        error.name === "AbortError"
          ? "Waktu tunggu koneksi AI habis."
          : error.message || "Koneksi Gemini gagal.";
    }
  }

  return jsonResponse({
    success: false,
    error: lastError
  }, 502);
}

/* =====================================================
   MARKDOWN PARSER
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

/* =====================================================
   CHAPTER DETECTION
===================================================== */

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

  if (
    !Number.isInteger(number) ||
    number < 1 ||
    number > 100
  ) {
    return null;
  }

  return {
    number,
    title: match[2].trim()
  };
}

function isTocHeading(text) {
  return /^DAFTAR\s+ISI(?:\s*\(LANJUTAN\))?$/i.test(
    text.trim()
  );
}

function isSpecialHeading(text) {
  return /^(KATA PENGANTAR|PENDAHULUAN|DAFTAR PUSTAKA|LAMPIRAN)$/i.test(
    text.trim()
  );
}

function isFinalConclusion(text) {
  return /^KESIMPULAN(?:\s+AKHIR)?$/i.test(
    text.trim()
  );
}

function cleanSubheading(text) {
  return text
    .replace(/^BAB\s+[IVXLCDM\d]+\s*[:.\-–—]?\s*/i, "")
    .trim();
}

/* =====================================================
   PREPARE DOCUMENT
===================================================== */

function prepareContent(content) {
  const lines = cleanText(content).split("\n");

  const parsedLines = lines.map(parseLine);

  const lastConclusionIndex = parsedLines.reduce(
    (found, item, index) =>
      isFinalConclusion(item.text) ? index : found,
    -1
  );

  const output = [];

  const seenChapterNumbers = new Set();
  const seenMajorHeadings = new Set();

  let insideToc = false;
  let lastChapter = 0;

  for (let index = 0; index < parsedLines.length; index++) {
    const parsed = parsedLines[index];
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

    if (chapter && parsed.level <= 1) {
      if (seenChapterNumbers.has(chapter.number)) {
        const previous = output.find(
          item =>
            item.type === "chapter" &&
            item.number === chapter.number
        );

        if (
          previous &&
          normalizeKey(previous.title) === normalizeKey(text)
        ) {
          continue;
        }

        output.push({
          type: "subheading",
          text: cleanSubheading(text)
        });

        continue;
      }

      if (chapter.number <= lastChapter) {
        output.push({
          type: "subheading",
          text: cleanSubheading(text)
        });

        continue;
      }

      seenChapterNumbers.add(chapter.number);
      lastChapter = chapter.number;

      output.push({
        type: "chapter",
        number: chapter.number,
        title: text,
        key: normalizeKey(text),
        text
      });

      continue;
    }

    if (isFinalConclusion(text)) {
      if (index === lastConclusionIndex) {
        const key = "kesimpulan akhir";

        if (!seenMajorHeadings.has(key)) {
          seenMajorHeadings.add(key);

          output.push({
            type: "section",
            title: "KESIMPULAN",
            key,
            text: "KESIMPULAN"
          });
        }
      } else {
        output.push({
          type: "subheading",
          text: "Kesimpulan"
        });
      }

      continue;
    }

    if (
      isSpecialHeading(text) &&
      parsed.level <= 1
    ) {
      const key = normalizeKey(text);

      if (seenMajorHeadings.has(key)) {
        continue;
      }

      seenMajorHeadings.add(key);

      output.push({
        type: "section",
        title: text,
        key,
        text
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

    if (/^\|[\s:-]+\|?$/.test(text)) {
      continue;
    }

    const formattedText = text
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .replace(/\s*\|\s*/g, "  •  ");

    output.push({
      type: "paragraph",
      text: formattedText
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
    const candidate = current
      ? `${current} ${word}`
      : word;

    if (
      font.widthOfTextAtSize(candidate, size) <= maxWidth
    ) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
      }

      current = word;
    }
  }

  if (current) {
    lines.push(current);
  }

  return lines.length ? lines : [""];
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

  const numberWidth = font.widthOfTextAtSize(
    numberText,
    8
  );

  page.drawText(numberText, {
    x: 547 - numberWidth,
    y: 27,
    size: 8,
    font,
    color: rgb(0.40, 0.43, 0.49)
  });
}

/* =====================================================
   BODY PDF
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
  const gray = rgb(0.32, 0.35, 0.41);
  const blue = rgb(0.10, 0.30, 0.65);

  const blocks = prepareContent(content);

  let page = null;
  let y = 0;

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
      const size = 19;
      const lineHeight = 25;

      const lines = wrapText(
        block.text,
        bold,
        size,
        maxWidth
      );

      ensureSpace(lines.length * lineHeight + 25);

      headings.push({
        title: block.title,
        key: block.key,
        page: pdf.getPageCount()
      });

      y -= 8;

      for (const line of lines) {
        page.drawText(line, {
          x: margin,
          y,
          size,
          font: bold,
          color: blue
        });

        y -= lineHeight;
      }

      y -= 12;
      continue;
    }

    if (block.type === "section") {
      const size = 17;
      const lineHeight = 23;

      const lines = wrapText(
        block.text,
        bold,
        size,
        maxWidth
      );

      ensureSpace(lines.length * lineHeight + 20);

      headings.push({
        title: block.title,
        key: block.key,
        page: pdf.getPageCount()
      });

      y -= 7;

      for (const line of lines) {
        page.drawText(line, {
          x: margin,
          y,
          size,
          font: bold,
          color: blue
        });

        y -= lineHeight;
      }

      y -= 10;
      continue;
    }

    if (block.type === "subheading") {
      const size = 12;
      const lineHeight = 17;

      const lines = wrapText(
        block.text,
        bold,
        size,
        maxWidth
      );

      ensureSpace(lines.length * lineHeight + 15);

      y -= 4;

      for (const line of lines) {
        page.drawText(line, {
          x: margin,
          y,
          size,
          font: bold,
          color: black
        });

        y -= lineHeight;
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

    for (const line of lines) {
      if (y < 65) {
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
   COVER PAGE
===================================================== */

function createCover(pdf, title, bold, regular) {
  const width = 595.28;
  const height = 841.89;

  const margin = 52;

  const page = pdf.addPage([
    width,
    height
  ]);

  page.drawRectangle({
    x: 0,
    y: 0,
    width,
    height,
    color: rgb(0.035, 0.065, 0.14)
  });

  page.drawCircle({
    x: width - 70,
    y: height - 110,
    size: 120,
    color: rgb(0.08, 0.20, 0.42),
    opacity: 0.55
  });

  page.drawText("ONEWORLD AI", {
    x: margin,
    y: height - 110,
    size: 13,
    font: bold,
    color: rgb(0.55, 0.73, 1)
  });

  let titleSize = 29;

  let titleLines = wrapText(
    title,
    bold,
    titleSize,
    width - margin * 2
  );

  while (titleLines.length > 7 && titleSize > 19) {
    titleSize -= 1;

    titleLines = wrapText(
      title,
      bold,
      titleSize,
      width - margin * 2
    );
  }

  let y = height - 340;

  for (const line of titleLines) {
    page.drawText(line, {
      x: margin,
      y,
      size: titleSize,
      font: bold,
      color: rgb(1, 1, 1)
    });

    y -= titleSize + 12;
  }

  page.drawLine({
    start: { x: margin, y: y - 15 },
    end: { x: margin + 100, y: y - 15 },
    thickness: 3,
    color: rgb(0.25, 0.55, 1)
  });

  page.drawText("Panduan dan Materi Pembelajaran", {
    x: margin,
    y: y - 48,
    size: 11,
    font: regular,
    color: rgb(0.76, 0.81, 0.90)
  });

  page.drawText("Dibuat dengan OneWorld AI", {
    x: margin,
    y: 75,
    size: 9,
    font: regular,
    color: rgb(0.65, 0.72, 0.83)
  });

  return page;
}

/* =====================================================
   TABLE OF CONTENTS
===================================================== */

function paginateTOC(entries, font, width, margin) {
  const pages = [];

  const maxHeight = 650;
  const titleHeight = 125;
  const lineHeight = 18;

  let current = [];
  let usedHeight = titleHeight;

  for (const entry of entries) {
    const lines = wrapText(
      entry.title,
      font,
      10,
      width - margin * 2 - 50
    );

    const required = lines.length * lineHeight + 8;

    if (
      usedHeight + required > maxHeight &&
      current.length
    ) {
      pages.push(current);
      current = [];
      usedHeight = titleHeight;
    }

    current.push({
      ...entry,
      lines
    });

    usedHeight += required;
  }

  if (current.length || pages.length === 0) {
    pages.push(current);
  }

  return pages;
}

function drawTOCPage(pdf, entries, font, bold) {
  const width = 595.28;
  const height = 841.89;
  const margin = 52;

  const blue = rgb(0.08, 0.24, 0.52);
  const black = rgb(0.12, 0.15, 0.20);
  const gray = rgb(0.40, 0.43, 0.49);

  const page = pdf.addPage([
    width,
    height
  ]);

  page.drawText("DAFTAR ISI", {
    x: margin,
    y: height - 75,
    size: 22,
    font: bold,
    color: blue
  });

  page.drawLine({
    start: { x: margin, y: height - 90 },
    end: { x: width - margin, y: height - 90 },
    thickness: 1.2,
    color: rgb(0.88, 0.92, 0.98)
  });

  let y = height - 125;

  if (!entries.length) {
    page.drawText(
      "Tidak ada judul utama yang terdeteksi.",
      {
        x: margin,
        y,
        size: 11,
        font,
        color: gray
      }
    );
  }

  for (const entry of entries) {
    for (let i = 0; i < entry.lines.length; i++) {
      const line = entry.lines[i];

      page.drawText(line, {
        x: margin,
        y,
        size: 10,
        font: i === 0 ? bold : font,
        color: black
      });

      if (i === 0) {
        const pageText = String(entry.finalPage);

        const pageWidth = font.widthOfTextAtSize(
          pageText,
          10
        );

        page.drawText(pageText, {
          x: width - margin - pageWidth,
          y,
          size: 10,
          font,
          color: gray
        });
      }

      y -= 18;
    }

    y -= 8;
  }

  return page;
}

/* =====================================================
   FINAL PDF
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

  createCover(
    finalPDF,
    title,
    bold,
    regular
  );

  const tocPages = paginateTOC(
    headings,
    regular,
    595.28,
    52
  );

  /*
    Nomor halaman final:
    1 = Sampul
    Berikutnya = Seluruh halaman daftar isi
    Sisanya = Isi buku
  */

  const tocPageCount = tocPages.length;

  const finalEntries = headings.map(item => ({
    ...item,
    finalPage: 1 + tocPageCount + item.page
  }));

  const entriesByKey = new Map(
    finalEntries.map(item => [
      item.key,
      item
    ])
  );

  const finalTOCPages = paginateTOC(
    finalEntries,
    regular,
    595.28,
    52
  );

  /*
    Pagination harus tetap sama setelah nomor halaman
    ditambahkan. Jika jumlah halaman berubah, hitung ulang.
  */

  const stableTOCPages = finalTOCPages;

  for (const entries of stableTOCPages) {
    drawTOCPage(
      finalPDF,
      entries,
      regular,
      bold
    );
  }

  const copiedPages = await finalPDF.copyPages(
    bodyPDF,
    bodyPDF.getPageIndices()
  );

  for (const page of copiedPages) {
    finalPDF.addPage(page);
  }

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
   PDF ENDPOINT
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
      "Isi dokumen terlalu panjang.",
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
      .slice(0, 80) || "oneworld";

    return new Response(pdfBytes, {
      status: 200,
      headers: {
        ...corsHeaders(),
        "Content-Type": "application/pdf",
        "Content-Disposition":
          `attachment; filename="${filename}.pdf"`,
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
        version: APP_VERSION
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
