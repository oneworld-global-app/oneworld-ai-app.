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
      return json({ status: "ok", app: "OneWorld" });
    }

    // =====================================
    // ONEWORLD DIGITAL PDF GENERATOR
    // =====================================

    if (request.method === "POST" && url.pathname === "/api/pdf") {
      try {
        const body = await request.json();
        const title = String(body.title || "Dokumen OneWorld").trim();
        const content = String(body.content || "").trim();

        if (!content) {
          return json({ error: "Isi dokumen kosong." }, 400);
        }

        if (content.length > 180000) {
          return json({
            error: "Dokumen terlalu panjang. Silakan bagi menjadi beberapa bagian."
          }, 413);
        }

        // Membersihkan karakter yang tidak didukung font standar.
        const cleanText = (value) =>
          String(value || "")
            .normalize("NFKD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[“”]/g, '"')
            .replace(/[‘’]/g, "'")
            .replace(/[–—]/g, "-")
            .replace(/[•●▪]/g, "-")
            .replace(/[^\x20-\x7E\n\r\t]/g, "?");

        const cleanTitle = cleanText(title);
        const cleanContent = cleanText(content);

        const pdf = await PDFDocument.create();

        const font = await pdf.embedFont(StandardFonts.Helvetica);
        const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

        const W = 595;
        const H = 842;
        const M = 52;
        const CW = W - M * 2;

        const navy = rgb(0.035, 0.075, 0.16);
        const teal = rgb(0.05, 0.68, 0.76);
        const dark = rgb(0.13, 0.16, 0.22);
        const gray = rgb(0.43, 0.47, 0.53);
        const light = rgb(0.87, 0.90, 0.93);

        const lines = cleanContent.split(/\r?\n/);

        function parseLine(raw) {
          let text = raw.trim();
          let level = 0;

          const markdown = text.match(/^(#{1,6})\s*(.*)$/);

          if (markdown) {
            level = markdown[1].length;
            text = markdown[2].trim();
          }

          text = text
            .replace(/\*\*(.*?)\*\*/g, "$1")
            .replace(/__(.*?)__/g, "$1")
            .replace(/\*(.*?)\*/g, "$1")
            .replace(/_(.*?)_/g, "$1")
            .replace(/~~(.*?)~~/g, "$1")
            .replace(/`(.*?)`/g, "$1")
            .trim();

          return { text, level };
        }

        function isChapter(text) {
          return /^(BAB\s+[IVXLCDM0-9]+|CHAPTER\s+[IVXLCDM0-9]+|KATA PENGANTAR|PENDAHULUAN|KESIMPULAN|PENUTUP|DAFTAR PUSTAKA|LAMPIRAN)\b/i.test(text);
        }

        function isSubheading(text) {
          return /^\d+(\.\d+)*[\s.)-]+/.test(text) ||
            /^SUBBAB\b/i.test(text);
        }

        const headings = [];

        for (const raw of lines) {
          const parsed = parseLine(raw);

          if (!parsed.text) continue;

          if (
            parsed.level > 0 ||
            isChapter(parsed.text) ||
            isSubheading(parsed.text)
          ) {
            headings.push({
              title: parsed.text.slice(0, 120),
              chapter: isChapter(parsed.text)
            });
          }
        }

        const ROWS_PER_TOC_PAGE = 32;

        const tocPageCount = Math.max(
          1,
          Math.ceil(headings.length / ROWS_PER_TOC_PAGE)
        );

        // =====================================
        // COVER
        // =====================================

        const cover = pdf.addPage([W, H]);

        cover.drawRectangle({
          x: 0,
          y: 0,
          width: W,
          height: H,
          color: navy
        });

        cover.drawRectangle({
          x: 0,
          y: 0,
          width: 13,
          height: H,
          color: teal
        });

        cover.drawText("ONEWORLD DIGITAL", {
          x: M,
          y: 730,
          size: 17,
          font: bold,
          color: teal
        });

        cover.drawRectangle({
          x: M,
          y: 710,
          width: 110,
          height: 3,
          color: teal
        });

        // Membungkus judul sampul.
        const titleWords = cleanTitle.split(/\s+/);
        const coverLines = [];
        let titleLine = "";

        for (const word of titleWords) {
          const test = titleLine ? titleLine + " " + word : word;

          if (bold.widthOfTextAtSize(test, 29) > 455) {
            if (titleLine) coverLines.push(titleLine);
            titleLine = word;
          } else {
            titleLine = test;
          }
        }

        if (titleLine) coverLines.push(titleLine);

        let coverY = 575;

        for (const line of coverLines) {
          if (coverY < 280) break;

          cover.drawText(line, {
            x: M,
            y: coverY,
            size: 29,
            font: bold,
            color: rgb(1, 1, 1)
          });

          coverY -= 42;
        }

        cover.drawText("Panduan Digital untuk Pemula", {
          x: M,
          y: coverY - 20,
          size: 13,
          font,
          color: rgb(0.8, 0.85, 0.9)
        });

        cover.drawText("Dibuat dengan OneWorld AI", {
          x: M,
          y: 85,
          size: 11,
          font,
          color: rgb(0.75, 0.8, 0.85)
        });

        // =====================================
        // DAFTAR ISI
        // =====================================

        const tocPages = [];

        for (let i = 0; i < tocPageCount; i++) {
          const toc = pdf.addPage([W, H]);
          tocPages.push(toc);

          toc.drawText(
            i === 0 ? "DAFTAR ISI" : "DAFTAR ISI (LANJUTAN)",
            {
              x: M,
              y: 775,
              size: 23,
              font: bold,
              color: navy
            }
          );

          toc.drawRectangle({
            x: M,
            y: 755,
            width: 105,
            height: 3,
            color: teal
          });
        }

        // =====================================
        // HALAMAN ISI
        // =====================================

        let page;
        let y;

        function newPage() {
          page = pdf.addPage([W, H]);
          y = 755;

          page.drawText(cleanTitle.slice(0, 100), {
            x: M,
            y: 810,
            size: 9,
            font,
            color: gray
          });

          page.drawRectangle({
            x: M,
            y: 795,
            width: CW,
            height: 1,
            color: light
          });
        }

        function ensureSpace(height) {
          if (y - height < 70) {
            newPage();
          }
        }

        function drawLine(text, size, selectedFont, color, indent = 0) {
          ensureSpace(size + 7);

          page.drawText(text, {
            x: M + indent,
            y,
            size,
            font: selectedFont,
            color
          });

          y -= size + 6;
        }

        // Membungkus teks dan menangani kata yang terlalu panjang.
        function drawWrapped(text, size, selectedFont, color, indent = 0) {
          const maxWidth = CW - indent;
          const words = text.split(/\s+/);

          let line = "";

          function flushLine() {
            if (!line) return;

            drawLine(line, size, selectedFont, color, indent);
            line = "";
          }

          for (let word of words) {
            if (selectedFont.widthOfTextAtSize(word, size) > maxWidth) {
              flushLine();

              let part = "";

              for (const char of word) {
                if (
                  selectedFont.widthOfTextAtSize(part + char, size) > maxWidth
                ) {
                  if (part) {
                    drawLine(part, size, selectedFont, color, indent);
                  }

                  part = char;
                } else {
                  part += char;
                }
              }

              word = part;
            }

            const test = line ? line + " " + word : word;

            if (
              selectedFont.widthOfTextAtSize(test, size) > maxWidth
            ) {
              flushLine();
              line = word;
            } else {
              line = test;
            }
          }

          flushLine();
        }

        newPage();

        const actualHeadings = [];

        for (const raw of lines) {
          const parsed = parseLine(raw);
          const text = parsed.text;

          if (!text) {
            y -= 8;
            continue;
          }

          const chapter = isChapter(text);
          const subheading = isSubheading(text);

          const heading =
            parsed.level > 0 || chapter || subheading;

          if (heading) {
            const size = chapter
              ? 17
              : parsed.level >= 3 || subheading
                ? 12
                : 14;

            const selectedFont = bold;
            const indent = chapter ? 0 : 8;

            ensureSpace(size + 35);

            if (chapter) {
              y -= 12;

              page.drawRectangle({
                x: M,
                y: y - 7,
                width: 4,
                height: 30,
                color: teal
              });
            }

            actualHeadings.push({
              title: text.slice(0, 120),
              page: pdf.getPageCount(),
              chapter
            });

            drawWrapped(
              text,
              size,
              selectedFont,
              chapter ? navy : rgb(0.12, 0.35, 0.48),
              indent
            );

            y -= chapter ? 14 : 7;

          } else {
            drawWrapped(text, 11, font, dark);
            y -= 7;
          }
        }

        // =====================================
        // MENGISI DAFTAR ISI
        // =====================================

        for (let p = 0; p < tocPages.length; p++) {
          const toc = tocPages[p];
          let tocY = 715;

          const start = p * ROWS_PER_TOC_PAGE;
          const end = Math.min(
            start + ROWS_PER_TOC_PAGE,
            actualHeadings.length
          );

          for (let i = start; i < end; i++) {
            const entry = actualHeadings[i];

            const indent = entry.chapter ? 0 : 16;
            const size = entry.chapter ? 10 : 9;
            const maxWidth = CW - indent - 45;

            let label = entry.title;

            while (
              font.widthOfTextAtSize(label, size) > maxWidth &&
              label.length > 8
            ) {
              label = label.slice(0, -1);
            }

            if (label !== entry.title) {
              label = label.trim() + "...";
            }

            toc.drawText(label, {
              x: M + indent,
              y: tocY,
              size,
              font: entry.chapter ? bold : font,
              color: entry.chapter ? navy : gray
            });

            toc.drawText(String(entry.page), {
              x: W - M - 25,
              y: tocY,
              size: 9,
              font,
              color: gray
            });

            tocY -= 19;
          }
        }

        // =====================================
        // FOOTER DAN NOMOR HALAMAN
        // =====================================

        const allPages = pdf.getPages();

        allPages.forEach((p, index) => {
          if (index === 0) return;

          p.drawRectangle({
            x: M,
            y: 48,
            width: CW,
            height: 1,
            color: light
          });

          p.drawText("OneWorld Digital", {
            x: M,
            y: 29,
            size: 8,
            font,
            color: gray
          });

          p.drawText(`${index + 1} / ${allPages.length}`, {
            x: W - M - 60,
            y: 29,
            size: 9,
            font,
            color: gray
          });
        });

        const pdfBytes = await pdf.save();

        const safeTitle = cleanTitle
          .replace(/[^a-z0-9-_]/gi, "_")
          .slice(0, 60);

        return new Response(pdfBytes, {
          headers: {
            ...cors,
            "Content-Type": "application/pdf",
            "Content-Disposition":
              `attachment; filename="${safeTitle || "OneWorld"}.pdf"`,
            "Cache-Control": "no-store"
          }
        });

      } catch (error) {
        return json({
          error: "Gagal membuat PDF.",
          details: error.message
        }, 500);
      }
    }

    // =====================================
    // GEMINI AI CHAT
    // =====================================

    if (
      request.method !== "POST" ||
      url.pathname !== "/api/chat"
    ) {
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

Identitas:
- Nama kamu OneWorld AI.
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
