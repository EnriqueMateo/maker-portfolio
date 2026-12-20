// Panel de métricas de AMAGO (/stats?k=CLAVE): retención, embudo de la primera sesión, partidas y héroes.
"use strict";
const DAY = 864e5;
const day = (t) => Math.floor(t / DAY);
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 + " %" : "–");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

async function statsPage(store) {
  const now = Date.now();
  const ev = await store.allEvents(now - 60 * DAY);
  const users = await store.allUsers();
  const by = {};
  for (const e of ev) (by[e.uid] = by[e.uid] || []).push(e);
  const uids = Object.keys(by).filter(Boolean);

  // retención por cohorte (día del primer evento)
  const first = {};
  const days = {};
  for (const u of uids) {
    const ts = by[u].map((e) => e.t);
    first[u] = day(Math.min(...ts));
    days[u] = new Set(ts.map(day));
  }
  const today = day(now);
  const ret = (n) => {
    const elig = uids.filter((u) => first[u] + n <= today);
    return [elig.filter((u) => days[u].has(first[u] + n)).length, elig.length];
  };
  const [d1, d1n] = ret(1), [d7, d7n] = ret(7), [d30, d30n] = ret(30);

  // embudo de la primera sesión
  const has = (u, k, f) => by[u].some((e) => e.k === k && (!f || f(e)));
  const fn = [
    ["Abre el juego", (u) => has(u, "app_open")],
    ["Empieza el entrenamiento", (u) => has(u, "tut", (e) => e.d && e.d.s === "start")],
    ["Primer disparo del entrenamiento", (u) => has(u, "tut", (e) => e.d && e.d.s === "escape")],
    ["Aprende el amago", (u) => has(u, "tut", (e) => e.d && e.d.s === "free2")],
    ["Termina el entrenamiento", (u) => has(u, "tut", (e) => e.d && e.d.s === "done")],
    ["Toca JUGAR", (u) => has(u, "play_tap")],
    ["Empieza la ronda 1", (u) => has(u, "round_start")],
    ["Primer disparo", (u) => has(u, "first_shot")],
    ["Termina la 1.ª partida", (u) => has(u, "match_end")],
    ["Juega una 2.ª partida", (u) => by[u].filter((e) => e.k === "match_end").length >= 2],
    ["Juega 5 partidas", (u) => by[u].filter((e) => e.k === "match_end").length >= 5],
    ["Vuelve otro día", (u) => days[u].size >= 2],
    ["Crea cuenta", (u) => has(u, "acc_reg")],
  ];
  const fnRows = fn.map(([n, f]) => [n, uids.filter(f).length]);

  // partidas y rondas
  const rounds = ev.filter((e) => e.k === "round_end" && e.d);
  const durs = rounds.map((e) => e.d.dur).filter((x) => typeof x === "number").sort((a, b) => a - b);
  const med = durs.length ? durs[durs.length >> 1].toFixed(1) + " s" : "–";
  const matches = ev.filter((e) => e.k === "match_end" && e.d);
  const quits = ev.filter((e) => e.k === "quit_mid").length;
  const firstWin = uids.map((u) => by[u].find((e) => e.k === "match_end")).filter(Boolean);
  const fw = firstWin.filter((e) => e.d && e.d.win).length;
  const modes = Object.create(null);
  for (const m of matches) modes[m.d.mode || "bot"] = (modes[m.d.mode || "bot"] || 0) + 1;

  // héroes: veces elegido y rondas ganadas
  const H = Object.create(null);
  for (const r of rounds) {
    const h = r.d.hero;
    if (!h) continue;
    H[h] = H[h] || { n: 0, w: 0 };
    H[h].n++;
    if (r.d.win) H[h].w++;
  }
  const decoys = ev.filter((e) => e.k === "amago").length;

  // usuarios activos por día (14 días)
  const dau = [];
  for (let i = 13; i >= 0; i--) {
    const d = today - i;
    dau.push([new Date(d * DAY).toISOString().slice(5, 10), uids.filter((u) => days[u].has(d)).length, uids.filter((u) => first[u] === d).length]);
  }

  // embudo anónimo (contadores sin identificador), últimos 7 días, por portal
  const rw = (c) => "<tr>" + c.map((x) => `<td>${esc(x)}</td>`).join("") + "</tr>";
  const cev = ev.filter((e) => !e.uid && e.k.startsWith("c_") && e.t >= now - 7 * DAY);
  const steps = [["open", "Abre el juego"], ["tut_welcome", "Ve la bienvenida"], ["tut_skip", "Pulsa «Ya sé jugar»"], ["tut_start", "Empieza el entrenamiento"], ["tut_move", "Se mueve (entrenamiento)"], ["tut_shoot", "Llega a disparar (entrenamiento)"], ["tut_escape", "Acierta su primer disparo"], ["tut_counter", "Contraataca"], ["tut_free2", "Aprende el amago"], ["tut_done", "Termina el entrenamiento"], ["round", "Empieza una partida de verdad"], ["r2", "Llega a la 2.ª ronda (partida de verdad)"], ["run", "Empieza una ESCALADA"], ["run2b", "Escalada: supera 2 pisos"], ["run3", "Escalada: supera 3 pisos"], ["run7", "Escalada: corona la cima"], ["shot1", "Primer disparo fuera del entrenamiento"], ["match1", "Termina 1 partida"], ["match2", "Termina 2 partidas"], ["match3", "Termina 3 partidas"], ["match5", "Termina 5 o más"], ["t1", "Sigue jugando al minuto"], ["t3", "Sigue a los 3 minutos"], ["t6", "Sigue a los 6 minutos"], ["kb", "Usa el teclado"]];
  const portals = [...new Set(cev.map((e) => (e.d && e.d.p) || "otro"))].sort();
  const cnt = (k, p) => cev.filter((e) => e.k === "c_" + k && (!p || (e.d && e.d.p === p))).length;
  const cdv = (k, v) => cev.filter((e) => e.k === "c_" + k && e.d && e.d.dv === v).length;
  const loads = cev.filter((e) => e.k === "c_open" && e.d && typeof e.d.ms === "number").map((e) => e.d.ms).sort((a, b) => a - b);
  const loadMed = loads.length ? (loads[loads.length >> 1] / 1000).toFixed(1) + " s" : "–";
  const cdays = [];
  for (let i = 6; i >= 0; i--) { const d = today - i; const de = cev.filter((e) => day(e.t) === d); const c = (k) => de.filter((e) => e.k === "c_" + k).length; cdays.push([new Date(d * DAY).toISOString().slice(5, 10), c("open"), c("tut_shoot"), c("round"), c("match1"), c("t3"), c("t6")]); }
  // ¿encuentran el botón de empezar? Sin CrazyGames: allí los nuevos entran directos y no ven la bienvenida
  const wdays = [];
  for (let i = 13; i >= 0; i--) {
    const d = today - i;
    const c = (k) => ev.filter((e) => !e.uid && e.k === "c_" + k && day(e.t) === d && !(e.d && /^(crazygames|armor|silver|nora)$/.test(e.d.p))).length;
    const w = c("tut_welcome"), go = c("tut_start");
    wdays.push([new Date(d * DAY).toISOString().slice(5, 10), w, go, c("tut_skip"), pct(go, w)]);
  }
  // dónde se van (último sitio en el que estaban al cerrar) y a qué minuto
  const ex = cev.filter((e) => e.k === "c_exit" && e.d);
  const exW = Object.create(null);
  for (const e of ex) { const w = e.d.w || "x"; const r = (exW[w] = exW[w] || { n: 0, pc: 0, mov: 0, land: 0, m: [] }); r.n++; r[e.d.dv === "pc" ? "pc" : "mov"]++; if (e.d.o === "land" && e.d.dv !== "pc") r.land++; r.m.push(e.d.m || 0); }
  const medM = (a) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; };
  const exMin = [0, 1, 2, 3, 5, 10].map((lo, i, A) => { const hi = A[i + 1] ?? 1e9; return [hi === 1e9 ? `${lo}+ min` : lo + 1 === hi ? `${lo} min` : `${lo}–${hi - 1} min`, ex.filter((e) => (e.d.m || 0) >= lo && (e.d.m || 0) < hi).length]; });
  const opens = cev.filter((e) => e.k === "c_open" && e.d && e.d.dv !== "pc");
  const exits = `<h2>Dónde se van · últimos 7 días</h2><p class="n">Lo último que tenían en pantalla al cerrar (una vez por visita). tut = entrenamiento, wel = partida de bienvenida, bot = partida contra la máquina, _rN = ronda. Móviles en horizontal al abrir: ${opens.filter((e) => e.d.o === "land").length} de ${opens.length}</p>
<table>${rw(["Dónde", "Total", "🖥️", "📱", "📱 girado", "Minuto mediano"])}${Object.entries(exW).sort((a, b) => b[1].n - a[1].n).map(([w, r]) => rw([w, r.n, r.pc, r.mov, r.land, medM(r.m)])).join("")}</table>
<table>${rw(["Tiempo jugado al irse", "Visitas"])}${exMin.map(rw).join("")}</table>`;
  const anon = exits + `<h2>Embudo anónimo · últimos 7 días</h2><p class="n">Contadores sin identificador (cada paso cuenta una vez por visita). Carga mediana hasta poder jugar: ${loadMed}</p>
<table>${rw(["Paso", "Todos", "🖥️ ordenador", "📱 móvil", ...portals])}${steps.map(([k, n]) => rw([n, cnt(k), cdv(k, "pc"), cdv(k, "mov"), ...portals.map((p) => cnt(k, p))])).join("")}</table>
<h2>Anónimo por día</h2><table>${rw(["Día", "Abren", "Disparan (entr.)", "Partida real", "1 partida", "3 min", "6 min"])}${cdays.map(rw).join("")}</table>
<h2>Bienvenida por día (sin CrazyGames)</h2><p class="n">De los que ven la bienvenida, cuántos pulsan «¡VAMOS!». Quien repite el entrenamiento desde Ajustes también cuenta como que empieza.</p>
<table>${rw(["Día", "Ven la bienvenida", "Empiezan", "«Ya sé jugar»", "% que empieza"])}${wdays.map(rw).join("")}</table>`;
  const row = (c) => "<tr>" + c.map((x) => `<td>${esc(x)}</td>`).join("") + "</tr>";
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AMAGO · métricas</title>
<style>body{margin:0;background:#0e1440;color:#eef2ff;font:15px/1.5 system-ui,sans-serif}main{max-width:820px;margin:auto;padding:20px 16px}
h1{margin:0 0 4px}h2{margin:26px 0 8px;color:#ffd23a;font-size:18px}.k{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.c{background:#18205a;border-radius:12px;padding:12px}.c b{display:block;font-size:26px}.c small{color:#b9c3f2}table{width:100%;border-collapse:collapse}td{padding:6px 8px;border-bottom:1px solid #2a3480}
td:not(:first-child){text-align:right}.n{color:#b9c3f2;font-size:13px}</style></head><body><main>
<h1>AMAGO · métricas</h1><p class="n">Últimos 60 días · ${uids.length} jugadores con eventos · ${users.length} cuentas · almacenamiento: ${esc(store.kind)}</p>
<div class="k"><div class="c"><small>Vuelven al día siguiente (D1)</small><b>${pct(d1, d1n)}</b><small>${d1}/${d1n} · objetivo ≥35 %</small></div>
<div class="c"><small>Vuelven a la semana (D7)</small><b>${pct(d7, d7n)}</b><small>${d7}/${d7n} · objetivo ≥12 %</small></div>
<div class="c"><small>Vuelven al mes (D30)</small><b>${pct(d30, d30n)}</b><small>${d30}/${d30n} · objetivo ≥4 %</small></div>
<div class="c"><small>Duración mediana de ronda</small><b>${med}</b><small>${durs.length} rondas · objetivo 35-45 s</small></div></div>
${anon}
<h2>Embudo de la primera sesión (con permiso)</h2><table>${fnRows.map(([n, v]) => row([n, v, pct(v, fnRows[0][1])])).join("")}</table>
<h2>Partidas</h2><table>${row(["Partidas terminadas", matches.length])}${row(["Ganan su primera partida", pct(fw, firstWin.length)])}${row(["Abandonos a mitad", quits])}${row(["Amagos usados", decoys])}${Object.entries(modes).map(([k, v]) => row(["Modo " + k, v])).join("")}</table>
<h2>Héroes (rondas)</h2><table>${row(["Héroe", "Rondas", "Ganadas"])}${Object.entries(H).sort((a, b) => b[1].n - a[1].n).map(([h, v]) => row([h, v.n, pct(v.w, v.n)])).join("")}</table>
<h2>Jugadores por día</h2><table>${row(["Día", "Activos", "Nuevos"])}${dau.map(row).join("")}</table>
</main></body></html>`;
}

module.exports = { statsPage };
