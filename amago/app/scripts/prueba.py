"""Prueba rápida de AMAGO antes de subir: arranca el servidor en local, abre el juego en 3 pantallas (es/en),
comprueba que un jugador nuevo ve el botón de empezar en cualquier tamaño y que otro termina una partida, sin errores de JavaScript.
Uso: python3 app/scripts/prueba.py   (sale con 0 si todo va bien). Necesita `npm ci` en amago/ y playwright (pip) con Chrome o chromium."""
import json, os, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PORT = int(os.environ.get("PRUEBA_PORT", "8791")); URL = f"http://localhost:{PORT}/"
SAVE = {"games": 2, "wins": 2, "tutDone": 1, "tro": 25, "unl": ["flecha", "brasa"], "fav": "flecha", "name": "Prueba"}
CASOS = [("es", 390, 844), ("en", 844, 390), ("es", 1280, 720)]
# marcos de portales y móviles tumbados: el botón de empezar tiene que verse entero sin desplazar (Y8 usa 780x413)
MARCOS = [(780, 413), (667, 300), (844, 390), (960, 540), (1024, 600), (320, 568), (390, 844)]
FUERA = """()=>[...document.querySelectorAll('.tutw button')].filter(b=>{const r=b.getBoundingClientRect();return r.top<-2||r.left<-2||r.bottom>innerHeight+2||r.right>innerWidth+2}).map(b=>b.dataset.a)"""
GPU = ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] if sys.platform == "darwin" else ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]

def navegador(p):
    args = ["--mute-audio"] + GPU
    try: return p.chromium.launch(channel="chrome", headless=True, args=args)
    except Exception: return p.chromium.launch(headless=True, args=args)

def pagina(b, lang, w, h, save, errs):
    c = b.new_context(viewport={"width": w, "height": h}, has_touch=w < 900, is_mobile=w < 900)
    g = c.new_page(); g.set_default_timeout(120000); g.on("pageerror", lambda e: errs.append(str(e)))
    g.add_init_script("AudioContext.prototype.resume=function(){return Promise.resolve()};localStorage.setItem('amago-lang','%s');" % lang
                      + ("if(!sessionStorage.x){sessionStorage.x=1;localStorage.setItem('amago-v3',%s)}" % json.dumps(json.dumps(save)) if save else ""))
    g.goto(URL, wait_until="commit"); return c, g

def main():
    env = {k: v for k, v in os.environ.items() if k not in ("DATABASE_URL", "RAILWAY_ENVIRONMENT")}; env["PORT"] = str(PORT)
    srv = subprocess.Popen(["node", "server/server.js"], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    mal = 0
    try:
        for _ in range(100):
            if srv.poll() is not None: print("MAL el servidor no arranca (¿puerto ocupado o falta npm ci?)"); return 1
            try: urllib.request.urlopen(URL + "health", timeout=1); break
            except Exception: time.sleep(.1)
        with sync_playwright() as p:
            b = navegador(p)
            for lang, w, h in CASOS:
                errs = []; paso = "jugador nuevo"
                try:
                    c, g = pagina(b, lang, w, h, None, errs)
                    g.wait_for_function("()=>{try{return UI.screen==='tutw'||UI.screen==='game'}catch(e){return false}}")
                    if g.evaluate("UI.screen") == "tutw":
                        for mw, mh in MARCOS:
                            g.set_viewport_size({"width": mw, "height": mh}); g.wait_for_timeout(150); f = g.evaluate(FUERA)
                            if f: errs.append(f"bienvenida a {mw}x{mh}: botones fuera de la vista {f}")
                    c.close()
                    paso = "partida completa"; c, g = pagina(b, lang, w, h, SAVE, errs)
                    g.wait_for_function("()=>{try{return UI.screen==='home'&&!!document.querySelector('[data-a=play]')}catch(e){return false}}")
                    g.evaluate("()=>{UI.modal=null;renderModal();document.querySelector('[data-a=play]').click()}")
                    t = time.time()
                    while g.evaluate("UI.screen") != "end":
                        if time.time() - t > 420: raise TimeoutError("la partida no termina; pantalla " + str(g.evaluate("UI.screen")))
                        g.evaluate("()=>{const f=document.querySelector('.fightbtn');if(f)f.click();if(R&&!R.over&&!R.paused)R.heroes.b.hp=0}"); g.wait_for_timeout(300)
                    g.wait_for_selector(".endrows>*", state="attached"); c.close()
                except Exception as e: errs.append(f"{paso}: {str(e)[:300]}")
                print(("MAL " if errs else "OK  ") + f"{lang} {w}x{h}", errs or "", flush=True); mal += bool(errs)
            b.close()
    finally: srv.terminate()
    return 1 if mal else 0

sys.exit(main())
