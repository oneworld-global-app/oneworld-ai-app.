export default {
  async fetch(request, env) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Expose-Headers": "Content-Disposition"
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

    // HEALTH CHECK
    if (url.pathname === "/api/health") {
      return json({
        status: "ok",
        app: "OneWorld",
        features: ["AI Chat", "PDF Generator"]
      });
    }

    // PDF GENERATOR
    if (request.method === "POST" && url.pathname === "/api/pdf") {
      try {
        const body = await request.json();

        const title = String(body.title || "OneWorld Document");
        const content = String(body.content || "");

        if (!content.trim()) {
          return json({
            error: "Isi dokumen masih kosong."
          }, 400);
        }

        if (content.length > 200000) {
          return json({
            error: "Dokumen terlalu panjang."
          }, 413);
        }

        const encoder = new TextEncoder();

        const cleanText = (text) =>
          String(text)
            .normalize("NFKD")
            .replace(/[^\x20-\x7E]/g, "?");

        const escapePdf = (text) =>
          cleanText(text).replace(/([\\()])/g, "\\$1");

        const wrapText = (text, max = 85) => {
          const words = cleanText(text).split(/\s+/);
          const lines = [];
          let line = "";

          for (const word of words) {
            if (!word) continue;

            if (line && (line + " " + word).length > max) {
              lines.push(line);
              line = word;
            } else {
              line = line ? line + " " + word : word;
            }
          }

          if (line) lines.push(line);
          return lines;
        };

        const allLines = [
          ...wrapText(title, 75),
          "",
          ...content.split(/\r?\n/).flatMap(line =>
            line.trim() ? wrapText(line) : [""]
          )
        ];

        const pages = [];

        for (let i = 0; i < allLines.length; i += 45) {
          pages.push(allLines.slice(i, i + 45));
        }

        const objects = [];

        objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";

        objects[3] =
          "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";

        const pageRefs = [];

        pages.forEach((lines, index) => {
          const pageId = 4 + index * 2;
          const streamId = pageId + 1;

          pageRefs.push(`${pageId} 0 R`);

          let stream = "BT\n/F1 11 Tf\n50 790 Td\n14 TL\n";

          lines.forEach((line, lineIndex) => {
            if (lineIndex === 0 && index === 0) {
              stream += "/F1 18 Tf\n";
            }

            if (lineIndex === 1 && index === 0) {
              stream += "/F1 11 Tf\n";
            }

            stream += `(${escapePdf(line)}) Tj\nT*\n`;
          });

          stream += "ET";

          const streamLength = encoder.encode(stream).length;

          objects[pageId] =
            `<< /Type /Page /Parent 2 0 R ` +
            `/MediaBox [0 0 595 842] ` +
            `/Resources << /Font << /F1 3 0 R >> >> ` +
            `/Contents ${streamId} 0 R >>`;

          objects[streamId] =
            `<< /Length ${streamLength} >>\n` +
            `stream\n${stream}\nendstream`;
        });

        objects[2] =
          `<< /Type /Pages /Kids [${pageRefs.join(" ")}] ` +
          `/Count ${pages.length} >>`;

        let pdf = "%PDF-1.4\n";
        const offsets = [0];

        for (let i = 1; i < objects.length; i++) {
          offsets[i] = encoder.encode(pdf).length;

          pdf += `${i} 0 obj\n`;
          pdf += `${objects[i]}\n`;
          pdf += "endobj\n";
        }

        const xrefOffset = encoder.encode(pdf).length;

        pdf += `xref\n0 ${objects.length}\n`;
        pdf += "0000000000 65535 f \n";

        for (let i = 1; i < objects.length; i++) {
          pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
        }

        pdf += "trailer\n";
        pdf += `<< /Size ${objects.length} /Root 1 0 R >>\n`;
        pdf += "startxref\n";
        pdf += `${xrefOffset}\n`;
        pdf += "%%EOF";

        const bytes = encoder.encode(pdf);

        const filename = title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
          .slice(0, 60) || "oneworld-document";

        return new Response(bytes, {
          status: 200,
          headers: {
            ...cors,
            "Content-Type": "application/pdf",
            "Content-Disposition":
              `attachment; filename="${filename}.pdf"`,
            "Content-Length": String(bytes.length),
            "Cache-Control": "no-store"
          }
        });

      } catch (error) {
        console.error("PDF ERROR:", error);

        return json({
          error: "Gagal membuat PDF.",
          details: String(error.message || error)
        }, 500);
      }
    }

    // AI CHAT
    if (request.method !== "POST" || url.pathname !== "/api/chat") {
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
          error: "API Key Gemini belum terpasang."
        }, 500);
      }

      const response = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": env.GEMINI_API_KEY
          },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{
                text: `Kamu adalah OneWorld AI, asisten kecerdasan buatan global.

Nama: OneWorld AI.
Tujuan: Membantu semua orang di seluruh dunia.
Kamu bukan aliansi maskapai penerbangan.

Kemampuan:
1. Menjawab pertanyaan.
2. Membantu belajar.
3. Menerjemahkan berbagai bahasa.
4. Membantu pekerjaan dan kreativitas.
5. Membantu membuat ide produk digital.

Aturan:
- Jawab menggunakan bahasa pengguna.
- Bersikap ramah dan sopan.
- Berikan jawaban yang jelas dan akurat.`
              }]
            },
            contents: [{
              role: "user",
              parts: [{ text: message }]
            }]
          }),
          signal: AbortSignal.timeout(30000)
        }
      );

      const raw = await response.text();

      let result;

      try {
        result = JSON.parse(raw);
      } catch {
        result = { message: raw };
      }

      if (!response.ok) {
        console.error("GEMINI ERROR:", JSON.stringify(result));

        return json({
          error: "Gemini API Error",
          details: result,
          httpStatus: response.status
        }, 502);
      }

      const reply = result.candidates?.[0]?.content?.parts
        ?.map(part => part.text || "")
        .join("");

      if (!reply) {
        return json({
          error: "Gemini tidak memberikan jawaban.",
          details: result.promptFeedback || null
        }, 502);
      }

      return json({
        status: "success",
        app: "OneWorld",
        reply
      });

    } catch (error) {
      console.error("SERVER ERROR:", error);

      return json({
        error: "Terjadi kesalahan pada server.",
        details: String(error.message || error)
      }, 500);
    }
  }
};
