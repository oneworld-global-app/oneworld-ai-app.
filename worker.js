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
