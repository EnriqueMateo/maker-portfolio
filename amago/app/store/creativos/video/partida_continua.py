"""Vídeo continuo de una partida real contra el ordenador (sin cortes ni rótulos), en inglés, 1920x1080 a 30 fps.
Uso: DUR=26 OUT_MP4=salida.mp4 python3 partida_continua.py   (vertical 2:3 para CrazyGames: VW=720 VH=1080)"""
import sys,os,json,subprocess,threading,functools,http.server,time
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import grabar as g
from playwright.sync_api import sync_playwright
VW=int(os.environ.get("VW","1280")); VH=int(os.environ.get("VH","720")); FPS=30; DUR=float(os.environ.get("DUR","26")); OUT=os.environ.get("OUT_MP4","partida.mp4")
srv=http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(g.Mudo,directory=g.RAIZ)); threading.Thread(target=srv.serve_forever,daemon=True).start()
JUEGA="""()=>{ if(!R||R.over||R.paused||UI.screen!=='game')return; const p=R.heroes.p,now=R.now,c=AMAGO.HEROES?AMAGO.HEROES[p.id||p.h]:null; const W=window.__w=window.__w||{mv:0,sh:0,n:0}; W.n++;
  const peligro=R.projs.some(q=>q.o==='b'&&(q.cells||q.tiles||[]).some(t=>(t.x??t[0])===p.x&&(t.y??t[1])===p.y));
  const libre=[[1,0],[-1,0],[0,1],[0,-1]].map(d=>[p.x+d[0],p.y+d[1]]).filter(t=>t[0]>=0&&t[0]<5&&t[1]>=0&&t[1]<5);
  if((peligro||now-W.mv>3.2)&&now-W.mv>.5&&R.elx.p>=1){const t=libre[(W.n*7)%libre.length];W.mv=now;onTile('p',t[0],t[1]);return;}
  const m=R.marks.b.filter(m=>!m.until||m.until>now).pop(); if(m&&now-W.sh>1.6&&R.elx.p>=3){W.sh=now;onTile('b',m.x,m.y);}
}"""
with sync_playwright() as p:
    b=p.chromium.launch(channel="chrome",headless=True,args=["--mute-audio","--use-angle=metal","--enable-gpu","--ignore-gpu-blocklist","--hide-scrollbars"])
    c=b.new_context(viewport={"width":VW,"height":VH},device_scale_factor=1.5); q=c.new_page(); q.set_default_timeout(60000); err=[]; q.on("pageerror",lambda e:err.append(str(e)[:150]))
    q.add_init_script(g.INIT%(json.dumps("en"),json.dumps(json.dumps(g.SAVE))))
    q.goto(f"http://127.0.0.1:{srv.server_port}/index.html",wait_until="load"); q.wait_for_function("()=>{try{return UI.screen==='home'}catch(e){return false}}"); q.wait_for_timeout(1500)
    cdp=c.new_cdp_session(q)
    class RJ(g.Reloj):
        def __init__(s,page):
            s.p=page; s.c=cdp; s.n=0; cdp.on("Emulation.virtualTimeBudgetExpired",lambda *_:setattr(s,"n",s.n+1)); cdp.send("Emulation.setDeviceMetricsOverride",{"width":VW,"height":VH,"deviceScaleFactor":1.5,"mobile":False}); cdp.send("Emulation.setVirtualTimePolicy",{"policy":"pause"})
    rj=RJ(q)
    q.evaluate("""()=>{localStorage.setItem('amago-acc',JSON.stringify({id:'rec',secret:'rec',email:'rec@amago'}));ACC={id:'rec',secret:'rec',email:'rec@amago'};S.tips=new Proxy({},{get:()=>1});UI.modal=null;
      G={online:false,score:{p:0,b:0},round:1,used:{p:[],b:[]},tutorial:false,opp:{name:'Spark',tro:151},oppPool:['brasa','rayo','muro']};G.pickSel='flecha';startRound();}""")
    for _ in range(400):
        if q.evaluate("()=>!!(R&&B3&&R.heroes&&R.paused===false&&UI.screen==='game'&&!UI.modal)"): break
        rj.mas(50)
    ff=subprocess.Popen(["ffmpeg","-y","-loglevel","error","-f","image2pipe","-c:v","mjpeg","-framerate",str(FPS),"-i","-","-c:v","libx264","-pix_fmt","yuv420p","-crf","20","-preset","medium","-movflags","+faststart",OUT],stdin=subprocess.PIPE)
    t0=time.time(); fin=None
    for f in range(int(DUR*FPS)):
        if f%6==0: q.evaluate(JUEGA)
        rj.mas(1000/FPS); ff.stdin.write(rj.foto())
        if f%90==0: print(f"{f/FPS:.0f}s",q.evaluate("()=>({s:UI.screen,now:+R.now.toFixed(1),yo:R.heroes.p.hp,riv:R.heroes.b.hp,fin:R.over})"),flush=True)
    ff.stdin.close(); ff.wait(); print("errores",err[:3],f"{time.time()-t0:.0f}s",flush=True); os._exit(0)
