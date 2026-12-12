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

    // ==================================
    // PDF GENERATOR ONEWORLD DIGITAL
    // ==================================

    if (request.method === "POST" && url.pathname === "/api/pdf") {
      try {
        const body = await request.json();

        const title = String(body.title || "Dokumen OneWorld");
        const content = String(body.content || "").trim();

        if (!content) {
          return json({ error: "Isi dokumen kosong." }, 400);
        }

        if (content.length > 180000) {
          return json({
            error: "Dokumen terlalu panjang. Silakan bagi menjadi beberapa bagian."
          }, 413);
        }

        const pdfDoc = await PDFDocument.create();

        const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
        const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

        const cleanText = (text) =>
          String(text || "")
            .normalize("NFKD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[“”]/g, '"')
            .replace(/[‘’]/g, "'")
            .replace(/[–—]/g, "-")
            .replace(/[•●▪]/g, "-")
            .replace(/[^\x20-\x7E\n\r\t]/g, "?");

        const cleanTitle = cleanText(title);
        const cleanContent = cleanText(content);

        const pageWidth = 595;
        const pageHeight = 842;
        const margin = 50;
        const contentWidth = pageWidth - margin * 2;

        const fontSize = 11;
        const lineHeight = 17;

        const darkBlue = rgb(0.06, 0.12, 0.22);
        const cyan = rgb(0.1, 0.65, 0.75);
        const gray = rgb(0.35, 0.38, 0.42);

        // ==================================
        // DETEKSI JUDUL BAB DAN SUBBAB
        // ==================================

        const paragraphs = cleanContent.split(/\r?\n/);

        const isChapter = (text) =>
          /^(BAB\s+[IVXLCDM0-9]+|KATA PENGANTAR|PENDAHULUAN|KESIMPULAN|PENUTUP|DAFTAR PUSTAKA)\b/i.test(
            text.trim()
          );

        const isSubheading = (text) => {
          const t = text.trim();

          return (
            t.length > 0 &&
            t.length < 90 &&
            !/[.!?]$/.test(t) &&
            (/^\d+(\.\d+)*[\s.)-]+/.test(t) ||
              /^[A-Z][A-Z0-9\s:-]{3,}$/.test(t))
          );
        };

        const tocEntries = [];

        for (const paragraph of paragraphs) {
          const text = paragraph.trim();

          if (text && (isChapter(text) || isSubheading(text))) {
            tocEntries.push({
              title: text.slice(0, 100),
              chapter: isChapter(text)
            });
          }
        }

        // Maksimal 32 entri per halaman daftar isi.
        const tocPagesCount = Math.max(
          1,
          Math.ceil(tocEntries.length / 32)
        );

        // ==================================
        // COVER
        // ==================================

        const cover = pdfDoc.addPage([pageWidth, pageHeight]);

        cover.drawRectangle({
          x: 0,
          y: 0,
          width: pageWidth,
          height: pageHeight,
          color: darkBlue
        });

        cover.drawRectangle({
          x: 0,
          y: 0,
          width: 12,
          height: pageHeight,
          color: cyan
        });

        cover.drawText("ONEWORLD DIGITAL", {
          x: 55,
          y: 690,
          size: 16,
          font: boldFont,
          color: rgb(0.3, 0.85, 0.9)
        });

        const titleWords = cleanTitle.split(/\s+/);
        const coverLines = [];
        let coverLine = "";

        for (const word of titleWords) {
          const test = coverLine
            ? coverLine + " " + word
            : word;

          if (boldFont.widthOfTextAtSize(test, 30) > 470) {
            if (coverLine) coverLines.push(coverLine);
            coverLine = word;
          } else {
            coverLine = test;
          }
        }

        if (coverLine) coverLines.push(coverLine);

        let coverY = 570;

        for (const line of coverLines) {
          if (coverY < 250) break;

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

        // ==================================
        // HALAMAN DAFTAR ISI
        // ==================================

        const tocPages = [];

        for (let i = 0; i < tocPagesCount; i++) {
          const tocPage = pdfDoc.addPage([
            pageWidth,
            pageHeight
          ]);

          tocPages.push(tocPage);

          tocPage.drawText("DAFTAR ISI", {
            x: margin,
            y: 770,
            size: 23,
            font: boldFont,
            color: darkBlue
          });

          tocPage.drawRectangle({
            x: margin,
            y: 750,
            width: 100,
            height: 3,
            color: cyan
          });
        }

        // ==================================
        // HALAMAN ISI DOKUMEN
        // ==================================

        let page = null;
        let y = 0;

        const startContentPage = () => {
          page = pdfDoc.addPage([
            pageWidth,
            pageHeight
          ]);

          y = pageHeight - 75;

          page.drawText(cleanTitle.slice(0, 100), {
            x: margin,
            y: 805,
            size: 9,
            font,
            color: gray
          });

          page.drawRectangle({
            x: margin,
            y: 790,
            width: contentWidth,
            height: 1,
            color: rgb(0.85, 0.85, 0.85)
          });
        };

        const newPage = () => {
          startContentPage();
        };

        startContentPage();

        const actualEntries = [];

        const drawWrappedText = (
          text,
          size,
          selectedFont,
          color,
          indent = 0
        ) => {
          const words = text.split(/\s+/);
          let line = "";

          for (let word of words) {
            let testLine = line
              ? line + " " + word
              : word;

            while (
              selectedFont.widthOfTextAtSize(
                testLine,
                size
              ) > contentWidth - indent
            ) {
              if (line) {
                if (y < 65) newPage();

                page.drawText(line, {
                  x: margin + indent,
                  y,
                  size,
                  font: selectedFont,
                  color
                });

                y -= size + 5;
                line = "";
              } else {
                let part = "";

                for (const char of word) {
                  if (
                    selectedFont.widthOfTextAtSize(
                      part + char,
                      size
                    ) > contentWidth - indent
                  ) {
                    break;
                  }

                  part += char;
                }

                if (!part) break;

                if (y < 65) newPage();

                page.drawText(part, {
                  x: margin + indent,
                  y,
                  size,
                  font: selectedFont,
                  color
                });

                y -= size + 5;
                word = word.slice(part.length);
                testLine = word;
              }
            }

            line = line
              ? line + " " + word
              : word;
          }

          if (line) {
            if (y < 65) newPage();

            page.drawText(line, {
              x: margin + indent,
              y,
              size,
              font: selectedFont,
              color
            });

            y -= size + 5;
          }
        };

        for (const paragraph of paragraphs) {
          const text = paragraph.trim();

          if (!text) {
            y -= 8;

            if (y < 65) newPage();

            continue;
          }

          if (isChapter(text)) {
            if (y < 140) newPage();

            y -= 12;

            actualEntries.push({
              title: text.slice(0, 100),
              page: pdfDoc.getPageCount(),
              chapter: true
            });

            drawWrappedText(
              text,
              16,
              boldFont,
              darkBlue
            );

            y -= 12;

          } else if (isSubheading(text)) {
            if (y < 100) newPage();

            actualEntries.push({
              title: text.slice(0, 100),
              page: pdfDoc.getPageCount(),
              chapter: false
            });

            drawWrappedText(
              text,
              12,
              boldFont,
              rgb(0.1, 0.35, 0.5),
              5
            );

            y -= 5;

          } else {
            drawWrappedText(
              text,
              fontSize,
              font,
              rgb(0.12, 0.12, 0.12)
            );

            y -= 5;
          }
        }

        // ==================================
        // ISI DAFTAR ISI DENGAN NOMOR HALAMAN
        // ==================================

        const entriesPerPage = 32;

        for (let p = 0; p < tocPages.length; p++) {
          const tocPage = tocPages[p];

          let tocY = 715;

          const start = p * entriesPerPage;
          const end = Math.min(
            start + entriesPerPage,
            actualEntries.length
          );

          for (let i = start; i < end; i++) {
            const entry = actualEntries[i];

            const actualPageNumber = entry.page;

            const indent = entry.chapter ? 0 : 18;
            const size = entry.chapter ? 10 : 9;

            const maxTitleWidth =
              contentWidth - indent - 45;

            let entryTitle = entry.title;

            while (
              font.widthOfTextAtSize(
                entryTitle,
                size
              ) > maxTitleWidth &&
              entryTitle.length > 5
            ) {
              entryTitle = entryTitle.slice(0, -1);
            }

            if (entryTitle !== entry.title) {
              entryTitle = entryTitle.trim() + "...";
            }

            tocPage.drawText(entryTitle, {
              x: margin + indent,
              y: tocY,
              size,
              font: entry.chapter ? boldFont : font,
              color: entry.chapter ? darkBlue : gray
            });

            const numberText = String(actualPageNumber);

            tocPage.drawText(numberText, {
              x: pageWidth - margin - 25,
              y: tocY,
              size: 9,
              font,
              color: gray
            });

            tocY -= 19;
          }
        }

        // ==================================
        // NOMOR HALAMAN DAN FOOTER
        // ==================================

        const allPages = pdfDoc.getPages();

        allPages.forEach((pdfPage, index) => {
          if (index === 0) return;

          const pageNumber = `${index + 1} / ${allPages.length}`;

          pdfPage.drawRectangle({
            x: margin,
            y: 45,
            width: contentWidth,
            height: 1,
            color: rgb(0.85, 0.85, 0.85)
          });

          pdfPage.drawText("OneWorld Digital", {
            x: margin,
            y: 28,
            size: 8,
            font,
            color: gray
          });

          pdfPage.drawText(pageNumber, {
            x: pageWidth - margin - 60,
            y: 28,
            size: 9,
            font,
            color: gray
          });
        });

        const pdfBytes = await pdfDoc.save();

        const safeTitle = title
          .replace(/[^a-z0-9-_]/gi, "_")
          .slice(0, 60);

        return new Response(pdfBytes, {
          headers: {
            ...cors,
            "Content-Type": "application/pdf",
            "Content-Disposition":
              `attachment; filename="${safeTitle || "OneWorld"}.pdf"`
          }
        });

      } catch (error) {
        return json({
          error: "Gagal membuat PDF.",
          details: error.message
        }, 500);
      }
    }

    // ==================================
    // GEMINI CHAT - JANGAN HAPUS
    // ==================================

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
