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

    // PDF GENERATOR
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
          .replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
          .replace(/[–—]/g, "-").replace(/[•●▪◦]/g, "-")
          .replace(/[^\u0009\u000A\u000D\u0020-\u00FF]/g, "")
          .replace(/\t/g, "    ");

        const cleanTitle = cleanText(title);
        let cleanContent = cleanText(content);

        cleanContent = cleanContent.replace(
          /^##\s+DAFTAR ISI\s*$[\s\S]*?(?=^##\s+|^#\s+|$)/im,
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

        let lines = cleanContent.split(/\r?\n/);

        // Ambil naskah sebenarnya, bukan outline awal.
        const forewordIndex = lines.findIndex(line =>
          /^\s*#{1,6}\s*KATA PENGANTAR\s*#*\s*$/i.test(line)
        );

        if (forewordIndex > 0) {
          lines = lines.slice(forewordIndex);
        }

        // Hapus daftar isi yang masih tersisip dalam naskah.
        const tocStart = lines.findIndex(line =>
          /^\s*#{1,6}\s*DAFTAR ISI\s*#*\s*$/i.test(line)
        );

        if (tocStart >= 0) {
          let tocEnd = tocStart + 1;

          while (
            tocEnd < lines.length &&
            !/^\s*#{1,6}\s+/.test(lines[tocEnd])
          ) {
            tocEnd++;
          }

          lines.splice(tocStart, tocEnd - tocStart);
        }

        function parseLine(raw) {
          let text = raw.trim(), level = 0;
          const m = text.match(/^(#{1,6})\s*(.*)$/);

          if (m) {
            level = m[1].length;
            text = m[2].trim();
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
          return /^\d+(\.\d+)*[\s.)-]+/.test(text) || /^SUBBAB\b/i.test(text);
        }

        // Buat daftar heading dari isi buku.
        let lastHeadingKey = "";
        const headings = [];

        for (const raw of lines) {
          const p = parseLine(raw);

          if (!p.text || !(p.level > 0 || isChapter(p.text) || isSubheading(p.text))) {
            continue;
          }

          const key = p.text.toLocaleLowerCase("id-ID").replace(/\s+/g, " ");

          if (key === lastHeadingKey) continue;

          lastHeadingKey = key;

          headings.push({
            title: p.text.slice(0, 120),
            chapter: isChapter(p.text)
          });
        }

        // Susun daftar isi dengan judul panjang yang bisa membungkus.
        const tocEntries = headings.map(entry => {
          const indent = entry.chapter ? 0 : 16;
          const size = entry.chapter ? 10 : 9;
          const selectedFont = entry.chapter ? bold : font;
          const maxWidth = CW - indent - 48;
          const words = entry.title.split(/\s+/);
          const wrapped = [];
          let current = "";

          for (const word of words) {
            const candidate = current ? current + " " + word : word;

            if (
              selectedFont.widthOfTextAtSize(candidate, size) > maxWidth &&
              current
            ) {
              wrapped.push(current);
              current = word;
            } else {
              current = candidate;
            }
          }

          if (current) wrapped.push(current);

          return {
            ...entry,
            indent,
            size,
            selectedFont,
            wrapped,
            height: Math.max(19, wrapped.length * 11 + 5)
          };
        });

        const tocPageLayouts = [];
        let tocLayout = [], tocUsed = 0;

        for (const entry of tocEntries) {
          if (tocLayout.length && tocUsed + entry.height > 650) {
            tocPageLayouts.push(tocLayout);
            tocLayout = [];
            tocUsed = 0;
          }

          tocLayout.push(entry);
          tocUsed += entry.height;
        }

        if (tocLayout.length || !tocPageLayouts.length) {
          tocPageLayouts.push(tocLayout);
        }

        const tocPageCount = tocPageLayouts.length;

        // COVER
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
        let line = "";

        for (const word of titleWords) {
          const test = line ? line + " " + word : word;

          if (bold.widthOfTextAtSize(test, 29) > 455) {
            if (line) coverLines.push(line);
            line = word;
          } else {
            line = test;
          }
        }

        if (line) coverLines.push(line);

        let coverY = 575;

        for (const t of coverLines.slice(0, 6)) {
          cover.drawText(t, {
            x: M, y: coverY, size: 29, font: bold, color: rgb(1, 1, 1)
          });

          coverY -= 42;
        }

        cover.drawText("Panduan Praktis", {
          x: M,
          y: coverY - 20,
          size: 13,
          font,
          color: rgb(0.8, 0.85, 0.9)
        });

        cover.drawText("Dibuat dengan OneWorld AI", {
          x: M, y: 85, size: 11, font, color: rgb(0.75, 0.8, 0.85)
        });

        // TOC PAGES
        const tocPages = [];

        for (let i = 0; i < tocPageCount; i++) {
          const toc = pdf.addPage([W, H]);
          tocPages.push(toc);

          toc.drawText(
            i === 0 ? "DAFTAR ISI" : "DAFTAR ISI (LANJUTAN)",
            { x: M, y: 775, size: 23, font: bold, color: navy }
          );

          toc.drawRectangle({
            x: M, y: 755, width: 105, height: 3, color: teal
          });
        }

        // BODY
        let page, y;

        function newPage() {
          page = pdf.addPage([W, H]);
          y = 755;

          page.drawText(cleanTitle.slice(0, 100), {
            x: M, y: 810, size: 9, font, color: gray
          });

          page.drawRectangle({
            x: M, y: 795, width: CW, height: 1, color: light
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

          for (let word of words) {
            if (selectedFont.widthOfTextAtSize(word, size) > maxWidth) {
              flush();

              let part = "";
              let chunks = [];

              for (const char of word) {
                if (selectedFont.widthOfTextAtSize(part + char, size) > maxWidth) {
                  if (part) chunks.push(part);
                  part = char;
                } else {
                  part += char;
                }
              }

              if (part) chunks.push(part);

              for (const chunk of chunks) {
                drawLine(chunk, size, selectedFont, color, indent);
              }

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

        for (const raw of lines) {
          const p = parseLine(raw), text = p.text;

          if (!text) {
            y -= 7;
            continue;
          }

          const chapter = isChapter(text);
          const subheading = isSubheading(text);
          const heading = p.level > 0 || chapter || subheading;

          if (heading) {
            const key = text.toLocaleLowerCase("id-ID").replace(/\s+/g, " ");

            if (key === lastBodyHeadingKey) continue;

            lastBodyHeadingKey = key;

            const size = chapter ? 17 : (p.level >= 3 || subheading ? 12 : 14);
            const indent = chapter ? 0 : 8;

            ensureSpace(size + 35);

            if (chapter) {
              y -= 12;

              page.drawRectangle({
                x: M, y: y - 7, width: 4, height: 30, color: teal
              });
            }

            actualHeadings.push({
              title: text.slice(0, 120),
              page: pdf.getPageCount(),
              chapter,
              key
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
            drawWrapped(text, 11, font, dark);
            y -= 5;
          }
        }

        // Hubungkan heading daftar isi dengan nomor halaman sebenarnya.
        const pageQueues = new Map();

        for (const item of actualHeadings) {
          if (!pageQueues.has(item.key)) {
            pageQueues.set(item.key, []);
          }

          pageQueues.get(item.key).push(item.page);
        }

        const pageQueueIndexes = new Map();

        for (let p = 0; p < tocPages.length; p++) {
          const toc = tocPages[p];
          let tocY = 715;
          const entries = tocPageLayouts[p] || [];

          for (const entry of entries) {
            const key = entry.title.toLocaleLowerCase("id-ID").replace(/\s+/g, " ");
            const queue = pageQueues.get(key) || [];
            const queueIndex = pageQueueIndexes.get(key) || 0;
            const pageNumber = queue[queueIndex] ?? "";

            if (queue.length) {
              pageQueueIndexes.set(key, queueIndex + 1);
            }

            entry.wrapped.forEach((line, lineIndex) => {
              toc.drawText(line, {
                x: M + entry.indent,
                y: tocY,
                size: entry.size,
                font: entry.selectedFont,
                color: entry.chapter ? navy : gray
              });

              if (lineIndex === 0 && pageNumber !== "") {
                toc.drawText(String(pageNumber), {
                  x: W - M - 25,
                  y: tocY,
                  size: 9,
                  font,
                  color: gray
                });
              }

              tocY -= 11;
            });

            tocY -= 5;
          }
        }

        // Nomor halaman PDF.
        const allPages = pdf.getPages();

        allPages.forEach((p, index) => {
          if (index === 0) return;

          p.drawRectangle({
            x: M, y: 48, width: CW, height: 1, color: light
          });

          p.drawText("OneWorld Digital", {
            x: M, y: 29, size: 8, font, color: gray
          });

          p.drawText(`${index + 1} / ${allPages.length}`, {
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

    // GEMINI CHAT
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
Jika diminta membuat isi e-book, tulis konten siap terbit dan jangan memasukkan percakapan pembuka seperti "Tentu, berikut..." ke dalam konten.`;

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
