function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function onRequestPost({ request, env }) {
  const pass = env.ADMIN_PASSWORD;
  const auth = request.headers.get("Authorization") || "";
  if (!pass || auth !== `Bearer ${pass}`) {
    return json({ error: "Unauthorized" }, 401);
  }

  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!file) return json({ error: "No file provided" }, 400);

    const safeName = (file.name || "image.webp").replace(/[^a-zA-Z0-9._-]/g, "_");
    const key = `${Date.now()}-${safeName}`;
    const b64 = arrayBufferToBase64(await file.arrayBuffer());

    await env.DB.prepare(
      "INSERT OR REPLACE INTO images (key, content_type, data) VALUES (?, ?, ?)"
    ).bind(key, file.type || "image/webp", b64).run();

    return json({ ok: true, url: `/api/images/${key}` });
  } catch (e) {
    return json({ error: e.message }, 500);
  }
}
