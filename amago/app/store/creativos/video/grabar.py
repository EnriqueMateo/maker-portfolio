"""Graba escenas reales de AMAGO en vertical (1080×1920) con rótulos, música y efectos del propio juego (todo CC0).
El reloj del navegador va a mano, fotograma a fotograma: sale fluido aunque el Mac vaya lento, y sin sonido por los altavoces.
Uso: python3 grabar.py es amago truco     (sin nombres: todas)   ·   FPS=10 python3 grabar.py es   (borrador rápido)
Sale en app/store/lanzamiento/clips/<escena>_<idioma>.mp4"""
import base64, functools, http.server, json, os, subprocess, sys, threading, time
from playwright.sync_api import sync_playwright
from escenas import ESCENAS

AQUI = os.path.dirname(os.path.abspath(__file__)); RAIZ = os.path.abspath(os.path.join(AQUI, "..", "..", "..", ".."))
OUT = os.environ.get("OUT") or os.path.join(RAIZ, "app/store/lanzamiento/clips"); FPS = int(os.environ.get("FPS", "60")); FIN = 1.8
SAVE = {"tutDone": 1, "games": 14, "wins": 9, "name": "Hoshi", "tro": 140, "troMax": 140, "welcome": 1, "seen": 99999, "mode": "bot", "diff": "normal", "fw": 99999,
        "gemOnce": {"acc": 1, "firstwin": 1}, "unl": ["flecha", "brasa", "sombra", "muro", "ojo", "truco", "rayo", "bum", "mina", "mira", "pinza", "nieve", "tinta"]}
SFX = {"tap": "tap", "sel": "sel", "hit": "hit", "hurt": "hurt", "ko": "ko", "kill": "kill", "miss": "miss", "near": "near", "shoot": "shoot", "fire": "shoot", "go": "go", "pop": "pop", "quake": "quake", "win": "win"}

class Mudo(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

INIT = """(() => {
  const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = cb => raf(() => cb(performance.now()));
  AudioContext.prototype.resume = function(){ return Promise.resolve(); };
  localStorage.setItem('amago-lang', %s); localStorage.setItem('amago-v3', %s);
})()"""

ROTULOS = r"""(() => {
  const st = document.createElement('style'); st.textContent = `
  .vo{position:fixed;left:0;right:0;z-index:99999;pointer-events:none;display:flex;justify-content:center;font-family:'Lilita One';color:#fff;text-align:center}
  .vo .o{-webkit-text-stroke:3px #13163a;paint-order:stroke fill;text-shadow:0 3px 0 #13163a;line-height:1.04}
  .vo.hook{top:44px}.vo.hook>div{background:#ff3b52;border:3px solid #13163a;border-radius:14px;padding:6px 14px 9px;box-shadow:0 5px 0 #13163a;font-size:32px;transform:rotate(-2deg);max-width:336px}
  .vo.pill{top:314px}.vo.pill>div{background:#fff3c4;color:#13163a;border:2.5px solid #13163a;border-radius:10px;padding:5px 12px;box-shadow:0 4px 0 #13163a;font:900 18px Nunito;max-width:326px;animation:voin .25s cubic-bezier(.2,1.6,.4,1)}
  .vo.big{top:250px;font-size:62px}.vo.big>div{transform:rotate(-5deg);animation:vobig .3s cubic-bezier(.2,1.6,.4,1)}
  .vo.num{top:388px;font-size:130px;color:#ffd23a}.vo.num>div{animation:vobig .25s cubic-bezier(.2,1.6,.4,1)}
  .vofin{position:fixed;inset:0;z-index:100000;background:radial-gradient(60% 50% at 50% 42%,#3a8cff,#1d4fd0 45%,#0b1a6a 80%);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;font-family:'Lilita One';color:#fff;text-align:center}
  .vofin .l{font-size:84px;color:#ffd23a;-webkit-text-stroke:4px #13163a;paint-order:stroke fill;text-shadow:0 5px 0 #13163a;animation:vobig .35s cubic-bezier(.2,1.6,.4,1)}
  .vofin img{height:170px;object-fit:contain}.vofin .t{font-size:30px;-webkit-text-stroke:3px #13163a;paint-order:stroke fill;padding:0 18px;line-height:1.1}.vofin .s{font:800 17px Nunito;color:#dbe6ff;padding:0 20px}
  .vodedo{position:fixed;z-index:99998;font-size:44px;pointer-events:none;margin:-4px 0 0 -6px;animation:vodedo .55s linear forwards;filter:drop-shadow(0 2px 2px #0008)}
  .vopista{position:fixed;z-index:99997;font-size:34px;line-height:1;pointer-events:none;margin:-50px 0 0 -17px;animation:vopista .5s ease-in-out infinite alternate;filter:drop-shadow(0 2px 2px #0008)}@keyframes vopista{to{transform:translateY(-7px)}}
  @keyframes voin{from{transform:scale(.6);opacity:0}}@keyframes vobig{from{transform:scale(.4) rotate(-5deg)}}
  @keyframes vodedo{0%{transform:translateY(26px);opacity:0}36%{transform:none;opacity:1}60%{transform:none;opacity:1}100%{opacity:0}}`; document.head.appendChild(st);
  const put = (c, html, d) => { document.querySelectorAll('.vo.' + c).forEach(e => e.remove()); const e = document.createElement('div'); e.className = 'vo ' + c; e.innerHTML = html; document.body.appendChild(e); setTimeout(() => e.remove(), d * 1000); };
  window.VO = {
    hook: (t, d) => put('hook', '<div class="o">' + t + '</div>', d), pill: (t, d, c) => put('pill', '<div' + (c ? ' style="background:' + c + '"' : '') + '>' + t + '</div>', d),
    big: (t, d, c) => put('big', '<div class="o" style="color:' + (c || '#ffcf3a') + '">' + t + '</div>', d), num: n => put('num', '<div class="o">' + n + '</div>', .85),
    dedo: (b, x, y) => { const c = B3.screenPos(b, x, y, .2), e = document.createElement('div'); e.className = 'vodedo'; e.textContent = '👆'; e.style.left = c.x + 'px'; e.style.top = c.y + 'px'; document.body.appendChild(e); setTimeout(() => e.remove(), 560); },
    pista: (b, x, y, d) => { const c = B3.screenPos(b, x, y, .2), e = document.createElement('div'); e.className = 'vopista'; e.innerHTML = '<svg width="34" height="38" viewBox="0 0 34 38"><path d="M11 3h12v15h8L17 35 3 18h8z" fill="#ffd23a" stroke="#13163a" stroke-width="3.5" stroke-linejoin="round"/></svg>'; e.style.left = c.x + 'px'; e.style.top = c.y + 'px'; document.body.appendChild(e); setTimeout(() => e.remove(), d * 1000); },
    fin: (t, s, h) => { document.querySelectorAll('.vo,.vodedo,.vopista').forEach(e => e.remove()); const e = document.createElement('div'); e.className = 'vofin'; e.innerHTML = '<div class="l">AMAGO</div><img src="sprites/' + h + '.webp"><div class="t">' + t + '</div><div class="s">' + s + '</div>'; document.body.appendChild(e); } };
  /* atajos para las escenas: disparo o paso de cada lado con energía de sobra */
  window.yo = (b, x, y) => { R.elx.p = 10; R.heroes.p.cdUntil = 0; onTile(b, x, y); };
  window.amagoYo = (x, y) => { R.elx.p = 10; R.heroes.p.decoyUntil = 0; AMAGO.amago(R, 'p', x, y, ui); };
  window.rival = (x, y) => { R.elx.b = 10; R.heroes.b.cdUntil = 0; AMAGO.fire(R, 'b', x, y, ui); };
  window.rivalVa = (x, y) => { R.elx.b = 10; AMAGO.moveTo(R, 'b', x, y); };
  window.__s = []; const o = window.sfx; window.sfx = n => { window.__s.push([performance.now(), n]); };
  document.querySelectorAll('img[src*="sprites/"]').length;
  for (const h of ['flecha','brasa','sombra','muro','truco','rayo','bum','mina','nieve','tinta']) { const i = new Image(); i.src = 'sprites/' + h + '.webp'; (window.__i = window.__i || []).push(i); }
})()"""

class Reloj:
    """Avanza el reloj virtual de Chrome."""
    def __init__(s, page): s.p = page; s.c = page.context.new_cdp_session(page); s.n = 0; s.c.on("Emulation.virtualTimeBudgetExpired", lambda *_: setattr(s, "n", s.n + 1)); s.c.send("Emulation.setDeviceMetricsOverride", {"width": 360, "height": 640, "deviceScaleFactor": 3, "mobile": True}); s.c.send("Emulation.setVirtualTimePolicy", {"policy": "pause"})
    def mas(s, ms):
        k = s.n; s.c.send("Emulation.setVirtualTimePolicy", {"policy": "advance", "budget": ms})
        while s.n == k: s.p.evaluate("1")
    def foto(s): return base64.b64decode(s.c.send("Page.captureScreenshot", {"format": "jpeg", "quality": 92, "captureBeyondViewport": False})["data"])

def monta(e, page, rj):
    page.evaluate("""e => { localStorage.setItem('amago-acc', JSON.stringify({id:'rec',secret:'rec',email:'rec@amago'})); ACC = {id:'rec',secret:'rec',email:'rec@amago'}; S.tips = new Proxy({}, {get:()=>1});
      UI.modal = null; G = {online:false,score:{p:0,b:0},round:1,used:{p:[],b:[]},tutorial:false,opp:{name:'Chispa',tro:151},oppPool:[e.rival]}; G.pickSel = e.yo; startRound(); }""", e)
    for _ in range(400):
        if page.evaluate("()=>!!(R&&B3&&R.heroes&&R.paused===false&&UI.screen==='game'&&!UI.modal&&!document.querySelector('.banner'))"): break
        rj.mas(50)
    else: raise RuntimeError("la ronda no empieza")
    page.evaluate("""e => { const p = R.heroes.p, b = R.heroes.b; [p.x,p.y] = e.pos; [b.x,b.y] = e.posRival; p.path = []; b.path = []; R.boosts = []; R.projs = []; R.marks = {p:[],b:[]};
      if (e.vidaRival) b.hp = e.vidaRival; if (e.vida) p.hp = e.vida; R.bot.passiveUntil = 1e9; R.bot.dodge = 0; R.bot.moveP = 0; R.nextBoost = 1e9; R.nextPing = 1e9; R.nextRadar = 1e9; R.now = e.seg || 12;
      if (R.now >= AMAGO.SUDDEN_T) { R.sudden = true; document.body.classList.add('sudden'); } document.querySelectorAll('.toast,.ftxt').forEach(x => x.remove()); }""", e)
    rj.mas(120)

def graba(nombre, lang, page, rj):
    e = ESCENAS[nombre]; i = 0 if lang == "es" else 1; T = lambda x: x[i] if isinstance(x, (list, tuple)) else x
    monta({k: e[k] for k in ("yo", "rival", "pos", "posRival", "vida", "vidaRival", "seg") if k in e}, page, rj)
    act = [(0, "VO.hook(%s,%s)" % (json.dumps(T(e["gancho"])), e.get("ganchoDura", 2.6)))]
    for a in e["pasos"]:
        t, k = a[0], a[1]
        if k == "toca": act += [(t - .2, "VO.dedo(%s)" % json.dumps(a[2:])[1:-1]), (t, "yo(%s)" % json.dumps(a[2:])[1:-1])]
        elif k in ("pill", "big"): act.append((t, "VO.%s(%s,%s,%s)" % (k, json.dumps(T(a[2])), a[3], json.dumps(a[4] if len(a) > 4 else None))))
        elif k == "pausa": act += [(t, "R.paused=true")] + [(t + n, "VO.num(%d)" % (3 - n)) for n in range(3)] + [(t + 3, "R.paused=false")]
        else: act.append((t, k))
    dur = e["dura"]; act.append((dur, "VO.fin(%s,%s,%s)" % (json.dumps(T(e["fin"])), json.dumps(T(["Duelos a ciegas 1 contra 1 · gratis<br>Búscalo: «AMAGO: Duelo a ciegas»", "Blind 1v1 duels · free<br>Search “AMAGO blind duel”"])), json.dumps(e["yo"]))))
    act = sorted(act, key=lambda a: a[0]); total = dur + FIN; t0 = page.evaluate("()=>{window.__s=[];return performance.now()}")
    mudo = os.path.join(OUT, f".{nombre}_{lang}.mp4"); fin = os.path.join(OUT, f"{nombre}_{lang}.mp4")
    ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", str(FPS), "-i", "-", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-maxrate", "6M", "-bufsize", "12M", "-preset", "medium", mudo], stdin=subprocess.PIPE)
    for f in range(round(total * FPS)):
        while act and act[0][0] <= f / FPS + 1e-6: page.evaluate("()=>{%s}" % act.pop(0)[1])
        rj.mas(1000 / FPS); ff.stdin.write(rj.foto())
    ff.stdin.close(); ff.wait()
    s = [((t - t0) / 1000, SFX[n]) for t, n in page.evaluate("window.__s") if n in SFX and 0 <= (t - t0) / 1000 < dur + .3][:40]
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-i", mudo, "-ss", str(e.get("musica", 8)), "-i", f"{RAIZ}/music/battle.m4a"]
    for _, n in s: cmd += ["-i", f"{RAIZ}/sfx/{n}.m4a"]
    fl = [f"[1:a]atrim=0:{total},asetpts=PTS-STARTPTS,volume=0.5,afade=t=out:st={total-0.5:.2f}:d=0.5[m]"] + [f"[{k+2}:a]adelay={int(t*1000)}:all=1[s{k}]" for k, (t, _) in enumerate(s)]
    fl.append("[m]" + "".join(f"[s{k}]" for k in range(len(s))) + f"amix=inputs={len(s)+1}:duration=first:normalize=0,alimiter=limit=0.95[a]")
    subprocess.run(cmd + ["-filter_complex", ";".join(fl), "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-t", str(total), "-movflags", "+faststart", fin], check=True); os.remove(mudo)
    print("OK ", fin, f"{total:.1f}s", len(s), "efectos", flush=True)

def main():
    lang = sys.argv[1] if len(sys.argv) > 1 else "es"; quien = sys.argv[2:] or list(ESCENAS); os.makedirs(OUT, exist_ok=True)
    if len(quien) > 1:  # cada escena en su propio proceso: si una falla o se atasca, las demás siguen
        return 1 if sum(subprocess.run([sys.executable, __file__, lang, n]).returncode != 0 for n in quien) else 0
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Mudo, directory=RAIZ)); threading.Thread(target=srv.serve_forever, daemon=True).start()
    mal = 0; t0 = time.time()
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome", headless=True, args=["--mute-audio", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--hide-scrollbars"])
        for n in quien:
            c = b.new_context(viewport={"width": 360, "height": 640}, device_scale_factor=3, is_mobile=True, has_touch=True); g = c.new_page(); g.set_default_timeout(60000)
            errs = []; g.on("pageerror", lambda x: errs.append(str(x))); g.add_init_script(INIT % (json.dumps(lang), json.dumps(json.dumps(SAVE))))
            try:
                g.goto(f"http://127.0.0.1:{srv.server_port}/index.html", wait_until="load"); g.wait_for_function("()=>{try{return UI.screen==='home'}catch(e){return false}}"); g.wait_for_timeout(1500)
                g.evaluate(ROTULOS); graba(n, lang, g, Reloj(g))
            except Exception as x: mal += 1; print("MAL", n, str(x)[:400], flush=True)
            if errs: print("    errores del juego:", errs[:3], flush=True)
        print(f"    {time.time()-t0:.0f} s en grabar", flush=True)
        threading.Timer(10, lambda: os._exit(1 if mal else 0)).start()  # con el reloj parado, Chrome a veces no responde al cierre
        b.close()
    os._exit(1 if mal else 0)

if __name__ == "__main__": sys.exit(main())
