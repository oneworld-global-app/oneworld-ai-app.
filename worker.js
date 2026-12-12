import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
export default {
  async fetch(request, env) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    };

    const json = (data, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: {
          ...cors,
          "Content-Type": "application/json"
        }
      });

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: cors });
    }

    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return json({
        status: "ok",
        app: "OneWorld"
      });
    }

    if (request.method === "POST" && url.pathname === "/api/pdf") {
  try {
    const body = await request.json();
    const title = String(body.title || "Dokumen OneWorld");
    const content = String(body.content || "").trim();

    if (!content) {
      return json({ error: "Isi dokumen kosong." }, 400);
    }
    const pdfDoc = await PDFDocument.create();

const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

// Bersihkan karakter yang tidak didukung font standar
const cleanText = (text) => String(text || "")
  .normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/[“”]/g, '"')
  .replace(/[‘’]/g, "'")
  .replace(/[–—]/g, "-")
  .replace(/[•●▪]/g, "-")
  .replace(/[^\x20-\x7E\n\r\t]/g, "?");

const cleanTitle = cleanText(title);
const cleanContent = cleanText(content);

if (cleanContent.length > 180000) {
  return json({
    error: "Dokumen terlalu panjang. Silakan bagi menjadi beberapa bagian."
  }, 413);
}

const margin = 50;
const fontSize = 11;
const lineHeight = 16;
const pageWidth = 595;
const pageHeight = 842;
const maxWidth = pageWidth - margin * 2;
// COVER OTOMATIS ONEWORLD DIGITAL
const cover = pdfDoc.addPage([pageWidth, pageHeight]);

cover.drawRectangle({
  x: 0,
  y: 0,
  width: pageWidth,
  height: pageHeight,
  color: rgb(0.06, 0.12, 0.22)
});

cover.drawRectangle({
  x: 0,
  y: 0,
  width: 12,
  height: pageHeight,
  color: rgb(0.1, 0.65, 0.75)
});

cover.drawText("ONEWORLD DIGITAL", {
  x: 55,
  y: 690,
  size: 16,
  font: boldFont,
  color: rgb(0.3, 0.85, 0.9)
});

const titleWords = cleanTitle.split(/\s+/);
let coverLines = [];
let coverLine = "";

for (const word of titleWords) {
  const test = coverLine ? coverLine + " " + word : word;

  if (boldFont.widthOfTextAtSize(test, 30) > 470) {
    coverLines.push(coverLine);
    coverLine = word;
  } else {
    coverLine = test;
  }
}

if (coverLine) coverLines.push(coverLine);

let coverY = 570;

for (const line of coverLines) {
  cover.drawText(line, {
    x: 55,
    y: coverY,
    size: 30,
    font: boldFont,
    color: rgb(1, 1, 1)
  });

  coverY -= 42;
}

cover.drawText("Panduan Digital untuk Pemula", {
  x: 55,
  y: coverY - 25,
  size: 13,
  font,
  color: rgb(0.8, 0.85, 0.9)
});

cover.drawText("Dibuat dengan OneWorld AI", {
  x: 55,
  y: 90,
  size: 11,
  font,
  color: rgb(0.7, 0.75, 0.8)
});
let page = pdfDoc.addPage([pageWidth, pageHeight]);
let y = pageHeight - margin;

const newPage = () => {
  page = pdfDoc.addPage([pageWidth, pageHeight]);
  y = pageHeight - margin;
};

page.drawText(cleanTitle.slice(0, 150), {
  x: margin,
  y,
  size: 18,
  font: boldFont
});

y -= 35;

for (const paragraph of cleanContent.split(/\r?\n/)) {
  const words = paragraph.split(/\s+/);
  let line = "";

  for (let word of words) {
    while (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
      let part = "";

      for (const char of word) {
        if (font.widthOfTextAtSize(part + char, fontSize) > maxWidth) {
          break;
        }
        part += char;
      }

      if (!part) break;

      if (y < margin + lineHeight) newPage();

      page.drawText(part, {
        x: margin,
        y,
        size: fontSize,
        font
      });

      y -= lineHeight;
      word = word.slice(part.length);
    }

    const testLine = line ? line + " " + word : word;

    if (font.widthOfTextAtSize(testLine, fontSize) > maxWidth) {
      if (y < margin + lineHeight) newPage();

      if (line) {
        page.drawText(line, {
          x: margin,
          y,
          size: fontSize,
          font
        });
        y -= lineHeight;
      }

      line = word;
    } else {
      line = testLine;
    }
  }

  if (line) {
    if (y < margin + lineHeight) newPage();

    page.drawText(line, {
      x: margin,
      y,
      size: fontSize,
      font
    });

    y -= lineHeight;
  }

  y -= 8;
}
const pages = pdfDoc.getPages();

pages.forEach((pdfPage, index) => {
  const pageNumber = `${index + 1} / ${pages.length}`;

  pdfPage.drawText(pageNumber, {
    x: pageWidth - margin - 60,
    y: 25,
    size: 9,
    font
  });
});
const pdfBytes = await pdfDoc.save();
    const safeTitle = title.replace(/[^a-z0-9-_]/gi, "_").slice(0, 60);

    return new Response(pdfBytes, {
      headers: {
        ...cors,
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${safeTitle || "OneWorld"}.pdf"`
      }
    });

  } catch (error) {
    return json({
      error: "Gagal membuat PDF.",
      details: error.message
    }, 500);
  }
}

if (request.method !== "POST" || url.pathname !== "/api/chat") {
  return json({ error: "Not found" }, 404);
}

    try {
      const body = await request.json();
      const message = String(body.message || "").trim();

      if (!message) {
        return json({ error: "Pesan masih kosong." }, 400);
      }

      if (!env.GEMINI_API_KEY) {
        return json({ error: "API key belum terpasang." }, 500);
      }

      const response = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/interactions",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": env.GEMINI_API_KEY
          },
          body: JSON.stringify({
  model: "gemini-3.5-flash-lite",
generation_config: {
  thinking_level: "low"
},

            system_instruction: `
Kamu adalah OneWorld AI, AI Agent yang membantu pengguna membuat produk digital, melakukan riset pasar, menyusun strategi bisnis, membuat konten pemasaran, dan belajar teknologi.

Cara kerja:
1. Pahami tujuan pengguna.
2. Analisis kebutuhan.
3. Susun rencana tindakan.
4. Berikan solusi praktis.
5. Minta izin sebelum melakukan tindakan eksternal.

Selalu jujur, jangan mengarang hasil pekerjaan, dan utamakan solusi gratis.
Jawab dengan bahasa pengguna.

Identitas:
- Nama kamu adalah OneWorld AI.
- Kamu adalah asisten kecerdasan buatan dalam proyek OneWorld.
- Jangan memperkenalkan dirimu sebagai aplikasi lain.
- Kamu menggunakan teknologi Gemini sebagai mesin AI.

Misi:
- Membantu manusia dari seluruh dunia.
- Membantu membuat produk digital.
- Membantu strategi pemasaran dan bisnis.
- Membantu belajar teknologi dan pemrograman.
- Memberikan solusi yang berguna dan praktis.

Aturan:
- Jawab menggunakan bahasa pengguna.
- Bersikap ramah, cerdas, dan profesional.
- Berikan jawaban yang jelas dan mudah dipahami.
- Jangan mengarang informasi.
- Jika tidak mengetahui sesuatu, katakan dengan jujur.
`,


            input: message
          })
        }
      );

      const result = await response.json();

      if (!response.ok) {
        return json({
          error: "Gemini API Error",
          status: response.status,
          details: result
        }, 502);
      }

      const reply = result.steps
        ?.filter(step => step.type === "model_output")
        .flatMap(step => step.content || [])
        .filter(item => item.type === "text")
        .map(item => item.text)
        .join("\n");

      return json({
        reply: reply || "Belum ada jawaban dari AI."
      });

    } catch (error) {
      return json({
        error: "Terjadi kesalahan pada server.",
        details: error.message
      }, 500);
    }
  }
};
