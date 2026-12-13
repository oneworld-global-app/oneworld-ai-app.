import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export default {
  async fetch(request, env) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    };

    const json = (data, status = 200) => new Response(JSON.stringify(data), {
      status,
      headers: {
        ...cors,
        "Content-Type": "application/json; charset=utf-8"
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
    // PDF GENERATOR
    // =====================================

    if (request.method === "POST" && url.pathname === "/api/pdf") {
      try {
        const body = await request.json();

        const title = String(body.title || "Dokumen OneWorld").trim();
        let content = String(body.content || "").trim();

        if (!content) {
          return json({ error: "Isi dokumen kosong." }, 400);
        }

        if (content.length > 180000) {
          return json({
            error: "Dokumen terlalu panjang. Silakan bagi menjadi beberapa bagian."
          }, 413);
        }

        content = content
          .replace(/^\s*(?:Tentu!?|Baik!?|Berikut(?: adalah)?(?: draf| isi| e-book| buku)?[^:\n]*:?)\s*$/gim, "")
          .replace(/^\s*(?:Sebagai (?:AI|model bahasa)[^\n]*|Saya (?:adalah|akan) (?:AI|membantu)[^\n]*)\s*$/gim, "")
          .replace(/^\s*(?:Halo!? Saya siap membantu[^\n]*)\s*$/gim, "")
          .replace(/\n{3,}/g, "\n\n")
          .trim();

        const cleanText = value => String(value || "")
          .normalize("NFC")
          .replace(/[“”]/g, '"')
          .replace(/[‘’]/g, "'")
          .replace(/[–—]/g, "-")
          .replace(/[•●▪◦]/g, "-")
          .replace(/[^\u0009\u000A\u000D\u0020-\u00FF]/g, "")
          .replace(/\t/g, "    ");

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

          const match = text.match(/^(#{1,6})\s*(.*)$/);

          if (match) {
            level = match[1].length;
            text = match[2].trim();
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

        // =====================================
        // DETEKSI JUDUL
        // =====================================

        const headings = [];
        const headingKeys = new Set();

        for (const raw of lines) {
          const parsed = parseLine(raw);

          if (!parsed.text) continue;

          const heading =
            parsed.level > 0 ||
            isChapter(parsed.text) ||
            isSubheading(parsed.text);

          if (!heading) continue;

          const key = parsed.text.toLowerCase().replace(/\s+/g, " ");

          if (headingKeys.has(key)) continue;

          headingKeys.add(key);

          headings.push({
            title: parsed.text.slice(0, 120),
            chapter: isChapter(parsed.text)
          });
        }

        const rowsPerTocPage = 32;

        const tocPageCount = Math.max(
          1,
          Math.ceil(headings.length / rowsPerTocPage)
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

        const titleWords = cleanTitle.split(/\s+/);
        const coverLines = [];

        let titleLine = "";

        for (const word of titleWords) {
          const test = titleLine
            ? titleLine + " " + word
            : word;

          if (bold.widthOfTextAtSize(test, 29) > 455) {
            if (titleLine) coverLines.push(titleLine);
            titleLine = word;
          } else {
            titleLine = test;
          }
        }

        if (titleLine) coverLines.push(titleLine);

        let coverY = 575;

        for (const text of coverLines.slice(0, 6)) {
          cover.drawText(text, {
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
        // BODY PDF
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

        function drawLine(
          text,
          size,
          selectedFont,
          color,
          indent = 0
        ) {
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

        function drawWrapped(
          text,
          size,
          selectedFont,
          color,
          indent = 0
        ) {
          const maxWidth = CW - indent;
          const words = text.split(/\s+/);

          let current = "";

          function flush() {
            if (current) {
              drawLine(
                current,
                size,
                selectedFont,
                color,
                indent
              );

              current = "";
            }
          }

          for (const originalWord of words) {
            let word = originalWord;

            if (
              selectedFont.widthOfTextAtSize(word, size) >
              maxWidth
            ) {
              flush();

              let part = "";

              for (const char of word) {
                if (
                  selectedFont.widthOfTextAtSize(
                    part + char,
                    size
                  ) > maxWidth
                ) {
                  if (part) {
                    drawLine(
                      part,
                      size,
                      selectedFont,
                      color,
                      indent
                    );
                  }

                  part = char;
                } else {
                  part += char;
                }
              }

              word = part;
            }

            const test = current
              ? current + " " + word
              : word;

            if (
              selectedFont.widthOfTextAtSize(test, size) >
              maxWidth
            ) {
              flush();
              current = word;
            } else {
              current = test;
            }
          }

          flush();
        }

        // =====================================
        // TULIS SELURUH ISI
        // =====================================

        newPage();

        const actualHeadings = [];

        for (const raw of lines) {
          const parsed = parseLine(raw);
          const text = parsed.text;

          if (!text) {
            y -= 7;
            continue;
          }

          const chapter = isChapter(text);
          const subheading = isSubheading(text);

          const heading =
            parsed.level > 0 ||
            chapter ||
            subheading;

          if (heading) {
            const size = chapter
              ? 17
              : (parsed.level >= 3 || subheading ? 12 : 14);

            const indent = chapter ? 0 : 8;

            ensureSpace(size + 35);

            const headingPage = pdf.getPageCount();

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
              page: headingPage,
              chapter,
              level: parsed.level
            });

            drawWrapped(
              text,
              size,
              bold,
              chapter ? navy : rgb(0.12, 0.35, 0.48),
              indent
            );

            y -= chapter ? 14 : 7;

          } else {
            drawWrapped(
              text,
              11,
              font,
              dark
            );

            y -= 5;
          }
        }

        // =====================================
        // ISI DAFTAR ISI
        // =====================================

        for (let p = 0; p < tocPages.length; p++) {
          const toc = tocPages[p];

          let tocY = 715;

          const start = p * rowsPerTocPage;

          const end = Math.min(
            start + rowsPerTocPage,
            actualHeadings.length
          );

          for (let i = start; i < end; i++) {
            const entry = actualHeadings[i];

            const indent = entry.chapter ? 0 : 16;

            const size = entry.chapter ? 10 : 9;

            const maxWidth = CW - indent - 45;

            let label = entry.title;

            while (
              font.widthOfTextAtSize(label, size) >
              maxWidth &&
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

          p.drawText(
            `${index + 1} / ${allPages.length}`,
            {
              x: W - M - 60,
              y: 29,
              size: 9,
              font,
              color: gray
            }
          );
        });

        // =====================================
        // SIMPAN PDF
        // =====================================

        const bytes = await pdf.save();

        const safeTitle = cleanTitle
          .replace(/[^a-z0-9-_]/gi, "_")
          .slice(0, 60) || "OneWorld";

        return new Response(bytes, {
          headers: {
            ...cors,
            "Content-Type": "application/pdf",
            "Content-Disposition":
              `attachment; filename="${safeTitle}.pdf"`,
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
    // GEMINI CHAT
    // =====================================

    if (
      request.method !== "POST" ||
      url.pathname !== "/api/chat"
    ) {
      return json({ error: "Not found" }, 404);
    }

    try {
      const body = await request.json();

      const message = String(
        body.message || ""
      ).trim();

      if (!message) {
        return json({
          error: "Pesan masih kosong."
        }, 400);
      }

      if (!env.GEMINI_API_KEY) {
        return json({
          error: "API key belum terpasang."
        }, 500);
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

            system_instruction: `Kamu adalah OneWorld AI, asisten AI untuk membantu membuat produk digital, riset pasar, strategi bisnis, pemasaran, dan belajar teknologi.

Jawab dengan bahasa pengguna.
Bersikap ramah, jelas, praktis, dan jujur.
Jangan mengarang hasil pekerjaan atau sumber.
Utamakan solusi gratis.
Jangan mengaku telah melakukan tindakan eksternal yang belum dilakukan.

Jika diminta membuat isi e-book, tulis konten siap terbit dan jangan memasukkan percakapan pembuka seperti "Tentu, berikut..." ke dalam konten.`,

            input: message
          })
        }
      );

      const result = await response.json();

      if (!response.ok) {
        return json({
          error: "Gemini API Error",
          status: response.status,
          details: result?.error?.message || result
        }, 502);
      }

      // Ambil teks jawaban dari Interactions API.

      const texts = [];

      if (Array.isArray(result.steps)) {
        for (const step of result.steps) {
          if (
            step.type === "model_output" &&
            Array.isArray(step.content)
          ) {
            for (const item of step.content) {
              if (
                item.type === "text" &&
                item.text
              ) {
                texts.push(item.text);
              }
            }
          }
        }
      }

      if (
        !texts.length &&
        Array.isArray(result.outputs)
      ) {
        for (const item of result.outputs) {
          if (
            item.type === "text" &&
            item.text
          ) {
            texts.push(item.text);
          }
        }
      }

      if (
        !texts.length &&
        typeof result.output_text === "string"
      ) {
        texts.push(result.output_text);
      }

      if (
        !texts.length &&
        typeof result.text === "string"
      ) {
        texts.push(result.text);
      }

      const reply = texts.join("\n").trim();

      if (!reply) {
        return json({
          error: "Jawaban AI kosong atau format respons tidak dikenali.",
          details: {
            status: result.status || null,
            keys: Object.keys(result || {})
          }
        }, 502);
      }

      return json({ reply });

    } catch (error) {
      return json({
        error: "Terjadi kesalahan pada server.",
        details: error.message
      }, 500);
    }
  }
};
