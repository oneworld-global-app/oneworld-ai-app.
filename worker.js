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
      headers: { ...cors, "Content-Type": "application/json; charset=utf-8" }
    });

    if (request.method === "OPTIONS") return new Response(null, { headers: cors });

    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return json({ status: "ok", app: "OneWorld" });
    }

    // =========================================================
    // PDF GENERATOR - OneWorld Digital
    // =========================================================
    if (request.method === "POST" && url.pathname === "/api/pdf") {
      try {
        const body = await request.json();
        const title = String(body.title || "Dokumen OneWorld").trim();
        let content = String(body.content || "").trim();

        if (!content) return json({ error: "Isi dokumen kosong." }, 400);
        if (content.length > 180000) {
          return json({ error: "Dokumen terlalu panjang. Silakan bagi menjadi beberapa bagian." }, 413);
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
        let cleanContent = cleanText(content);

        // Hapus daftar isi buatan AI.
        cleanContent = cleanContent.replace(
          /^\s*#{0,6}\s*DAFTAR ISI(?:\s*\(LANJUTAN\))?\s*#*\s*$[\s\S]*?(?=^\s*(?:#{1,6}\s*)?(?:KATA\s+PENGANTAR|BAB\s+[IVXLCDM0-9]+|PENDAHULUAN)\b|$)/im,
          ""
        );

        const pdf = await PDFDocument.create();
        const font = await pdf.embedFont(StandardFonts.Helvetica);
        const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

        const W = 595, H = 842, M = 52, CW = W - M * 2;
        const navy = rgb(0.035, 0.075, 0.16);
        const teal = rgb(0.05, 0.68, 0.76);
        const dark = rgb(0.13, 0.16, 0.22);
        const gray = rgb(0.43, 0.47, 0.53);
        const light = rgb(0.87, 0.90, 0.93);
        const white = rgb(1, 1, 1);

        let lines = cleanContent.split(/\r?\n/);

        const forewordIndex = lines.findIndex(line =>
          /^\s*#{0,6}\s*KATA\s+PENGANTAR\s*#*\s*$/i.test(line.trim())
        );

        if (forewordIndex > 0) {
          lines = lines.slice(forewordIndex);
        }

        // Hapus daftar isi yang tersisip dalam naskah.
        for (let i = 0; i < lines.length; i++) {
          if (/^\s*#{0,6}\s*DAFTAR ISI(?:\s*\(LANJUTAN\))?\s*#*\s*$/i.test(lines[i].trim())) {
            let end = i + 1;
            while (end < lines.length && !/^\s*(?:#{1,6}\s*)?(?:KATA\s+PENGANTAR|BAB\s+[IVXLCDM0-9]+|PENDAHULUAN)\b/i.test(lines[end].trim())) {
              end++;
            }
            lines.splice(i, end - i);
            i--;
          }
        }

        // Hapus pengantar kedua jika AI mengulanginya.
        const firstForeword = lines.findIndex(line =>
          /^\s*#{0,6}\s*KATA\s+PENGANTAR\s*#*\s*$/i.test(line.trim())
        );

        if (firstForeword >= 0) {
          const secondForeword = lines.findIndex((line, index) =>
            index > firstForeword &&
            /^\s*#{0,6}\s*KATA\s+PENGANTAR\s*#*\s*$/i.test(line.trim())
          );

          if (secondForeword >= 0) {
            const nextChapter = lines.findIndex((line, index) =>
              index > secondForeword &&
              /^\s*#{0,6}\s*BAB\s+[IVXLCDM0-9]+\b/i.test(line.trim())
            );

            if (nextChapter > secondForeword) {
              let removeStart = secondForeword;
              if (removeStart > 0 && lines[removeStart - 1].trim() && !lines[removeStart - 1].trim().startsWith("#")) {
                removeStart--;
              }
              lines.splice(removeStart, nextChapter - removeStart);
            }
          }
        }

        function parseLine(raw) {
          let text = String(raw || "").trim();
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
            .replace(/^\s*[-*]\s+/, "")
            .trim();

          return { text, level };
        }

        function isMajorSection(text) {
          const value = String(text || "").replace(/\s+/g, " ").trim();

          if (/^(KATA\s+PENGANTAR|BAB\s+[IVXLCDM0-9]+\s*[:.-]?|CHAPTER\s+[IVXLCDM0-9]+\s*[:.-]?|PENDAHULUAN|KESIMPULAN|PENUTUP|DAFTAR\s+PUSTAKA|LAMPIRAN)\b/i.test(value)) {
            if (/^KESIMPULAN\s+(?:BAB|BAGIAN)\b/i.test(value)) return false;
            return true;
          }

          return /^(MENEMUKAN IDE DAN VALIDASI PASAR|MEMBANGUN ASET DIGITAL UTAMA|STRATEGI PEMASARAN DAN PENJUALAN ONLINE|EVALUASI, ANALISIS, DAN SKALA USAHA)$/i.test(value);
        }

        function normalizeKey(text) {
          return text.toLocaleLowerCase("id-ID")
            .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
            .replace(/[：:]/g, ":")
            .replace(/\s+/g, " ").trim();
        }

        // Buat daftar isi dari judul yang benar-benar ditemukan.
        const tocEntries = [];
        const seenToc = new Set();
        let finalConclusion = null;

        for (const raw of lines) {
          const parsed = parseLine(raw);
          if (!parsed.text || !isMajorSection(parsed.text)) continue;

          const key = normalizeKey(parsed.text);

          if (key === "kesimpulan") {
            finalConclusion = { title: parsed.text.slice(0, 100), key };
            continue;
          }

          if (seenToc.has(key)) continue;

          seenToc.add(key);
          tocEntries.push({ title: parsed.text.slice(0, 100), key });
        }

        if (finalConclusion) tocEntries.push(finalConclusion);

        // Tata letak daftar isi.
        const tocPageLayouts = [];
        let currentTocPage = [];
        let tocUsed = 0;
        const TOC_MAX_HEIGHT = 640;

        for (const entry of tocEntries) {
          const maxWidth = CW - 58;
          const size = 10;
          const words = entry.title.split(/\s+/);
          const wrapped = [];
          let current = "";

          for (const word of words) {
            const candidate = current ? current + " " + word : word;

            if (bold.widthOfTextAtSize(candidate, size) > maxWidth && current) {
              wrapped.push(current);
              current = word;
            } else {
              current = candidate;
            }
          }

          if (current) wrapped.push(current);

          const height = Math.max(22, wrapped.length * 13 + 8);
          const prepared = { ...entry, wrapped, height };

          if (currentTocPage.length && tocUsed + height > TOC_MAX_HEIGHT) {
            tocPageLayouts.push(currentTocPage);
            currentTocPage = [];
            tocUsed = 0;
          }

          currentTocPage.push(prepared);
          tocUsed += height;
        }

        if (currentTocPage.length || tocPageLayouts.length === 0) {
          tocPageLayouts.push(currentTocPage);
        }

        const tocPageCount = tocPageLayouts.length;

        // =====================================================
        // COVER
        // =====================================================
        const cover = pdf.addPage([W, H]);

        cover.drawRectangle({
          x: 0, y: 0, width: W, height: H, color: navy
        });

        cover.drawRectangle({
          x: 0, y: 0, width: 13, height: H, color: teal
        });

        cover.drawText("ONEWORLD DIGITAL", {
          x: M, y: 730, size: 17, font: bold, color: teal
        });

        cover.drawRectangle({
          x: M, y: 710, width: 110, height: 3, color: teal
        });

        const titleWords = cleanTitle.split(/\s+/);
        const coverLines = [];
        let coverLine = "";

        for (const word of titleWords) {
          const test = coverLine ? coverLine + " " + word : word;

          if (bold.widthOfTextAtSize(test, 29) > 455 && coverLine) {
            coverLines.push(coverLine);
            coverLine = word;
          } else {
            coverLine = test;
          }
        }

        if (coverLine) coverLines.push(coverLine);

        let coverSize = 29;

        while (coverLines.length * (coverSize + 13) > 390 && coverSize > 19) {
          coverSize -= 1;
        }

        let coverY = 575;

        for (const textLine of coverLines) {
          cover.drawText(textLine, {
            x: M,
            y: coverY,
            size: coverSize,
            font: bold,
            color: white
          });

          coverY -= coverSize + 13;
        }

        cover.drawText("Panduan Praktis", {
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

        // =====================================================
        // DAFTAR ISI
        // =====================================================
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

        // =====================================================
        // ISI DOKUMEN
        // =====================================================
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
          if (y - height < 70) newPage();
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

        function drawWrapped(text, size, selectedFont, color, indent = 0) {
          const maxWidth = CW - indent;
          const words = text.split(/\s+/);
          let current = "";

          const flush = () => {
            if (current) {
              drawLine(current, size, selectedFont, color, indent);
              current = "";
            }
          };

          for (const word of words) {
            if (selectedFont.widthOfTextAtSize(word, size) > maxWidth) {
              flush();

              let part = "";

              for (const char of word) {
                if (selectedFont.widthOfTextAtSize(part + char, size) > maxWidth && part) {
                  drawLine(part, size, selectedFont, color, indent);
                  part = char;
                } else {
                  part += char;
                }
              }

              if (part) drawLine(part, size, selectedFont, color, indent);
              continue;
            }

            const test = current ? current + " " + word : word;

            if (selectedFont.widthOfTextAtSize(test, size) > maxWidth) {
              flush();
              current = word;
            } else {
              current = test;
            }
          }

          flush();
        }

        newPage();

        const actualHeadings = [];
        let lastBodyHeadingKey = "";
        const seenBodyMajor = new Set();

        for (const raw of lines) {
          const parsed = parseLine(raw);
          const text = parsed.text;

          if (!text) {
            y -= 7;
            continue;
          }

          const chapter = isMajorSection(text);

          const subheading = parsed.level > 0 ||
            /^\d+(\.\d+)*[\s.)-]+/.test(text) ||
            /^SUBBAB\b/i.test(text);

          const heading = chapter || subheading;

          if (heading) {
            const key = normalizeKey(text);

            if (key === lastBodyHeadingKey) continue;

            lastBodyHeadingKey = key;

            if (chapter && seenBodyMajor.has(key)) continue;

            if (chapter) seenBodyMajor.add(key);

            const size = chapter ? 17 : (parsed.level >= 3 ? 12 : 14);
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

            if (chapter) {
              actualHeadings.push({
                title: text,
                key,
                page: pdf.getPageCount()
              });
            }

            drawWrapped(
              text,
              size,
              bold,
              chapter ? navy : rgb(0.12, 0.35, 0.48),
              indent
            );

            y -= chapter ? 14 : 7;
          } else {
            drawWrapped(text, 11, font, dark);
            y -= 5;
          }
        }

        // =====================================================
        // NOMOR HALAMAN DAFTAR ISI
        // =====================================================
        const actualPageMap = new Map();

        for (const item of actualHeadings) {
          if (item.key === "kesimpulan") {
            actualPageMap.set(item.key, item.page);
          } else if (!actualPageMap.has(item.key)) {
            actualPageMap.set(item.key, item.page);
          }
        }

        for (let p = 0; p < tocPages.length; p++) {
          const toc = tocPages[p];
          let tocY = 715;
          const entries = tocPageLayouts[p] || [];

          for (const entry of entries) {
            const pageNumber = actualPageMap.get(entry.key) || "";

            for (let i = 0; i < entry.wrapped.length; i++) {
              const lineText = entry.wrapped[i];

              toc.drawText(lineText, {
                x: M,
                y: tocY,
                size: 10,
                font: bold,
                color: navy
              });

              if (i === 0 && pageNumber !== "") {
                toc.drawText(String(pageNumber), {
                  x: W - M - 25,
                  y: tocY,
                  size: 10,
                  font,
                  color: gray
                });
              }

              tocY -= 13;
            }

            tocY -= 8;
          }
        }

        // =====================================================
        // FOOTER DAN NOMOR HALAMAN
        // =====================================================
        const allPages = pdf.getPages();

        allPages.forEach((pdfPage, index) => {
          if (index === 0) return;

          pdfPage.drawRectangle({
            x: M,
            y: 48,
            width: CW,
            height: 1,
            color: light
          });

          pdfPage.drawText("OneWorld Digital", {
            x: M,
            y: 29,
            size: 8,
            font,
            color: gray
          });

          pdfPage.drawText(`${index + 1} / ${allPages.length}`, {
            x: W - M - 60,
            y: 29,
            size: 9,
            font,
            color: gray
          });
        });

        const bytes = await pdf.save();

        const safeTitle = cleanTitle
          .replace(/[^a-z0-9-_]/gi, "_")
          .slice(0, 60) || "OneWorld";

        return new Response(bytes, {
          headers: {
            ...cors,
            "Content-Type": "application/pdf",
            "Content-Disposition": `attachment; filename="${safeTitle}.pdf"`,
            "Cache-Control": "no-store",
            "X-OneWorld-PDF-Pages": String(pdf.getPageCount()),
            "X-OneWorld-TOC-Entries": String(tocEntries.length)
          }
        });

      } catch (error) {
        return json({
          error: "Gagal membuat PDF.",
          details: error.message
        }, 500);
      }
    }

    // =========================================================
    // GEMINI CHAT
    // =========================================================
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

      const systemInstruction = `Kamu adalah OneWorld AI, asisten AI untuk membantu membuat produk digital, riset pasar, strategi bisnis, pemasaran, dan belajar teknologi.
Jawab dengan bahasa pengguna. Bersikap ramah, jelas, praktis, dan jujur. Jangan mengarang hasil pekerjaan atau sumber. Utamakan solusi gratis. Jangan mengaku telah melakukan tindakan eksternal yang belum dilakukan.

ATURAN KHUSUS DOKUMEN/EBOOK: Jika pengguna meminta ebook, buku, panduan, atau dokumen panjang, hasilkan naskah yang siap dimasukkan ke PDF. Jangan menulis kalimat pembuka percakapan. Jangan membuat DAFTAR ISI karena daftar isi akan dibuat otomatis oleh sistem PDF. Gunakan tepat satu KATA PENGANTAR, lalu judul bab berurutan dengan format Markdown # BAB I: Judul, # BAB II: Judul, dan seterusnya. Gunakan ## untuk subjudul dan ### untuk sub-subjudul. Jangan menghilangkan nomor atau judul bab. Untuk permintaan 5 bab, buat tepat BAB I sampai BAB V, masing-masing dengan beberapa subbab, penjelasan, contoh konkret, dan langkah praktis. Jangan mengulang judul bab, kata pengantar, atau kesimpulan. Jangan membuat judul bab sebagai teks biasa tanpa awalan #. Akhiri dengan satu # KESIMPULAN. Pastikan seluruh bab selesai sebelum mengakhiri jawaban.`;

      const models = ["gemini-3.5-flash-lite", "gemini-3.5-flash"];
      let response = null;
      let result = null;
      let lastError = null;

      for (const model of models) {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            response = await fetch(
              "https://generativelanguage.googleapis.com/v1beta/interactions",
              {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "x-goog-api-key": env.GEMINI_API_KEY
                },
                body: JSON.stringify({
                  model,
                  generation_config: { thinking_level: "low" },
                  system_instruction: systemInstruction,
                  input: message
                })
              }
            );

            const responseText = await response.text();

            try {
              result = responseText ? JSON.parse(responseText) : {};
            } catch {
              result = {
                error: {
                  message: responseText || "Respons Gemini tidak valid."
                }
              };
            }

            if (response.ok) {
              lastError = null;
              break;
            }

            lastError = {
              status: response.status,
              details: result?.error?.message || result
            };

            const retryable = [408, 500, 502, 503, 504].includes(response.status);

            if (!retryable) break;

          } catch (error) {
            lastError = {
              status: 0,
              details: error.message
            };
          }

          if (
            attempt === 0 &&
            lastError &&
            [0, 408, 500, 502, 503, 504].includes(lastError.status)
          ) {
            await new Promise(resolve => setTimeout(resolve, 1200));
          } else {
            break;
          }
        }

        if (response && response.ok) break;

        if (
          lastError &&
          ![0, 408, 500, 502, 503, 504].includes(lastError.status)
        ) {
          break;
        }
      }

      if (!response || !response.ok) {
        const status = lastError?.status || response?.status || 502;

        return json({
          error: status === 429
            ? "Batas permintaan Gemini tercapai. Coba lagi beberapa saat atau periksa kuota API."
            : "Gemini sedang sibuk atau tidak dapat dijangkau. Silakan coba lagi beberapa saat.",
          status,
          details: lastError?.details || "Tidak ada detail tambahan.",
          attemptedModels: models
        }, 502);
      }

      const texts = [];

      if (Array.isArray(result.steps)) {
        for (const step of result.steps) {
          if (step.type === "model_output" && Array.isArray(step.content)) {
            for (const item of step.content) {
              if (item.type === "text" && item.text) {
                texts.push(item.text);
              }
            }
          }
        }
      }

      if (!texts.length && Array.isArray(result.outputs)) {
        for (const item of result.outputs) {
          if (item.type === "text" && item.text) {
            texts.push(item.text);
          }
        }
      }

      if (!texts.length && typeof result.output_text === "string") {
        texts.push(result.output_text);
      }

      if (!texts.length && typeof result.text === "string") {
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
