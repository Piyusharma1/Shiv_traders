function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" }
  });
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
    await env.BUCKET.put(key, await file.arrayBuffer(), {
      httpMetadata: { contentType: file.type || "image/webp" }
    });

    return json({ ok: true, url: `/api/images/${key}` });
  } catch (e) {
    return json({ error: e.message }, 500);
  }
}
