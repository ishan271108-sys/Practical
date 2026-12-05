let pin = "", data, source;
const call = (url, body) => api(url, body, { "x-pin": pin });

async function act(url, body) {
  try { await call(url, body); $("msg").textContent = ""; await load(); }
  catch (e) { $("msg").textContent = e.message; }
}

async function load() {
  data = await call("/api/staff");
  $("login").hidden = true; $("dash").hidden = false;
  const { orders, menu } = data;
  const day = t => new Date(t).toDateString();
  const today = orders.filter(o => day(o.orderedAt) === day(Date.now()));
  const rated = orders.filter(o => o.rating);
  const sales = list => list.filter(o => o.status === "Collected").reduce((s, o) => s + o.total, 0);

  $("stats").textContent = "";
  [["Orders today", today.length],
   ["Sales today", "Rs " + sales(today)],
   ["Pending", orders.filter(o => ["Received", "Preparing"].includes(o.status)).length],
   ["Average rating", rated.length ? (rated.reduce((s, o) => s + o.rating, 0) / rated.length).toFixed(1) + " ★" : "-"]]
    .forEach(([label, value]) => el(el($("stats"), "div", label, "card stat"), "b", value));

  $("board").textContent = "";
  const next = { Received: "Preparing", Preparing: "Ready", Ready: "Collected" };
  for (const status in next) {
    const list = orders.filter(o => o.status === status);
    const col = el($("board"), "div", undefined, "col");
    el(col, "b", `${status} (${list.length})`);
    list.forEach(o => {
      const c = el(col, "div", undefined, "card");
      el(c, "h3", `#${o.token} · ${o.name} (${o.userId})`);
      el(c, "div", `${itemText(o)} · Rs ${o.total}`);
      if (o.pickup) el(c, "div", "⏰ Pickup " + o.pickup);
      if (o.note) el(c, "div", "📝 " + o.note);
      button(c, "Mark " + next[status], () => act("/api/staff/status", { token: o.token, status: next[status] }));
      if (status !== "Ready") button(c, "Cancel", () =>
        confirm("Cancel order #" + o.token + "?") && act("/api/staff/status", { token: o.token, status: "Cancelled" }), "alt");
    });
  }

  const week = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return d; });
  const totals = week.map(d => sales(orders.filter(o => day(o.orderedAt) === d.toDateString())));
  const max = Math.max(1, ...totals);
  $("chart").textContent = "";
  week.forEach((d, i) => {
    const b = el($("chart"), "div", undefined, "bar");
    el(b, "span", totals[i]);
    el(b, "div").style.height = (totals[i] / max * 100) + "px";
    el(b, "span", d.toLocaleDateString("en-IN", { weekday: "short" }));
  });

  $("items").textContent = "";
  menu.forEach(m => {
    const row = el($("items"), "div", `${m.icon} ${m.name} · Rs ${m.price} `);
    button(row, m.available ? "In stock" : "Sold out", () => act("/api/staff/item", { id: m.id, available: !m.available }), m.available ? "" : "alt");
    button(row, "Change price", () => {
      const price = prompt("New price for " + m.name, m.price);
      if (price) act("/api/staff/item", { id: m.id, name: m.name, price: Number(price) });
    }, "alt");
    button(row, "Delete", () => confirm("Delete " + m.name + "?") && act("/api/staff/delete", { id: m.id }), "alt");
  });
}

$("login").onsubmit = async e => {
  e.preventDefault();
  pin = $("pin").value;
  try {
    await load();
    $("msg").textContent = "";
    source = source || Object.assign(new EventSource("/api/events"), { onmessage: () => load() });
  } catch (err) { $("msg").textContent = err.message; }
};
$("add").onsubmit = async e => {
  e.preventDefault();
  await act("/api/staff/item", { name: $("n").value, price: Number($("pr").value), mins: Number($("mi").value), category: $("ca").value });
  if (!$("msg").textContent) $("add").reset();
};
$("csv").onclick = () => {
  const cell = v => { let s = String(v ?? ""); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const rows = [["Token", "ID", "Name", "Items", "Total", "Status", "Ordered", "Pickup", "Rating", "Note"],
    ...data.orders.map(o => [o.token, o.userId, o.name, itemText(o), o.total, o.status,
      new Date(o.orderedAt).toLocaleString("en-IN"), o.pickup, o.rating || "", o.note])];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + rows.map(r => r.map(cell).join(",")).join("\n")], { type: "text/csv" }));
  a.download = "canteen_records.csv"; a.click();
};
