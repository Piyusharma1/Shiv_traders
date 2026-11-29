export async function onRequestGet({ params, env }) {
  const key = Array.isArray(params.path) ? params.path.join("/") : params.path;
  if (!key) return new Response("Not found", { status: 404 });

  const row = await env.DB.prepare(
    "SELECT content_type, data FROM images WHERE key = ?"
  ).bind(key).first();

  if (!row) return new Response("Not found", { status: 404 });

  const binary = atob(row.data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return new Response(bytes, {
    headers: {
      "Content-Type": row.content_type || "image/webp",
      "Cache-Control": "public, max-age=31536000, immutable"
    }
  });
}
