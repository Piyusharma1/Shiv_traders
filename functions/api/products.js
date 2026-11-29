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

export async function onRequestGet({ env }) {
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

export async function onRequestPost({ request, env }) {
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
