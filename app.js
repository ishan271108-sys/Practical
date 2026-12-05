let user = store.get("user"), menu = [], cart = {}, category = "All", audio;
const alerted = new Set();
const call = (url, body) => api(url, body, { "x-session": user?.key });

function showScreen() {
  $("auth").hidden = !!user;
  $("app").hidden = $("logout").hidden = !user;
  $("who").textContent = user ? "Hi, " + user.name : "";
}
function logout() { user = null; cart = {}; store.set("user", null); showScreen(); }

function drawMenu() {
  $("cats").textContent = "";
  ["All", ...new Set(menu.map(m => m.category))].forEach(c =>
    button($("cats"), c, () => { category = c; drawMenu(); }, c === category ? "" : "alt"));
  const q = $("search").value.toLowerCase();
  $("menu").textContent = "";
  menu.filter(m => (category === "All" || m.category === category) && m.name.toLowerCase().includes(q)).forEach(m => {
    const c = el($("menu"), "div", undefined, "card food" + (m.available ? "" : " out"));
    el(c, "div", m.icon, "icon"); el(c, "b", m.name); el(c, "p", `Rs ${m.price} · ${m.mins} min`);
    if (!m.available) return el(c, "b", "Sold out");
    button(c, "−", () => change(m.id, -1), "alt");
    el(c, "b", cart[m.id] || 0);
    button(c, "+", () => change(m.id, 1));
  });
  drawCart();
}
function change(id, d) {
  cart[id] = Math.min(10, Math.max(0, (cart[id] || 0) + d));
  drawMenu();
}
function drawCart() {
  let total = 0;
  $("cart").textContent = "";
  for (const m of menu) {
    if (!m.available) delete cart[m.id];
    if (!cart[m.id]) continue;
    total += m.price * cart[m.id];
    el($("cart"), "div", `${m.name} × ${cart[m.id]} = Rs ${m.price * cart[m.id]}`);
  }
  el($("cart"), "h3", total ? "Total: Rs " + total : "Cart is empty");
}

function ring(token) {
  if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
  if (audio) [0, .35, .7].forEach(t => {
    const o = audio.createOscillator(); o.connect(audio.destination); o.frequency.value = 880;
    o.start(audio.currentTime + t); o.stop(audio.currentTime + t + .2);
  });
  if (window.Notification && Notification.permission === "granted") {
    try { new Notification("Your food is ready! Token #" + token); } catch (e) {}
  }
}

function drawOrders(orders) {
  $("active").textContent = $("history").textContent = "";
  for (const o of orders.slice().reverse()) {
    const done = ["Collected", "Cancelled"].includes(o.status);
    const c = el($(done ? "history" : "active"), "div", undefined, "card" + (o.status === "Ready" ? " ready" : ""));
    if (!done) {
      el(c, "div", "#" + o.token, "token");
      const steps = el(c, "div", undefined, "steps");
      const names = ["Received", "Preparing", "Ready", "Collected"];
      names.forEach((s, i) => el(steps, "span", s, i <= names.indexOf(o.status) ? "on" : ""));
      el(c, "b", o.status === "Ready" ? "🔔 Your food is ready! Show your token."
        : `Orders ahead: ${o.ahead} · About ${o.eta} min`);
    } else el(c, "b", `#${o.token} · ${o.status} · ${new Date(o.orderedAt).toLocaleString("en-IN")}`);
    el(c, "div", `${itemText(o)} · Rs ${o.total}` + (o.pickup ? ` · Pickup ${o.pickup}` : ""));
    if (o.status === "Received") button(c, "Cancel order", () => act("/api/cancel", { token: o.token }), "alt");
    if (done) button(c, "Order again", () => {
      cart = {};
      o.items.forEach(i => { if (menu.some(m => m.id === i.id && m.available)) cart[i.id] = i.qty; });
      drawMenu(); $("cart").scrollIntoView({ behavior: "smooth" });
    }, "alt");
    if (o.status === "Collected") {
      const stars = el(c, "div", "Rate: ");
      [1, 2, 3, 4, 5].forEach(n => button(stars, n <= o.rating ? "★" : "☆", () => act("/api/rate", { token: o.token, rating: n }), "alt"));
    }
    if (o.status === "Ready" && !alerted.has(o.token)) { alerted.add(o.token); ring(o.token); }
  }
}

async function refresh() {
  try {
    menu = await api("/api/menu");
    drawMenu();
    if (user) drawOrders(await call("/api/orders"));
  } catch (e) {
    if (e.status === 401) logout();
    $("msg").textContent = e.message;
  }
}
async function act(url, body) {
  try { await call(url, body); $("msg").textContent = ""; }
  catch (e) { $("msg").textContent = e.message; }
  refresh();
}

$("auth").onsubmit = async e => {
  e.preventDefault();
  try {
    user = await api("/api/" + (e.submitter?.value || "login"),
      { id: $("uid").value, name: $("uname").value, password: $("pass").value });
    store.set("user", user);
    $("pass").value = $("msg").textContent = "";
    showScreen(); refresh();
  } catch (err) { $("msg").textContent = err.message; }
};
$("place").onclick = async () => {
  audio = audio || new (window.AudioContext || window.webkitAudioContext)();
  if (window.Notification && Notification.permission === "default") Notification.requestPermission();
  try {
    const lines = Object.entries(cart).filter(([, q]) => q).map(([id, qty]) => ({ id: Number(id), qty }));
    const o = await call("/api/orders", { cart: lines, note: $("note").value, pickup: $("pickup").value });
    cart = {}; $("note").value = $("pickup").value = "";
    $("msg").textContent = "Order placed! Token #" + o.token;
    refresh(); scrollTo({ top: 0, behavior: "smooth" });
  } catch (e) { $("msg").textContent = e.message; }
};
$("logout").onclick = logout;
$("search").oninput = drawMenu;
showScreen();
new EventSource("/api/events").onmessage = refresh;
