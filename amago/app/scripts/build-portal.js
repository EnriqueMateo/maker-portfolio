// Versión web del juego para portales gratuitos (itch.io, CrazyGames…), lista para subir como .zip.
// Uso: AMAGO_SERVER=https://… node scripts/build-portal.js [itch|crazygames] [--embed]
// --embed: un .zip diminuto que abre el juego del servidor dentro del portal. Se sube UNA vez y se actualiza solo con cada push
//          (inconveniente: en Safari el progreso del invitado puede no guardarse dentro del portal; con cuenta sí).
// En CrazyGames no se permiten enlaces a otras tiendas: allí el botón «Móvil» va apagado.
"use strict";
const fs = require("fs"), path = require("path"), { execSync } = require("child_process");
const SRC = path.join(__dirname, "..", ".."), P = (process.argv[2] || "itch").toLowerCase();
const OUT = path.join(__dirname, "..", "portal", P), ZIP = path.join(__dirname, "..", "portal", `amago-web-${P}.zip`);
const SERVER = (process.env.AMAGO_SERVER || "").replace(/\/+$/, "");
const EMBED = process.argv.includes("--embed");
const DIRS = ["vendor", "fonts", "models", "portraits", "arenas", "sprites", "skins", "props", "ui", "anim", "kk", "h3d", "sfx", "music"];
if (!/^https:\/\//.test(SERVER)) { console.error("Falta AMAGO_SERVER (https://…)."); process.exit(1); }
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
if (EMBED && P === "gamedistribution") {
  // GameDistribution: su SDK va en este envoltorio (su dominio). Anuncio previo al cargar y, cuando el juego lo pide
  // (al volver al menú, como mucho cada 3 partidas), uno entre partidas. Durante el anuncio el juego se silencia.
  const GID = (process.env.GD_GAME_ID || "").trim();
  if (!/^[a-f0-9]{32}$/i.test(GID)) { console.error("Falta GD_GAME_ID (el Game ID de 32 caracteres del panel de GameDistribution)."); process.exit(1); }
  fs.writeFileSync(path.join(OUT, "index.html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>AMAGO</title>
<style>html,body{margin:0;height:100%;background:#1b2a6b;overflow:hidden}iframe{border:0;width:100%;height:100%;display:block}</style></head>
<body><iframe id="f" src="${SERVER}/?portal=gamedistribution" allow="fullscreen; autoplay; clipboard-write" allowfullscreen></iframe>
<script>
var f=document.getElementById("f"),tell=function(ev){try{f.contentWindow.postMessage({amago:"gd",ev:ev},"*");}catch(e){}};
window.GD_OPTIONS={gameId:${JSON.stringify(GID)},onEvent:function(e){
  if(e.name==="SDK_GAME_PAUSE")tell("pause");
  else if(e.name==="SDK_GAME_START")tell("resume");
  else if(e.name==="SDK_READY"){try{gdsdk.showAd();}catch(x){}}}};
window.addEventListener("message",function(e){var d=e.data;if(!d||d.amago!=="gd"||e.source!==f.contentWindow)return;
  if(d.ad==="midroll"&&window.gdsdk&&gdsdk.showAd){try{gdsdk.showAd();}catch(x){}}});
(function(d,s,id){var js,fjs=d.getElementsByTagName(s)[0];if(d.getElementById(id))return;js=d.createElement(s);js.id=id;js.src="https://html5.api.gamedistribution.com/main.min.js";fjs.parentNode.insertBefore(js,fjs);}(document,"script","gamedistribution-jssdk"));
</script></body></html>`);
  const zip = ZIP.replace(/\.zip$/, "-embed.zip"); fs.rmSync(zip, { force: true });
  execSync(`cd "${OUT}" && zip -qr -9 "${zip}" .`);
  console.log(`listo: ${zip} · GameDistribution con anuncios (solo en este portal) · se actualiza solo`);
  process.exit(0);
}
if (EMBED) {
  const links0 = P !== "crazygames" && P !== "y8";
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "index.html"), `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>AMAGO</title>
<style>html,body{margin:0;height:100%;background:#1b2a6b;overflow:hidden}iframe{border:0;width:100%;height:100%;display:block}</style></head>
<body><iframe src="${SERVER}/?portal=${P}" allow="fullscreen; autoplay; clipboard-write; web-share" allowfullscreen></iframe></body></html>`);
  const zip = ZIP.replace(/\.zip$/, "-embed.zip"); fs.rmSync(zip, { force: true });
  execSync(`cd "${OUT}" && zip -qr -9 "${zip}" .`);
  console.log(`listo: ${zip} · abre ${SERVER}/?portal=${P} · se actualiza solo · enlaces a la App Store: ${links0 ? "sí" : "no"}`);
  process.exit(0);
}
for (const d of DIRS) { const f = path.join(SRC, d); if (fs.existsSync(f)) fs.cpSync(f, path.join(OUT, d), { recursive: true }); }
// Y8 exige su SDK: el App ID sale en la ficha del juego de su portal. Sin él se avisa y el .zip solo sirve para probar.
const y8app = P === "y8" ? (process.env.Y8_APP_ID || "").trim() : "";
if (P === "y8" && !/^[A-Za-z0-9_-]{6,64}$/.test(y8app)) { if (y8app) { console.error("Y8_APP_ID no tiene buena pinta."); process.exit(1); } console.warn("Aviso: sin Y8_APP_ID el .zip no lleva el SDK de Y8."); }
const links = P !== "crazygames" && P !== "gamedistribution" && P !== "y8";
const boot = `<script>window.AMAGO_SERVER=${JSON.stringify(SERVER)};window.AMAGO_PORTAL=${JSON.stringify(P)};window.AMAGO_PORTAL_LINKS=${links}${y8app ? ";window.AMAGO_Y8_APP=" + JSON.stringify(y8app) : ""}</script>`;
fs.writeFileSync(path.join(OUT, "index.html"), fs.readFileSync(path.join(SRC, "index.html"), "utf8").replace(/<head>/i, (m) => m + boot));
fs.rmSync(ZIP, { force: true });
execSync(`cd "${OUT}" && zip -qr -9 "${ZIP}" . -x "*.DS_Store"`);
console.log(`listo: ${ZIP} (${(fs.statSync(ZIP).size / 1e6).toFixed(1)} MB) · portal ${P} · enlaces a la App Store: ${links ? "sí" : "no"}`);
