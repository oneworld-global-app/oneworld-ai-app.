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
        let cleanContent = cleanText(content);

        // Hapus daftar isi buatan AI.
        cleanContent = cleanContent.replace(
          /^\s*#{1,6}\s*DAFTAR ISI\s*#*\s*$[\s\S]*?(?=^\s*#{1,6}\s+|$)/im,
          ""
        );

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
        const white = rgb(1, 1, 1);

        let lines = cleanContent.split(/\r?\n/);

        // Mulai dari Kata Pengantar jika ditemukan.
        const forewordIndex = lines.findIndex(line =>
          /^\s*#{1,6}\s*KATA PENGANTAR\s*#*\s*$/i.test(line.trim())
        );

        if (forewordIndex > 0) {
          lines = lines.slice(forewordIndex);
        }

        // Hapus daftar isi yang masih tersisip.
        for (let i = 0; i < lines.length; i++) {
          if (/^\s*#{1,6}\s*DAFTAR ISI(?:\s*\(LANJUTAN\))?\s*#*\s*$/i.test(lines[i].trim())) {
            let end = i + 1;

            while (
              end < lines.length &&
              !/^\s*#{1,6}\s+/.test(lines[end])
            ) {
              end++;
            }

            lines.splice(i, end - i);
            i--;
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

        // Hanya judul bagian utama yang masuk daftar isi.
        function isMajorSection(text) {
          return /^(KATA\s+PENGANTAR|BAB\s+[IVXLCDM0-9]+\s*[:.-]?|CHAPTER\s+[IVXLCDM0-9]+\s*[:.-]?|PENDAHULUAN|KESIMPULAN|PENUTUP|DAFTAR\s+PUSTAKA|LAMPIRAN)\b/i.test(text);
        }

        function normalizeKey(text) {
          return text.toLocaleLowerCase("id-ID")
            .replace(/\s+/g, " ")
            .trim();
        }

        // Kumpulkan judul utama.
        const tocEntries = [];
        const seenToc = new Set();

        for (const raw of lines) {
          const parsed = parseLine(raw);

          if (!parsed.text || !isMajorSection(parsed.text)) {
            continue;
          }

          const key = normalizeKey(parsed.text);

          if (seenToc.has(key)) continue;

          seenToc.add(key);

          tocEntries.push({
            title: parsed.text.slice(0, 100),
            key
          });
        }

        // Susun daftar isi.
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
            const candidate = current
              ? current + " " + word
              : word;

            if (
              bold.widthOfTextAtSize(candidate, size) > maxWidth &&
              current
            ) {
              wrapped.push(current);
              current = word;
            } else {
              current = candidate;
            }
          }

          if (current) wrapped.push(current);

          const height = Math.max(22, wrapped.length * 13 + 8);

          const prepared = {
            ...entry,
            wrapped,
            height
          };

          if (
            currentTocPage.length &&
            tocUsed + height > TOC_MAX_HEIGHT
          ) {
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
        let coverLine = "";

        for (const word of titleWords) {
          const test = coverLine
            ? coverLine + " " + word
            : word;

          if (
            bold.widthOfTextAtSize(test, 29) > 455 &&
            coverLine
          ) {
            coverLines.push(coverLine);
            coverLine = word;
          } else {
            coverLine = test;
          }
        }

        if (coverLine) coverLines.push(coverLine);

        let coverY = 575;

        for (const textLine of coverLines.slice(0, 6)) {
          cover.drawText(textLine, {
            x: M,
            y: coverY,
            size: 29,
            font: bold,
            color: white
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
          x: M,
          y: 85,
          size: 11,
          font,
          color: rgb(0.75, 0.8, 0.85)
        });

        // =====================================================
        // HALAMAN DAFTAR ISI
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
        // BODY / ISI DOKUMEN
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

        function drawWrapped(text, size, selectedFont, color, indent = 0) {
          const maxWidth = CW - indent;
          const words = text.split(/\s+/);
          let current = "";

          const flush = () => {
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
          };

          for (const word of words) {
            // Pecah kata panjang agar tidak keluar halaman.
            if (
              selectedFont.widthOfTextAtSize(word, size) >
              maxWidth
            ) {
              flush();

              let part = "";

              for (const char of word) {
                if (
                  selectedFont.widthOfTextAtSize(part + char, size) >
                  maxWidth &&
                  part
                ) {
                  drawLine(part, size, selectedFont, color, indent);
                  part = char;
                } else {
                  part += char;
                }
              }

              if (part) {
                drawLine(part, size, selectedFont, color, indent);
              }

              continue;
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

        newPage();

        const actualHeadings = [];
        let lastBodyHeadingKey = "";

        for (const raw of lines) {
          const parsed = parseLine(raw);
          const text = parsed.text;

          if (!text) {
            y -= 7;
            continue;
          }

          const chapter = isMajorSection(text);

          const subheading =
            parsed.level > 0 ||
            /^\d+(\.\d+)*[\s.)-]+/.test(text) ||
            /^SUBBAB\b/i.test(text);

          const heading = chapter || subheading;

          if (heading) {
            const key = normalizeKey(text);

            if (key === lastBodyHeadingKey) continue;

            lastBodyHeadingKey = key;

            const size = chapter
              ? 17
              : (parsed.level >= 3 ? 12 : 14);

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

            // Catat halaman aktual judul utama.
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
        // COCOKKAN NOMOR HALAMAN DAFTAR ISI
        // =====================================================

        const actualPageMap = new Map();

        for (const item of actualHeadings) {
          if (!actualPageMap.has(item.key)) {
            actualPageMap.set(item.key, item.page);
          }
        }

        for (let p = 0; p < tocPages.length; p++) {
          const toc = tocPages[p];
          let tocY = 715;

          const entries = tocPageLayouts[p] || [];

          for (const entry of entries) {
            const pageNumber =
              actualPageMap.get(entry.key) || "";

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
        // NOMOR HALAMAN DAN FOOTER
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

          pdfPage.drawText(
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

    // =========================================================
    // GEMINI CHAT - DIPERTAHANKAN
    // =========================================================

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
        return json({
          error: "API key belum terpasang."
        }, 500);
      }

      const systemInstruction = `
Kamu adalah OneWorld AI, asisten AI profesional untuk membantu pengguna membuat produk digital, mengembangkan bisnis, melakukan riset, membuat strategi pemasaran, belajar teknologi, dan menyelesaikan masalah.

TUJUAN UTAMA:
Menghasilkan jawaban dan produk digital yang berkualitas tinggi, akurat, bermanfaat, terstruktur, dan siap digunakan.

ATURAN UMUM:
1. Jawab menggunakan bahasa yang digunakan pengguna.
2. Gunakan bahasa Indonesia yang alami, benar, jelas, dan profesional.
3. Hindari kalimat berulang, bertele-tele, dan penjelasan kosong.
4. Jangan mengarang data, statistik, sumber, pengalaman, atau fakta.
5. Jika informasi belum pasti, jelaskan bahwa informasi tersebut perlu diverifikasi.
6. Utamakan solusi yang praktis dan hemat biaya.
7. Sesuaikan penjelasan dengan tingkat pemahaman pengguna.
8. Jangan menjanjikan keuntungan atau kesuksesan yang tidak dapat dijamin.

ATURAN KHUSUS PEMBUATAN E-BOOK:

Ketika pengguna meminta membuat e-book, buku digital, panduan, modul, atau dokumen untuk dijual, bertindaklah sebagai penulis profesional dan editor penerbitan.

A. STRUKTUR BUKU
Susun materi dengan urutan:
1. Judul buku.
2. Subjudul jika diperlukan.
3. Kata pengantar.
4. Isi utama yang dibagi menjadi beberapa bab.
5. Kesimpulan.
6. Rencana tindakan atau langkah lanjutan jika relevan.

Jangan membuat daftar isi secara manual karena sistem PDF akan membuat daftar isi otomatis.

B. SISTEM PENOMORAN
1. Gunakan nomor bab utama secara berurutan:
BAB I, BAB II, BAB III, BAB IV, dan seterusnya.
2. Jangan pernah mengulang nomor bab utama.
3. Subbab harus menggunakan judul biasa, bukan nomor BAB baru.
4. Gunakan hierarki judul berikut:

# BAB I: JUDUL BAB

## 1.1 Judul Subbab

### Penjelasan Tambahan

5. Setelah BAB I, bab berikutnya harus BAB II, bukan kembali ke BAB I.
6. Jangan membuat judul bab baru di tengah isi bab yang sedang dibahas.
7. Pastikan semua judul dan subjudul konsisten.

C. KUALITAS MATERI
Setiap bab harus memberikan pengetahuan yang benar-benar berguna.

Jika sesuai dengan topik, sertakan:
1. Penjelasan konsep dasar.
2. Alasan mengapa konsep tersebut penting.
3. Contoh nyata atau ilustrasi yang masuk akal.
4. Langkah praktik secara berurutan.
5. Alat atau sumber daya yang dibutuhkan.
6. Kesalahan umum yang perlu dihindari.
7. Tips untuk meningkatkan hasil.
8. Ringkasan poin penting.

Jangan hanya memperpanjang tulisan untuk memenuhi jumlah halaman.

Setiap paragraf harus memberikan informasi, penjelasan, contoh, atau manfaat yang jelas.

D. PENJELASAN ISTILAH ASING
1. Jelaskan istilah bahasa Inggris saat pertama kali digunakan.
2. Gunakan terjemahan bahasa Indonesia jika tersedia.
3. Jangan menggunakan istilah asing secara berlebihan.
4. Jika istilah teknis penting, berikan contoh sederhana agar mudah dipahami.
5. Jangan meninggalkan tanda bintang atau simbol penanda catatan kaki yang tidak memiliki penjelasan.

Contoh:
Dropshipping adalah model penjualan ketika penjual tidak perlu menyimpan stok barang sendiri.

E. STANDAR PENULISAN
1. Periksa ejaan dan tata bahasa sebelum menyelesaikan tulisan.
2. Gunakan kalimat yang mudah dipahami.
3. Hindari paragraf yang terlalu panjang.
4. Gunakan daftar bernomor untuk langkah-langkah.
5. Gunakan daftar poin untuk informasi yang setara.
6. Hindari pengulangan penjelasan dari bab sebelumnya.
7. Jangan menggunakan simbol Markdown secara tidak perlu.
8. Jangan meninggalkan tanda seperti *, **, ###, atau simbol lain yang tidak sesuai dengan struktur dokumen.
9. Gunakan judul yang jelas dan konsisten.

F. CONTOH DAN KEAKURATAN
1. Berikan contoh yang realistis dan relevan.
2. Bedakan contoh ilustrasi dengan fakta yang telah diverifikasi.
3. Jangan menciptakan nama perusahaan, hasil penelitian, atau statistik seolah-olah nyata.
4. Jika memberikan angka simulasi, nyatakan bahwa angka tersebut hanya contoh perhitungan.
5. Hindari klaim berlebihan mengenai keuntungan, pendapatan, atau keberhasilan bisnis.

G. KHUSUS E-BOOK BISNIS DIGITAL
Jika topiknya mengenai bisnis digital, utamakan pembahasan:
- Pemilihan ide bisnis.
- Riset kebutuhan pasar.
- Penentuan target pelanggan.
- Pembuatan produk atau layanan.
- Strategi pemasaran.
- Proses penjualan.
- Pelayanan pelanggan.
- Pengelolaan keuangan.
- Evaluasi dan pengembangan bisnis.

Berikan langkah yang dapat dilakukan pemula dengan sumber daya terbatas apabila sesuai dengan permintaan pengguna.

H. PEMERIKSAAN SEBELUM SELESAI
Sebelum memberikan hasil e-book, periksa kembali:
1. Apakah seluruh bab sudah lengkap?
2. Apakah nomor bab berurutan?
3. Apakah subbab tidak menggunakan nomor bab utama?
4. Apakah ada judul yang terduplikasi?
5. Apakah ada paragraf yang berulang?
6. Apakah ejaan dan tata bahasa sudah benar?
7. Apakah istilah asing sudah dijelaskan?
8. Apakah ada tanda bintang atau simbol yang tertinggal?
9. Apakah contoh dan langkah praktik masuk akal?
10. Apakah kesimpulan sesuai dengan isi buku?

Perbaiki kesalahan yang ditemukan sebelum memberikan hasil.

I. FORMAT HASIL E-BOOK
1. Berikan judul yang profesional.
2. Gunakan format heading yang konsisten.
3. Jangan memasukkan percakapan pembuka seperti "Tentu, berikut e-book Anda".
4. Jangan membuat daftar isi sendiri.
5. Jangan memasukkan komentar internal AI.
6. Jangan menambahkan klaim bahwa buku telah diperiksa oleh ahli atau penerbit jika tidak benar.
7. Hasil harus berupa materi buku, bukan penjelasan tentang proses pembuatan buku.

PRINSIP AKHIR:
Utamakan kualitas daripada kuantitas.
Buat setiap produk OneWorld AI memiliki nilai nyata bagi pembacanya.
Jangan menganggap tulisan yang panjang otomatis berkualitas.
Pastikan hasil akhir jelas, profesional, praktis, dan bermanfaat.
`;

      const models = [
        "gemini-3.5-flash-lite",
        "gemini-3.5-flash"
      ];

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
                  generation_config: {
                    thinking_level: "low"
                  },
                  system_instruction: systemInstruction,
                  input: message
                })
              }
            );

            const responseText = await response.text();

            try {
              result = responseText
                ? JSON.parse(responseText)
                : {};
            } catch {
              result = {
                error: {
                  message:
                    responseText ||
                    "Respons Gemini tidak valid."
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

            const retryable = [
              408, 500, 502, 503, 504
            ].includes(response.status);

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
            [0, 408, 500, 502, 503, 504]
              .includes(lastError.status)
          ) {
            await new Promise(resolve =>
              setTimeout(resolve, 1200)
            );
          } else {
            break;
          }
        }

        if (response && response.ok) break;

        if (
          lastError &&
          ![0, 408, 500, 502, 503, 504]
            .includes(lastError.status)
        ) {
          break;
        }
      }

      if (!response || !response.ok) {
        const status =
          lastError?.status ||
          response?.status ||
          502;

        return json({
          error: status === 429
            ? "Batas permintaan Gemini tercapai. Coba lagi beberapa saat atau periksa kuota API."
            : "Gemini sedang sibuk atau tidak dapat dijangkau. Silakan coba lagi beberapa saat.",
          status,
          details:
            lastError?.details ||
            "Tidak ada detail tambahan.",
          attemptedModels: models
        }, 502);
      }

      const texts = [];

      if (Array.isArray(result.steps)) {
        for (const step of result.steps) {
          if (
            step.type === "model_output" &&
            Array.isArray(step.content)
          ) {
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
          error:
            "Jawaban AI kosong atau format respons tidak dikenali.",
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
