// Shared helpers for both pages
const $ = id => document.getElementById(id);
function el(parent, tag, content, cls) {
  const e = parent.appendChild(document.createElement(tag));
  if (content !== undefined) e.textContent = content;
  if (cls) e.className = cls;
  return e;
}
function button(parent, label, onclick, cls) {
  const b = el(parent, "button", label, cls);
  b.type = "button";
  b.onclick = onclick;
  return b;
}
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
};
async function api(url, body, headers = {}) {
  const r = await fetch(url, body ? { method: "POST", headers, body: JSON.stringify(body) } : { headers });
  const data = await r.json();
  if (!r.ok) throw Object.assign(new Error(data.error), { status: r.status });
  return data;
}
const itemText = o => o.items.map(i => i.name + " × " + i.qty).join(", ");
document.body.classList.toggle("dark", !!store.get("dark"));
$("theme").onclick = () => store.set("dark", document.body.classList.toggle("dark"));
