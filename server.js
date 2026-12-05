// Smart Canteen Pro. Run: node server.js  ->  http://localhost:3000
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = Number(process.env.PORT) || 3000;
const STAFF_PIN = "4321";                      // change this
const FILE = process.env.DATA_FILE || path.join(__dirname, "data.json");

// ---------- Data ----------
const item = (id, name, price, mins, category, icon) => ({ id, name, price, mins, category, icon, available: true });
let db = {
  lastToken: 100, lastItem: 8, users: [], sessions: [], orders: [],
  menu: [
    item(1, "Samosa", 15, 2, "Snacks", "🥟"),   item(2, "Sandwich", 40, 5, "Snacks", "🥪"),
    item(3, "Burger", 50, 7, "Snacks", "🍔"),   item(4, "Maggi", 30, 6, "Meals", "🍜"),
    item(5, "Veg Thali", 80, 10, "Meals", "🍛"), item(6, "Tea", 10, 3, "Drinks", "☕"),
    item(7, "Cold Coffee", 35, 4, "Drinks", "🥤"), item(8, "Ice Cream", 25, 1, "Desserts", "🍨"),
  ],
};
if (fs.existsSync(FILE)) db = JSON.parse(fs.readFileSync(FILE, "utf8"));

const listeners = new Set();
function changed() {
  fs.writeFileSync(FILE + ".tmp", JSON.stringify(db, null, 2));
  fs.renameSync(FILE + ".tmp", FILE);
  listeners.forEach(r => r.write("data: update\n\n"));
}

// ---------- Helpers ----------
const text = (v, max) => String(v ?? "").trim().slice(0, max);
const hash = (password, salt) => crypto.scryptSync(password, salt, 32).toString("hex");
const waiting = o => ["Received", "Preparing"].includes(o.status);
const NEXT = { Received: ["Preparing", "Cancelled"], Preparing: ["Ready", "Cancelled"], Ready: ["Collected"] };

function startSession(user) {
  const key = crypto.randomBytes(24).toString("hex");
  db.sessions = [...db.sessions.slice(-200), { key, id: user.id }];
  changed();
  return { key, name: user.name, id: user.id };
}

function view(o) {
  const ahead = db.orders.filter(x => waiting(x) && x.token < o.token);
  return { ...o, ahead: ahead.length,
           eta: waiting(o) ? o.mins + ahead.reduce((s, x) => s + x.mins, 0) : 0 };
}

// ---------- API ----------
const routes = {
  "GET /api/menu": () => db.menu,

  "POST /api/register": ({ body }) => {
    const id = text(body.id, 20), name = text(body.name, 30), password = String(body.password ?? "");
    if (!id || !name) throw "Enter your ID and name";
    if (password.length < 6 || password.length > 100) throw "Password needs at least 6 characters";
    if (db.users.some(u => u.id === id)) throw "This ID is already registered";
    const salt = crypto.randomBytes(16).toString("hex");
    const user = { id, name, salt, hash: hash(password, salt) };
    db.users.push(user);
    return startSession(user);
  },

  "POST /api/login": ({ body }) => {
    const user = db.users.find(u => u.id === text(body.id, 20));
    const password = String(body.password ?? "").slice(0, 100);
    if (!user || !crypto.timingSafeEqual(Buffer.from(hash(password, user.salt)), Buffer.from(user.hash)))
      throw "Wrong ID or password";
    return startSession(user);
  },

  "GET /api/orders": ({ user }) => db.orders.filter(o => o.userId === user.id).map(view),

  "POST /api/orders": ({ user, body }) => {
    const cart = Array.isArray(body.cart) ? body.cart : [];
    const items = [], used = new Set();
    for (const line of cart) {
      const m = db.menu.find(x => x.id === line?.id);
      const qty = line?.qty;
      if (!m || !m.available) throw "An item in your cart is not available";
      if (used.has(m.id) || !Number.isInteger(qty) || qty < 1 || qty > 10) throw "Quantity must be 1 to 10";
      used.add(m.id);
      items.push({ id: m.id, name: m.name, price: m.price, mins: m.mins, qty });
    }
    if (!items.length) throw "Your cart is empty";
    const pickup = /^([01]\d|2[0-3]):[0-5]\d$/.test(body.pickup) ? body.pickup : "";
    const order = {
      token: ++db.lastToken, userId: user.id, name: user.name, items, pickup,
      note: text(body.note, 100),
      total: items.reduce((s, i) => s + i.price * i.qty, 0),
      mins: Math.max(...items.map(i => i.mins)),
      status: "Received", rating: 0, orderedAt: Date.now(),
    };
    db.orders.push(order);
    changed();
    return view(order);
  },

  "POST /api/cancel": ({ user, body }) => {
    const o = db.orders.find(x => x.token === body.token && x.userId === user.id);
    if (!o || o.status !== "Received") throw "Too late to cancel";
    o.status = "Cancelled";
    changed();
    return {};
  },

  "POST /api/rate": ({ user, body }) => {
    const o = db.orders.find(x => x.token === body.token && x.userId === user.id);
    if (!o || o.status !== "Collected" || ![1, 2, 3, 4, 5].includes(body.rating)) throw "Cannot rate this order";
    o.rating = body.rating;
    changed();
    return {};
  },

  "GET /api/staff": () => ({ menu: db.menu, orders: db.orders }),

  "POST /api/staff/status": ({ body }) => {
    const o = db.orders.find(x => x.token === body.token);
    if (!o || !NEXT[o.status]?.includes(body.status)) throw "Not allowed";
    o.status = body.status;
    o[body.status.toLowerCase() + "At"] = Date.now();
    changed();
    return {};
  },

  // add a new item, or change an existing one
  "POST /api/staff/item": ({ body }) => {
    let m = db.menu.find(x => x.id === body.id);
    if (m && typeof body.available === "boolean") m.available = body.available;
    else {
      const name = text(body.name, 30), price = Number(body.price), mins = Number(body.mins || m?.mins || 5);
      if (!name || !Number.isInteger(price) || price < 1 || price > 1000) throw "Enter a name and price (1-1000)";
      if (!Number.isInteger(mins) || mins < 1 || mins > 60) throw "Minutes must be 1-60";
      if (!m) {
        m = item(++db.lastItem, name, price, mins, text(body.category, 20) || "Snacks", text(body.icon, 4) || "🍽️");
        db.menu.push(m);
      } else Object.assign(m, { name, price, mins });
    }
    changed();
    return {};
  },

  "POST /api/staff/delete": ({ body }) => {
    db.menu = db.menu.filter(m => m.id !== body.id);
    changed();
    return {};
  },
};

const FILES = {
  "/": "index.html", "/staff": "staff.html", "/style.css": "style.css",
  "/common.js": "common.js", "/app.js": "app.js", "/staff.js": "staff.js",
};
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "application/javascript" };

http.createServer((req, res) => {
  const p = new URL(req.url, "http://x").pathname;
  const send = (code, data) => {
    res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(data));
  };

  if (req.method === "GET" && FILES[p]) {
    res.writeHead(200, { "Content-Type": TYPES[path.extname(FILES[p])] + "; charset=utf-8" });
    return res.end(fs.readFileSync(path.join(__dirname, "public", FILES[p])));
  }
  if (req.method === "GET" && p === "/api/events") {        // live updates
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
    res.write("data: hello\n\n");
    listeners.add(res);
    return req.on("close", () => listeners.delete(res));
  }

  const name = req.method + " " + p;
  const handler = Object.hasOwn(routes, name) && routes[name];
  if (!handler) return send(404, { error: "Not found" });

  let raw = "";
  req.on("data", c => { raw += c; if (raw.length > 10000) req.destroy(); });
  req.on("end", () => {
    try {
      const body = JSON.parse(raw || "{}") || {};
      let user;
      if (p.startsWith("/api/staff")) {
        if (req.headers["x-pin"] !== STAFF_PIN) return send(401, { error: "Wrong PIN" });
      } else if (["/api/orders", "/api/cancel", "/api/rate"].includes(p)) {
        const s = db.sessions.find(x => x.key === req.headers["x-session"]);
        user = s && db.users.find(u => u.id === s.id);
        if (!user) return send(401, { error: "Please log in" });
      }
      send(200, handler({ body, user }));
    } catch (e) {
      if (typeof e !== "string") console.error(e);
      send(400, { error: typeof e === "string" ? e : "Bad request" });
    }
  });
}).listen(PORT, () => console.log(`Students: http://localhost:${PORT}\nStaff:    http://localhost:${PORT}/staff`));
