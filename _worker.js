const CATEGORIES = [
  "All",
  "Mini Pump Spare Parts",
  "Starter Spare Parts",
  "Running & Starting Capacitors",
  "Submersible & Openwell Panel",
  "Digital Meter",
  "Other"
];

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store"
    }
  });
}

function checkAuth(request, env) {
  const pass = env.ADMIN_PASSWORD;
  if (!pass) return false;
  const auth = request.headers.get("Authorization") || "";
  return auth === `Bearer ${pass}`;
}

function rowToProduct(r) {
  const p = {
    id: r.id,
    name: r.name,
    category: r.category,
    image: r.image || "",
    note: r.note || "",
    variants: JSON.parse(r.variants || "[]")
  };
  const tables = JSON.parse(r.tables || "[]");
  if (tables.length) p.tables = tables;
  return p;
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

async function handleProducts(request, env) {
  if (request.method === "GET") {
    try {
      const { results } = await env.DB.prepare(
        "SELECT id, name, category, image, note, variants, tables, sort_order FROM products ORDER BY sort_order ASC, id ASC"
      ).all();
      return json({
        categories: CATEGORIES,
        products: (results || []).map(rowToProduct)
      });
    } catch (e) {
      return json({ error: e.message }, 500);
    }
  }

  if (request.method === "POST") {
    if (!checkAuth(request, env)) {
      return json({ error: "Unauthorized — invalid admin password" }, 401);
    }
    try {
      const body = await request.json();
      const action = body.action;

      if (action === "seed") {
        const items = Array.isArray(body.products) ? body.products : [];
        const stmts = [env.DB.prepare("DELETE FROM products")];
        items.forEach((p, idx) => {
          stmts.push(
            env.DB.prepare(
              "INSERT INTO products (name, category, image, note, variants, tables, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)"
            ).bind(
              p.name,
              p.category,
              p.image || "",
              p.note || "",
              JSON.stringify(p.variants || []),
              JSON.stringify(p.tables || (p.table ? [p.table] : [])),
              idx
            )
          );
        });
        await env.DB.batch(stmts);
        return json({ ok: true, count: items.length });
      }

      if (action === "save") {
        const p = body.product;
        if (!p || !p.name || !p.category) return json({ error: "Name and category required" }, 400);
        const variants = JSON.stringify(p.variants || []);
        const tables = JSON.stringify(p.tables || []);

        if (p.id) {
          await env.DB.prepare(
            "UPDATE products SET name = ?, category = ?, image = ?, note = ?, variants = ?, tables = ? WHERE id = ?"
          ).bind(p.name, p.category, p.image || "", p.note || "", variants, tables, p.id).run();
          return json({ ok: true, id: p.id });
        } else {
          const minRow = await env.DB.prepare("SELECT COALESCE(MIN(sort_order), 1) - 1 AS next_order FROM products").first();
          const res = await env.DB.prepare(
            "INSERT INTO products (name, category, image, note, variants, tables, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)"
          ).bind(p.name, p.category, p.image || "", p.note || "", variants, tables, minRow.next_order).run();
          return json({ ok: true, id: res.meta.last_row_id });
        }
      }

      if (action === "delete") {
        await env.DB.prepare("DELETE FROM products WHERE id = ?").bind(body.id).run();
        return json({ ok: true });
      }

      if (action === "reorder") {
        const ids = Array.isArray(body.ids) ? body.ids : [];
        const stmts = ids.map((id, idx) =>
          env.DB.prepare("UPDATE products SET sort_order = ? WHERE id = ?").bind(idx, id)
        );
        if (stmts.length) await env.DB.batch(stmts);
        return json({ ok: true });
      }

      return json({ error: "Unknown action" }, 400);
    } catch (e) {
      return json({ error: e.message }, 500);
    }
  }

  return new Response("Method not allowed", { status: 405 });
}

async function handleUpload(request, env) {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!checkAuth(request, env)) return json({ error: "Unauthorized" }, 401);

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

async function handleGetImage(key, env) {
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/api/products") return handleProducts(request, env);
    if (path === "/api/upload") return handleUpload(request, env);
    if (path.startsWith("/api/images/")) {
      return handleGetImage(decodeURIComponent(path.slice("/api/images/".length)), env);
    }

    return env.ASSETS.fetch(request);
  }
};
