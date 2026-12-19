// Servidor online de AMAGO: sirve el juego y gestiona las salas con WebSocket.
// Modos: sala privada con código (amigos) y cola de emparejamiento por trofeos (online).
// El motor de reglas se lee del propio index.html (bloque ENGINE), así cliente y servidor juegan con las mismas reglas.
"use strict";
const crypto = require("crypto");
const http = require("http");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { WebSocketServer } = require("ws");
const Store = require("./store");
const { makeApi, auth } = require("./api");
const { statsPage } = require("./stats");
let STORE = null;
let API = null;

const INDEX = path.join(__dirname, "..", "index.html");
const PORT = Number(process.env.PORT) || 8080;
const TICK_MS = 50;
const VIEW_EVERY = 2; // envía la vista cada 2 ticks (10 veces por segundo)
const COUNTDOWN_MS = 3300; // VS + 3, 2, 1
const BETWEEN_ROUNDS_MS = 4200;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
// emparejamiento: rango de trofeos que se abre con la espera
const MM_BASE = 80; // ±trofeos al entrar en la cola
const MM_GROW = 40; // +trofeos por segundo de espera
const MM_EVERY_MS = 1000;
const GRACE_MS = 15000;
const PICK_MS = 20000; // quien no elige héroe en 20 s juega con uno al azar (nadie puede bloquear la partida) // si se corta la conexión (llamada, app en segundo plano), 15 s para volver a la partida // sin rival humano en este tiempo: rival bot de tu nivel
// límites contra abuso
const MAX_MSG_BYTES = 2048;
const MSG_PER_SEC = 30; // por conexión; muy por encima de lo que manda un jugador
const MAX_CONN_PER_IP = 8;
const MAX_CONN = 3000;
const MAX_ROOMS = 4000;
const MAX_BAD_JOINS = 8; // códigos erróneos por conexión antes de cortarla
const BAD_JOINS_PER_IP = 30; // códigos erróneos por IP en 10 min antes de bloquear las uniones
const ROOMS_PER_IP_MIN = 6; // salas privadas creadas por IP y minuto
const LOBBY_TTL_MS = 10 * 60000; // una sala privada sin rival caduca a los 10 min
const AWAY_BUDGET_MS = 25000; // tiempo total que un jugador puede estar desconectado en una partida
const isHero = (id) => typeof id === "string" && E.IDS.includes(id); // solo héroes publicados

function loadEngine() {
  const html = fs.readFileSync(INDEX, "utf8");
  const m = html.match(/\/\* ENGINE-START \*\/([\s\S]*?)\/\* ENGINE-END \*\//);
  if (!m) throw new Error("No encuentro el bloque ENGINE en index.html");
  return new Function(m[1] + "\nreturn AMAGO;")();
}
const E = loadEngine();

// archivos en memoria (y en gzip si es texto): el juego entero son unos MB
const cache = new Map();
function serve(req, res, file, type, maxAge, variant, change) {
  const key = variant ? file + "#" + variant : file;
  let c = cache.get(key);
  if (!c) {
    if (!fs.existsSync(file)) {
      res.writeHead(404, { "content-type": "text/plain" });
      return res.end("No encontrado");
    }
    let body = fs.readFileSync(file);
    if (change) body = Buffer.from(change(body.toString("utf8")));
    // los GLB de las arenas (5 MB) se quedan en la mitad con gzip; ETag para no volver a bajar lo que ya está
    c = { body, gz: /text|javascript|json|gltf/.test(type) ? zlib.gzipSync(body) : null, etag: '"' + require("crypto").createHash("sha1").update(body).digest("base64url").slice(0, 16) + '"' };
    if (process.env.NODE_ENV === "production" || process.env.RAILWAY_ENVIRONMENT) cache.set(key, c);
  }
  const gz = c.gz && /\bgzip\b/.test(req.headers["accept-encoding"] || "");
  if (req.headers["if-none-match"] === c.etag) {
    res.writeHead(304, { etag: c.etag });
    return res.end();
  }
  const h = { "content-type": type, "cache-control": maxAge ? "public, max-age=" + maxAge : "no-cache", etag: c.etag };
  if (gz) h["content-encoding"] = "gzip";
  res.writeHead(200, h);
  res.end(gz ? c.gz : c.body);
}

/* Vista previa al compartir el enlace (WhatsApp, Discord, buscadores…): imagen, título y descripción.
   Se añade aquí y no en index.html para que los portales y la app no lleven direcciones de fuera. */
const SITE = process.env.PUBLIC_URL || "https://maker-portfolio-production-7712.up.railway.app";
const PREVIEW = {
  es: { t: "AMAGO · Duelos a ciegas", d: "Nadie ve a nadie. Lee las huellas, adivina dónde se esconde tu rival y dispara primero. Gratis, sin descargar nada.", st: "¡Te reto a un duelo en AMAGO!", sd: "Nadie ve a nadie: lee mis huellas y encuéntrame antes que yo a ti. Toca para entrar en mi sala." },
  en: { t: "AMAGO · Blind duels", d: "Nobody sees anybody. Read the footprints, guess where your rival is hiding and strike first. Free, nothing to install.", st: "I challenge you to a duel in AMAGO!", sd: "Nobody sees anybody: read my footprints and find me before I find you. Tap to join my room." },
};
const langOf = (req) => {
  const l = (req.url.match(/[?&]l=(es|en)\b/) || [])[1];
  return l || (/^\s*es\b/i.test(String(req.headers["accept-language"] || "")) ? "es" : "en");
};
function serveIndex(req, res) {
  const lang = langOf(req), room = /[?&]sala=[A-Za-z]{4}\b/.test(req.url), x = PREVIEW[lang], t = room ? x.st : x.t, d = room ? x.sd : x.d;
  const tags = `<meta name="description" content="${d}"><meta property="og:type" content="website"><meta property="og:site_name" content="AMAGO"><meta property="og:title" content="${t}"><meta property="og:description" content="${d}"><meta property="og:image" content="${SITE}/og.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">`;
  res.setHeader("vary", "accept-language, accept-encoding");
  return serve(req, res, INDEX, "text/html; charset=utf-8", 0, lang + (room ? "-sala" : ""), (html) => html.replace('<meta charset="utf-8">', (m) => m + "\n" + tags));
}

/* IP real del cliente: x-real-ip (la pone el proxy de Railway) o el ÚLTIMO valor de x-forwarded-for.
   El primero lo puede escribir el propio cliente y serviría para saltarse los límites por IP. */
const clientIp = (req) => {
  const real = String(req.headers["x-real-ip"] || "").trim();
  if (real) return real;
  const xff = String(req.headers["x-forwarded-for"] || "").split(",").map((x) => x.trim()).filter(Boolean);
  return xff.length ? xff[xff.length - 1] : String(req.socket.remoteAddress || "");
};
const server = http.createServer((req, res) => {
  const url = req.url.split("?")[0];
  if (API && (url.startsWith("/api/") || url === "/stats")) {
    API(req, res, url, clientIp(req));
    return;
  }
  if (url === "/health") {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("ok");
    return;
  }
  const root = path.join(__dirname, "..");
  if (url === "/vendor/three.min.js") return serve(req, res, path.join(root, "vendor", "three.min.js"), "text/javascript; charset=utf-8", 86400);
  const asset = url.match(/^\/(models|portraits|arenas|sprites|skins|props|ui|anim|kk|h3d)\/([a-z0-9_-]+)\.(glb|webp)$/);
  if (asset) return serve(req, res, path.join(root, asset[1], asset[2] + "." + asset[3]), asset[3] === "glb" ? "model/gltf-binary" : "image/webp", 86400);
  const snd = url.match(/^\/(sfx|music)\/([a-z0-9_-]+)\.m4a$/);
  if (snd) return serve(req, res, path.join(root, snd[1], snd[2] + ".m4a"), "audio/mp4", 604800);
  const font = url.match(/^\/fonts\/([a-z0-9_-]+)\.woff2$/);
  if (font) return serve(req, res, path.join(root, "fonts", font[1] + ".woff2"), "font/woff2", 604800);
  if (url === "/cg") return serve(req, res, path.join(root, "cg.html"), "text/html; charset=utf-8", 0);
  if (url === "/privacidad") return serve(req, res, path.join(root, "privacidad.html"), "text/html; charset=utf-8", 3600);
  if (url === "/privacy") return serve(req, res, path.join(root, "privacy.html"), "text/html; charset=utf-8", 3600);
  if (url === "/soporte" || url === "/support") return serve(req, res, path.join(root, "soporte.html"), "text/html; charset=utf-8", 3600);
  /* enlaces cortos para compartir: /s/ABCD abre el juego y entra en la sala ABCD; /j lleva a la App Store desde iPhone/iPad y al juego web desde lo demás */
  const lq = /[?&]l=(es|en)\b/.test(req.url) ? "&l=" + langOf(req) : ""; // idioma de quien invita, para la vista previa
  const inv = url.match(/^\/s\/([A-Za-z]{4})$/);
  if (inv) { res.writeHead(302, { location: "/?sala=" + inv[1].toUpperCase() + lq, "cache-control": "no-store" }); res.end(); return; }
  if (url === "/j") {
    const ios = /iPhone|iPad|iPod/i.test(String(req.headers["user-agent"] || ""));
    res.writeHead(302, { location: ios ? "https://apps.apple.com/app/id6821653359" : "/?src=share" + lq, "cache-control": "no-store" }); res.end(); return;
  }
  if (url === "/og.jpg") return serve(req, res, path.join(__dirname, "og.jpg"), "image/jpeg", 86400);
  if (url === "/" || url === "/index.html") return serveIndex(req, res);
  res.writeHead(404, { "content-type": "text/plain" });
  res.end("No encontrado");
});

const wss = new WebSocketServer({ server, maxPayload: MAX_MSG_BYTES });
const rooms = new Map();

const send = (ws, msg) => {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
};
const sideOf = (room, ws) => (room.players.p === ws ? "p" : room.players.b === ws ? "b" : null);
const other = (s) => (s === "p" ? "b" : "p");

function newCode() {
  for (let i = 0; i < 50; i++) {
    const c = Array.from({ length: 4 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join("");
    if (!rooms.has(c)) return c;
  }
  return null;
}

// nombres: filtro de insultos (con acentos y "leet" normalizados); si no pasa, apodo automático
const BAD = ["puta", "puto", "mierda", "polla", "cono", "joder", "cabron", "maricon", "gilipollas", "zorra", "subnormal", "follar", "pene", "verga", "pendejo", "culero", "chinga", "nazi", "hitler", "fuck", "shit", "bitch", "nigg", "cunt", "dick", "pussy", "retard", "porn", "sexo", "sex", "kkk", "faggot", "whore", "slut", "rape", "viola"];
const norm = (t) =>
  // NFKC: letras de ancho completo y variantes → normales; cirílicas y griegas que se parecen a latinas → latinas
  t.normalize("NFKC").toLowerCase()
    .replace(/[аеорсухкмтвніїјѕԁ]/g, (c) => ({ а: "a", е: "e", о: "o", р: "p", с: "c", у: "y", х: "x", к: "k", м: "m", т: "t", в: "b", н: "h", і: "i", ї: "i", ј: "j", ѕ: "s", ԁ: "d" })[c])
    .replace(/[αεοιυκνρτχ]/g, (c) => ({ α: "a", ε: "e", ο: "o", ι: "i", υ: "u", κ: "k", ν: "v", ρ: "p", τ: "t", χ: "x" })[c])
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/0/g, "o").replace(/1/g, "i").replace(/3/g, "e").replace(/4/g, "a").replace(/5/g, "s").replace(/7/g, "t").replace(/@/g, "a").replace(/\$/g, "s")
    .replace(/[^a-z]/g, "");
// nombres normales que contienen una palabra de la lista (Penélope, Viola, Violeta, Dickens…) no se bloquean
const ALLOW = /penelope|violeta|violet|viola|dickens|essex|sussex|middlesex|scunthorpe|shitake/g;
const isClean = (name) => { const n = norm(name).replace(ALLOW, ""); return !BAD.some((w) => n.includes(w)); };
const ANIMALS = ["Lince", "Zorro", "Búho", "Halcón", "Tejón", "Lobo", "Nutria", "Puma", "Erizo", "Cuervo", "Gecko", "Panda", "Koala", "Tigre", "Delfín", "Cobra"];
const ADJ = ["Veloz", "Astuto", "Sigiloso", "Bravo", "Rojo", "Azul", "Dorado", "Feroz", "Listo", "Loco"];
const alias = () => `${ANIMALS[Math.floor(Math.random() * ANIMALS.length)]} ${ADJ[Math.floor(Math.random() * ADJ.length)]} ${10 + Math.floor(Math.random() * 90)}`;

function cleanPlayer(m) {
  let name = String(m.name || "Jugador").replace(/[<>&"]/g, "").replace(/\s+/g, " ").trim().slice(0, 14) || "Jugador";
  if (!isClean(name)) name = alias();
  const tro = Math.max(0, Math.min(99999, Number(m.tro) || 0));
  let unl = Array.isArray(m.unl) ? m.unl.slice(0, 32).filter(isHero) : [];
  unl = [...new Set(unl)];
  if (unl.length < 3) unl = E.STARTERS.slice();
  // aspecto exclusivo equipado por héroe (solo estética: efecto de ataque que verá el rival)
  const skin = {};
  if (m.skin && typeof m.skin === "object") for (const [h, k] of Object.entries(m.skin).slice(0, 12)) if (isHero(h) && /^[a-z_]{3,30}$/.test(String(k))) skin[h] = String(k);
  // nivel de fuerza por héroe (1–10). Sin datos (apps antiguas) se juega a nivel 5 para que la ULTI siga disponible
  const lv = {};
  const hasLv = m.lv && typeof m.lv === "object";
  for (const h of unl) lv[h] = hasLv ? Math.max(1, Math.min(E.LV_MAX || 10, Math.floor(Number(m.lv[h]) || 1))) : (E.ULTI_LV || 5);
  // jugador nuevo (aún sin partidas): sirve para el premio por invitar en las salas de amigos
  const nw = m.nw === 1;
  return { name, tro, unl, skin, lv, nw };
}

function broadcast(room, fn) {
  for (const s of ["p", "b"]) if (room.players[s]) send(room.players[s], fn(s));
}

function startPick(room) {
  room.state = "pick";
  room.picks = {};
  broadcast(room, (s) => ({
    t: "pickPhase",
    round: room.round,
    score: { you: room.score[s], opp: room.score[other(s)] },
    used: room.used[s],
  }));
  clearTimeout(room.pickTimer);
  room.pickTimer = setTimeout(() => {
    if (rooms.get(room.code) !== room || room.state !== "pick") return;
    for (const s of ["p", "b"])
      if (!room.picks[s] && room.players[s]) {
        const av = available(room, s);
        room.picks[s] = av[Math.floor(Math.random() * av.length)];
      }
    if (room.picks.p && room.picks.b) startRound(room);
  }, PICK_MS);
  const bot = room.players.b;
  if (bot && bot.isBot) {
    const R0 = room.R;
    setTimeout(() => {
      if (rooms.get(room.code) !== room || room.state !== "pick" || room.picks.b) return;
      const av = available(room, "b");
      room.picks.b = av[Math.floor(Math.random() * av.length)];
      send(room.players.p, { t: "oppPicked" });
      if (room.picks.p && room.picks.b) startRound(room);
    }, 1500 + Math.random() * Math.random() * 9000);
  }
}

/* habilidad del jugador (0 flojo … 1,45 élite): sube al ganar y baja al perder; objetivo ~55 % de victorias */
const DIFF = {
  f: { think: 1.15, react: 0.5, perc: 0.45, dodge: 0.25, eps: 0.6, passive: 7, gap: 5, thr: 1.6, moveP: 0.35 },
  n: { think: 0.55, react: 0.4, perc: 0.35, dodge: 0.7, eps: 0.22, passive: 3, gap: 1.8, thr: 1.1, moveP: 0.75 },
  d: { think: 0.2, react: 0.32, perc: 0.28, dodge: 0.85, eps: 0.08, passive: 1.5, gap: 0, thr: 1, moveP: 1 },
  e: { think: 0.08, react: 0.26, perc: 0.22, dodge: 0.96, eps: 0.025, passive: 0.8, gap: 0, thr: 0.92, moveP: 1 },
};
const PERSONAS = [{ think: 0.8, thr: 0.9, wild: 0.32, decoy: 0.12, moveP: 0.8 }, { dodge: 1.2, moveP: 1.25, gap: 1.3, thr: 1.08, decoy: 0.2, wild: 0.08 }, { decoy: 0.6, moveP: 1.1, wild: 0.12 }, { eps: 0.75, think: 1.15, wild: 0.05, decoy: 0.18 }, {}];
const SK_MAX = 1.45;
function botByskill(ws) {
  let d = (typeof ws.sk === "number" ? ws.sk : Math.min(1, (ws.player.tro || 0) / 1000)) + (Math.random() + Math.random() - 1) * 0.12;
  const r = Math.random();
  if (r < 0.14) d -= 0.22; else if (r > 0.9) d += 0.15;
  if ((ws.ls || 0) >= 3) d -= 0.28; else if ((ws.ls || 0) >= 2) d -= 0.14;
  if ((ws.wsk || 0) >= 3) d += 0.08;
  d = Math.max(0, Math.min(SK_MAX, d));
  const [A, B, k] = d < 0.5 ? [DIFF.f, DIFF.n, d / 0.5] : d < 1 ? [DIFF.n, DIFF.d, (d - 0.5) / 0.5] : [DIFF.d, DIFF.e, (d - 1) / (SK_MAX - 1)];
  const P = {};
  for (const q of Object.keys(A)) P[q] = A[q] + (B[q] - A[q]) * k;
  const M = PERSONAS[Math.floor(Math.random() * PERSONAS.length)];
  for (const [q, v] of Object.entries(M)) P[q] = q === "wild" || q === "decoy" ? v : P[q] * v;
  P.dodge = Math.min(0.95, P.dodge);
  P.moveP = Math.min(1, P.moveP);
  return P;
}
/* rival bot para el online: nombre, trofeos y héroes como los de un jugador de tu nivel */
function makeBot(forWs) {
  const tro = Math.max(0, (forWs.player.tro || 0) + Math.round((Math.random() + Math.random() - 1) * 55));
  const maxR = Math.min(3, 1 + Math.floor(tro / 150));
  const pool = E.IDS.filter((id) => E.HEROES[id].rar <= maxR).sort(() => Math.random() - 0.5);
  const name = alias();
  return {
    isBot: true,
    readyState: 0, // send() lo ignora
    alias: name,
    player: { name, tro, unl: pool.slice(0, Math.max(3, pool.length)) },
    // dificultad que se adapta a cada jugador (habilidad guardada en su cuenta), como en Batalla
    params: botByskill(forWs),
  };
}

function available(room, s) {
  const p = room.players[s].player;
  const left = p.unl.filter((id) => !room.used[s].includes(id));
  return left.length ? left : p.unl;
}

/* ids opacos por sala: el contador global del motor deja huecos con los pasos que no ves */
function oid(room, id) {
  if (id == null) return id;
  let v = room.ids.get(id);
  if (v === undefined) {
    v = crypto.randomInt(1, 2 ** 31);
    room.ids.set(id, v);
  }
  return v;
}
function opaque(room, x) {
  if (Array.isArray(x)) return x.map((y) => opaque(room, y));
  if (x && typeof x === "object") {
    const o = {};
    for (const [k, v] of Object.entries(x)) o[k] = k === "id" && typeof v === "number" ? oid(room, v) : opaque(room, v);
    return o;
  }
  return x;
}
const viewOf = (room, R, s) => opaque(room, E.viewFor(R, s));
function makeHooks(room) {
  const ev = (s, e) => send(room.players[s], opaque(room, Object.assign({ t: "ev" }, e)));
  return {
    fired(p) {
      ev(p.o, { e: "fired", p: E.persp(p, p.o) });
      if (p.warn) ev(p.d, { e: "fired", p: E.persp(p, p.d) });
      else if (p.hx != null) {
        // sin aviso: el defensor solo ve desde dónde se disparó, nunca a qué casillas ni cuándo cae
        const q = E.persp(p, p.d);
        delete q.cells;
        delete q.hitAt;
        ev(p.d, { e: "fired", p: q });
      }
    },
    impact(p) {
      for (const s of ["p", "b"]) ev(s, { e: "impact", p: E.persp(p, s) });
    },
    pickup(s, b) {
      ev(s, { e: "pickup", s: "p", b });
      ev(other(s), { e: "pickup", s: "b", b });
    },
    boost() {
      for (const s of ["p", "b"]) ev(s, { e: "boost" });
    },
    noElx(s) {
      ev(s, { e: "noElx" });
    },
    sudden() {
      for (const s of ["p", "b"]) ev(s, { e: "sudden" });
    },
    ping() {
      for (const s of ["p", "b"]) ev(s, { e: "ping" });
    },
    ulti(s, type) {
      ev(s, { e: "ulti", s: "p", type });
      // las ULTIs de engaño (sin aviso "w") no se le cuentan al rival
      if (E.ULTIS[type] && E.ULTIS[type].w) ev(other(s), { e: "ulti", s: "b", type });
    },
    // Nieve, Pinza y Raíz: cada uno ve lo suyo; al rival solo se le dan coordenadas si ya quedó a la vista (arrastrado o atrapado)
    frozen(s, x, y) {
      ev(s, { e: "frozen", s: "p", x, y });
      ev(other(s), { e: "frozen", s: "b", x: -9, y: -9 });
    },
    shell(s) {
      ev(s, { e: "shell", s: "p" });
      ev(other(s), { e: "shell", s: "b" });
    },
    puffed(s, x, y) {
      ev(s, { e: "puffed", s: "p", x, y });
      ev(other(s), { e: "puffed", s: "b", x: -9, y: -9 });
    },
    pinched(s, x, y) {
      ev(s, { e: "pinched", s: "p", x, y });
      ev(other(s), { e: "pinched", s: "b", x, y });
    },
    stuck(s, x, y) {
      ev(s, { e: "stuck", s: "p", x, y });
      ev(other(s), { e: "stuck", s: "b", x, y });
    },
    burn(s) {
      ev(s, { e: "burn", s: "p" });
      ev(other(s), { e: "burn", s: "b" });
    },
    roundOver(w) {
      endRound(room, w);
    },
  };
}

function startRound(room) {
  clearTimeout(room.pickTimer);
  room.track = { p: [], b: [] };
  const bot = room.players.b && room.players.b.isBot ? room.players.b : null;
  // ULTIs solo si los dos clientes las entienden: contra una app antigua sería injusto
  const ultiOn = ["p", "b"].every((s) => { const pl = room.players[s]; return pl && (pl.isBot || pl.ulti === true); });
  // niveles: cada jugador el suyo; el rival de la casa juega al nivel del héroe del jugador (nunca por encima)
  const lvOf = (s) => { const pl = room.players[s]; return pl && pl.player && pl.player.lv ? pl.player.lv[room.picks[s]] || 1 : 0; };
  const lv = { p: lvOf("p") || 1, b: lvOf("b") || 1 };
  if (bot) lv.b = lvOf("p") || 1;
  const R = E.newRound(room.picks.p, room.picks.b, bot ? { bot: bot.params, ulti: ultiOn, lv, ultiLv: E.ULTI_LV } : { ulti: ultiOn, lv, ultiLv: E.ULTI_LV });
  room.R = R;
  room.ids = new Map();
  room.state = "count";
  room.hooks = makeHooks(room);
  broadcast(room, (s) => ({
    t: "roundStart",
    round: room.round,
    you: room.picks[s],
    opp: room.picks[other(s)],
    view: viewOf(room, R, s),
  }));
  room.timer = setTimeout(() => {
    if (room.R !== R) return;
    R.paused = !!(room.away && Object.keys(room.away).length); // si alguien se ha desconectado, sigue en pausa
    room.state = "play";
    broadcast(room, () => ({ t: "go" }));
    let last = Date.now();
    let n = 0;
    room.loop = setInterval(() => {
      const now = Date.now();
      try {
        E.tick(R, Math.min(0.1, (now - last) / 1000), room.hooks);
      } catch (e) {
        // un fallo del motor cierra solo esta sala (antes tumbaba el servidor entero)
        console.error("Fallo en la partida", room.code || "", e && e.stack);
        clearInterval(room.loop);
        broadcast(room, () => ({ t: "error", msg: "La partida se ha cortado por un error. No cuenta como derrota." }));
        return;
      }
      last = now;
      if (!R.paused) {
        const tr = (room.track = room.track || { p: [], b: [] });
        for (const s of ["p", "b"]) {
          const h = R.heroes[s];
          const a = tr[s];
          const lt = a[a.length - 1];
          if (!lt || lt[1] !== h.x || lt[2] !== h.y) a.push([Math.round(R.now * 100) / 100, h.x, h.y]);
          while (a.length > 1 && R.now - a[1][0] > 7) a.shift(); // siempre queda la última casilla conocida
        }
      }
      if (room.R === R && !R.over && ++n % VIEW_EVERY === 0) {
        broadcast(room, (s) => ({ t: "view", v: viewOf(room, R, s) }));
      }
    }, TICK_MS);
  }, COUNTDOWN_MS);
}

function stopRound(room) {
  clearTimeout(room.pickTimer);
  clearInterval(room.loop);
  clearTimeout(room.timer);
  room.loop = null;
  room.timer = null;
}

function endRound(room, w) {
  const R = room.R;
  stopRound(room);
  room.state = "roundEnd";
  if (w) room.score[w]++;
  room.used.p.push(R.heroes.p.type);
  room.used.b.push(R.heroes.b.type);
  broadcast(room, (s) => {
    const o = other(s);
    const h = R.heroes[o];
    return {
      t: "roundEnd",
      w: w === null ? null : w === s ? "you" : "opp",
      score: { you: room.score[s], opp: room.score[o] },
      reveal: { x: h.x, y: h.y, type: h.type },
      track: room.track ? room.track[o] : [], // por dónde se movió el rival en los últimos segundos (para la repetición)
      hp: { you: R.heroes[s].hp, opp: h.hp },
    };
  });
  room.timer = setTimeout(() => {
    if (room.score.p >= 2 || room.score.b >= 2 || room.round >= 5) {
      room.state = "end";
      room.rematch = {};
      broadcast(room, (s) => {
        const a = room.score[s];
        const b = room.score[other(s)];
        const result = a > b ? "win" : a < b ? "lose" : "draw";
        const msg = { t: "matchEnd", result, score: { you: a, opp: b } };
        if (room.ranked && room.players[s]) msg.tro = rankedResult(room.players[s], result);
        return msg;
      });
    } else {
      room.round++;
      startPick(room);
    }
  }, BETWEEN_ROUNDS_MS);
}

/* trofeos de las partidas online: los calcula y guarda el servidor */
const troLoss = (t) => (t < 30 ? 0 : t < 300 ? 2 : t < 600 ? 4 : 6);
function rankedResult(ws, res) {
  const before = ws.player.tro || 0;
  const d = res === "win" ? 8 + Math.floor(Math.random() * 3) : res === "lose" ? -Math.min(before, troLoss(before)) : 0;
  ws.player.tro = Math.max(0, before + d);
  if (res === "win" || res === "lose") {
    const sk = typeof ws.sk === "number" ? ws.sk : Math.min(1, before / 1000);
    ws.sk = Math.max(0, Math.min(SK_MAX, sk + (res === "win" ? 0.045 : -0.055)));
    if (res === "win") { ws.wsk = (ws.wsk || 0) + 1; ws.ls = 0; } else { ws.ls = (ws.ls || 0) + 1; ws.wsk = 0; }
  }
  if (STORE && ws.uid)
    STORE.get(ws.uid)
      .then((u) => {
        if (!u) return;
        u.tro = Math.max(0, (u.tro || 0) + d);
        u.ranked = u.ranked || { w: 0, l: 0 };
        if (typeof ws.sk === "number") u.osk = Math.round(ws.sk * 1000) / 1000;
        if (res === "win") u.ranked.w++;
        if (res === "lose") u.ranked.l++;
        return STORE.put(u);
      })
      .catch(() => {});
  return { d, now: ws.player.tro };
}

function resetMatch(room) {
  room.score = { p: 0, b: 0 };
  room.round = 1;
  room.used = { p: [], b: [] };
  room.R = null;
}

function makeRoom(a, b, ranked) {
  const code = rooms.size < MAX_ROOMS ? newCode() : null;
  if (!code) return null;
  const r = { code, players: { p: a, b }, state: "lobby", rematch: {}, ranked, awayUsed: {}, awaySince: {}, ids: new Map() };
  resetMatch(r);
  rooms.set(code, r);
  // sala privada esperando rival: caduca a los 10 min (no se acumulan salas vacías ni códigos que adivinar)
  if (!b) setTimeout(() => { if (rooms.get(code) === r && r.state === "lobby" && !r.players.b) leave(r.players.p); }, LOBBY_TTL_MS).unref();
  a.room = code;
  if (b) b.room = code;
  return r;
}

function matchRoom(r) {
  r.tokens = { p: crypto.randomBytes(12).toString("base64url"), b: crypto.randomBytes(12).toString("base64url") };
  // en el modo Online el rival ve un apodo automático (nada escrito por otros jugadores); con amigos, el nombre filtrado
  broadcast(r, (s) => {
    const o = r.players[other(s)];
    return { t: "matched", code: r.code, token: r.tokens[s], ranked: !!r.ranked, opp: { name: r.ranked ? o.alias : o.player.name, tro: o.player.tro, skin: o.player.skin || {}, nw: !r.ranked && !!o.player.nw } };
  });
  setTimeout(() => rooms.get(r.code) === r && startPick(r), 1500);
}

/* cola online: empareja por trofeos; el rango crece con la espera de los dos */
const queue = [];
function enqueue(ws) {
  ws.qAt = Date.now();
  ws.botAt = ws.qAt + 4000 + Math.random() * 5000; // si no hay nadie, rival en 4-9 s (parece un emparejamiento real sin hacerse pesado)
  queue.push(ws);
  send(ws, { t: "queued" });
  matchmake();
}
/* contadores por IP con ventana; se limpian solos */
const badJoins = new Map();
const roomsByIp = new Map();
function rateIp(map, ip, win) {
  const now = Date.now();
  let e = map.get(ip);
  if (!e || now - e.t > win) e = { t: now, n: 0 };
  e.n++;
  map.set(ip, e);
  return e.n;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, e] of badJoins) if (now - e.t > 600000) badJoins.delete(k);
  for (const [k, e] of roomsByIp) if (now - e.t > 60000) roomsByIp.delete(k);
}, 60000).unref();
const unqueue = (ws) => {
  const i = queue.indexOf(ws);
  if (i >= 0) queue.splice(i, 1);
};
const range = (ws, now) => MM_BASE + MM_GROW * ((now - ws.qAt) / 1000);
function matchmake() {
  const now = Date.now();
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i].readyState !== 1) queue.splice(i, 1);
  queue.sort((x, y) => x.player.tro - y.player.tro);
  for (let i = 0; i < queue.length - 1; ) {
    const a = queue[i];
    const b = queue[i + 1];
    const gap = Math.abs(a.player.tro - b.player.tro);
    // nunca contra uno mismo (misma cuenta en dos conexiones)
    if (a.uid && a.uid === b.uid) { i++; continue; }
    if (gap <= Math.min(range(a, now), range(b, now))) {
      queue.splice(i, 2);
      const r = makeRoom(a, b, true);
      if (r) matchRoom(r);
      else {
        queue.push(a, b); // sin salas libres: siguen en cola
        break;
      }
    } else i++;
  }
}
function botFill() {
  const now = Date.now();
  for (let i = queue.length - 1; i >= 0; i--) {
    const ws = queue[i];
    if (ws.readyState !== 1 || now < ws.botAt) continue;
    queue.splice(i, 1);
    const r = makeRoom(ws, makeBot(ws), true);
    if (r) matchRoom(r);
    else queue.push(ws);
  }
}
setInterval(() => {
  matchmake();
  botFill();
}, MM_EVERY_MS);

/* conexión cortada en mitad de una partida: se pausa y se espera GRACE_MS antes de darla por abandonada */
function onClose(ws) {
  unqueue(ws);
  const room = ws.room && rooms.get(ws.room);
  const s = room && sideOf(room, ws);
  if (room && s && ["pick", "count", "play", "roundEnd"].includes(room.state)) {
    room.away = room.away || {};
    // presupuesto total de ausencia por partida: cortar y volver una y otra vez no puede congelar la partida
    const left = Math.min(GRACE_MS, AWAY_BUDGET_MS - (room.awayUsed[s] || 0));
    if (left <= 1000) return leave(ws);
    if (room.R && !room.R.over) room.R.paused = true;
    room.awaySince[s] = Date.now();
    send(room.players[other(s)], { t: "oppAway", sec: Math.round(left / 1000) });
    room.away[s] = setTimeout(() => {
      if (room.players[s] !== ws) return; // ya volvió con otra conexión
      delete room.away[s];
      leave(ws);
    }, left);
    return;
  }
  leave(ws);
}

function leave(ws, notify = true) {
  unqueue(ws);
  const code = ws.room;
  if (!code) return;
  const room = rooms.get(code);
  ws.room = null;
  if (!room) return;
  stopRound(room);
  const s = sideOf(room, ws);
  let o = s && room.players[other(s)];
  if (o && o.isBot) o = null;
  const midMatch = room.ranked && room.state !== "end" && room.state !== "lobby";
  if (midMatch) rankedResult(ws, "lose");
  if (notify && o) {
    send(o, midMatch ? { t: "oppLeft", tro: rankedResult(o, "win") } : { t: "oppLeft" });
    o.room = null;
  }
  rooms.delete(code);
}

function handle(ws, m) {
  const room = ws.room ? rooms.get(ws.room) : null;
  switch (m.t) {
    case "hello": {
      // una sola presentación por conexión: cambiarla a mitad de partida permitiría cambiar trofeos o de cuenta
      if (ws.helloed) return;
      ws.helloed = true;
      ws.ulti = m.ulti === 1; // el cliente sabe mostrar las ULTIs (las versiones antiguas de la app no)
      ws.player = cleanPlayer(m);
      if (STORE) {
        // con base de datos, trofeos y héroes salen de la cuenta, nunca de lo que diga el móvil
        ws.player.tro = 0;
        ws.player.unl = E.STARTERS.slice();
        if (!m.id || !m.secret) break;
        ws.authPending = true;
        auth(STORE, m.id, m.secret)
          .then((u) => {
            if (!u) return;
            ws.uid = u.id;
            ws.player.tro = u.tro || 0;
            ws.sk = typeof u.osk === "number" ? u.osk : u.save && typeof u.save.sk === "number" ? u.save.sk : undefined;
            const unl = u.save && Array.isArray(u.save.unl) ? [...new Set(u.save.unl.filter(isHero))] : [];
            if (unl.length >= 3) ws.player.unl = unl;
          })
          .catch(() => {})
          .finally(() => {
            ws.authPending = false;
            if (ws.wantQueue && ws.readyState === 1) {
              ws.wantQueue = false;
              enqueue(ws);
            }
          });
      }
      break;
    }
    case "create": {
      if (rateIp(roomsByIp, ws.ip, 60000) > ROOMS_PER_IP_MIN) return send(ws, { t: "error", msg: "Espera un momento antes de crear otra sala." });
      leave(ws);
      const r = makeRoom(ws, null, false);
      if (!r) return send(ws, { t: "error", msg: "El servidor está lleno. Prueba en un rato." });
      send(ws, { t: "room", code: r.code });
      break;
    }
    case "queue": {
      leave(ws);
      if (STORE && !ws.uid && !ws.authPending) return send(ws, { t: "error", msg: "No se pudo comprobar tu cuenta. Revisa la conexión y vuelve a intentarlo." });
      if (ws.authPending) {
        ws.wantQueue = true; // se pone en cola en cuanto se compruebe la cuenta
        return send(ws, { t: "queued" });
      }
      enqueue(ws);
      break;
    }
    case "join": {
      const code = String(m.code || "").toUpperCase().trim();
      const bad = badJoins.get(ws.ip);
      if (bad && bad.n >= BAD_JOINS_PER_IP && Date.now() - bad.t < 600000) return send(ws, { t: "error", msg: "Demasiados códigos erróneos. Espera unos minutos." });
      const r = rooms.get(code);
      if (!r) {
        rateIp(badJoins, ws.ip, 600000);
        if (++ws.badJoins > MAX_BAD_JOINS) return ws.terminate();
        return send(ws, { t: "error", msg: "No existe ninguna sala con el código " + code.replace(/[^A-Z]/g, "").slice(0, 4) + "." });
      }
      if (r.players.b || r.players.p === ws) return send(ws, { t: "error", msg: "Esa sala ya está llena." });
      leave(ws);
      r.players.b = ws;
      ws.room = code;
      matchRoom(r);
      break;
    }
    case "pick": {
      if (!room || room.state !== "pick") return;
      const s = sideOf(room, ws);
      if (!isHero(m.hero) || !available(room, s).includes(m.hero) || room.picks[s]) return;
      room.picks[s] = m.hero;
      send(room.players[other(s)], { t: "oppPicked" });
      if (room.picks.p && room.picks.b) startRound(room);
      break;
    }
    case "emo": {
      // reacciones rápidas (emoticonos) entre jugadores; el bot a veces contesta como haría una persona
      const EMOS = ["gg", "uy", "jaja", "pille"];
      if (!room || !EMOS.includes(m.e)) return;
      const now = Date.now();
      if (now - (ws.emoAt || 0) < 2500) return;
      ws.emoAt = now;
      const me = sideOf(room, ws), op = room.players[me === "p" ? "b" : "p"];
      if (!op) return;
      if (op.isBot) {
        if (Math.random() < 0.35) setTimeout(() => send(ws, { t: "emo", e: Math.random() < 0.5 ? m.e : EMOS[Math.floor(Math.random() * EMOS.length)] }), 900 + Math.random() * 1400);
      } else send(op, { t: "emo", e: m.e });
      break;
    }
    case "ulti": {
      if (!room || room.state !== "play" || !room.R) return;
      E.ulti(room.R, sideOf(room, ws), room.hooks);
      break;
    }
    case "move":
    case "amago":
    case "fire": {
      if (!room || room.state !== "play" || !room.R) return;
      const s = sideOf(room, ws);
      const x = Number(m.x);
      const y = Number(m.y);
      if (!Number.isInteger(x) || !Number.isInteger(y)) return;
      if (m.t === "move") E.moveTo(room.R, s, x, y);
      else if (m.t === "amago") E.amago(room.R, s, x, y, room.hooks);
      else {
        // si el servidor no acepta el disparo, se lo dice al jugador (antes el toque se perdía sin aviso)
        const r = E.fire(room.R, s, x, y, room.hooks);
        if (r !== "ok") send(ws, { t: "fireNo", r });
      }
      break;
    }
    case "rematch": {
      if (!room || room.state !== "end" || room.ranked) return;
      const s = sideOf(room, ws);
      room.rematch[s] = true;
      if (room.rematch.p && room.rematch.b) {
        resetMatch(room);
        room.rematch = {};
        startPick(room);
      } else send(room.players[other(s)], { t: "rematchAsk" });
      break;
    }
    case "resume": {
      const r = rooms.get(String(m.code || ""));
      const s = r && r.tokens && ["p", "b"].find((k) => r.tokens[k] && r.tokens[k] === m.token);
      if (!r || !s) return send(ws, { t: "resumeFail" });
      if (!r.away || !r.away[s]) {
        // la conexión vieja aún no se ha dado por muerta (el móvil pasó a segundo plano y volvió): se sustituye
        const o0 = r.players[s];
        if (!o0 || o0 === ws || !["pick", "count", "play", "roundEnd"].includes(r.state)) return send(ws, { t: "resumeFail" });
        r.away = r.away || {};
        r.awaySince[s] = r.awaySince[s] || Date.now();
      } else clearTimeout(r.away[s]);
      delete r.away[s];
      r.awayUsed[s] = (r.awayUsed[s] || 0) + (Date.now() - (r.awaySince[s] || Date.now()));
      leave(ws, false); // por si estaba en otra cola o sala (con su propia cuenta, antes de tomar la de esta partida)
      const old = r.players[s];
      ws.player = old.player;
      ws.uid = old.uid;
      ws.alias = old.alias;
      ws.helloed = true;
      old.room = null;
      if (old !== ws && old.readyState === 1) try { old.terminate(); } catch (e) {}
      r.players[s] = ws;
      ws.room = r.code;
      if (r.R && !r.R.over && r.state === "play" && !Object.keys(r.away).length) r.R.paused = false;
      send(r.players[other(s)], { t: "oppBack" });
      send(ws, {
        t: "resumed",
        state: r.state,
        round: r.round,
        score: { you: r.score[s], opp: r.score[other(s)] },
        used: r.used[s],
        picked: !!(r.picks && r.picks[s]),
        you: r.picks && r.picks[s],
        opp: r.picks && r.picks[other(s)],
        view: r.R && !r.R.over ? viewOf(r, r.R, s) : null,
      });
      break;
    }
    case "leave":
      leave(ws);
      break;
  }
}

const perIp = new Map();
wss.on("connection", (ws, req) => {
  // un error en una conexión (mensaje gigante, cierre brusco) no puede tumbar el servidor
  ws.on("error", () => ws.terminate());
  const ip = clientIp(req);
  ws.ip = ip;
  const n = (perIp.get(ip) || 0) + 1;
  if (n > MAX_CONN_PER_IP || wss.clients.size > MAX_CONN) return ws.close(1013, "demasiadas conexiones");
  perIp.set(ip, n);
  ws.on("close", () => {
    const k = (perIp.get(ip) || 1) - 1;
    if (k > 0) perIp.set(ip, k);
    else perIp.delete(ip);
  });
  ws.badJoins = 0;
  ws.rate = { t: Date.now(), n: 0 };
  ws.player = cleanPlayer({});
  ws.alias = alias();
  ws.room = null;
  ws.alive = true;
  ws.on("pong", () => (ws.alive = true));
  ws.on("message", (data) => {
    const now = Date.now();
    if (now - ws.rate.t >= 1000) ws.rate = { t: now, n: 0 };
    if (++ws.rate.n > MSG_PER_SEC) {
      if (ws.rate.n > MSG_PER_SEC * 3) ws.terminate();
      return;
    }
    let m;
    try {
      m = JSON.parse(data);
    } catch (e) {
      return;
    }
    if (!m || typeof m.t !== "string") return;
    try {
      handle(ws, m);
    } catch (e) {
      console.error("Mensaje que rompe el servidor:", m.t, e.message);
    }
  });
  ws.on("close", () => onClose(ws));
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) {
      ws.terminate();
      continue;
    }
    ws.alive = false;
    ws.ping();
  }
}, 20000);

Store.open()
  .then((st) => {
    STORE = st;
    API = makeApi(st, { statsPage, heroIds: E.IDS });
    // la política de privacidad promete borrar lo que lleve 24 meses sin uso
    const purge = () => st.purge(Date.now() - 730 * 864e5).catch((e) => console.error("Limpieza:", e.message));
    purge();
    setInterval(purge, 864e5).unref();
  })
  .catch((e) => console.error("Sin almacenamiento:", e.message))
  .finally(() => server.listen(PORT, () => console.log("AMAGO online en http://localhost:" + PORT)));

// red de seguridad: un error suelto se registra en vez de cerrar el proceso con todas las partidas
process.on("uncaughtException", (e) => console.error("uncaughtException", e && e.stack));
process.on("unhandledRejection", (e) => console.error("unhandledRejection", e && (e.stack || e)));
