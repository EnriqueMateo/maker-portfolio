# AMAGO en portales de juegos web (gratis, sin mantenimiento)

La misma partida que en el móvil, jugable en el navegador. Los portales ya tienen el tráfico: tú solo subes el .zip una vez. En la versión web sale un botón «Móvil» (y, tras algunas victorias, un aviso al final) que lleva a la App Store.

## 1. Preparar el .zip

**Recomendado: el .zip que se actualiza solo** (`app/portal/amago-web-itch-embed.zip`, 1 KB). Abre dentro del portal el juego del servidor, así que cada mejora que subo llega sola al portal: lo subes una vez y te olvidas.
```
cd amago/app
AMAGO_SERVER=https://maker-portfolio-production-7712.up.railway.app node scripts/build-portal.js itch --embed
```
Única pega: en Safari, el progreso de quien juega como invitado dentro del portal puede borrarse; con cuenta (Apple o correo) se guarda siempre.

Alternativa con todos los archivos dentro (no se actualiza sola, hay que volver a subirla):
```
cd amago/app
AMAGO_SERVER=https://maker-portfolio-production-7712.up.railway.app node scripts/build-portal.js itch
```
Sale `app/portal/amago-web-itch.zip` (~45 MB). Para CrazyGames: el mismo comando con `crazygames` (allí el botón de la App Store va apagado porque no permiten enlaces a otras tiendas).

## 2. itch.io (empieza aquí: aprueban al momento)
1. Crea la cuenta en itch.io (gratis) → «Upload new project».
2. **Kind of project:** HTML. Sube el .zip y marca «This file will be played in the browser».
3. **Viewport:** 400 × 780, marca «Mobile friendly» (vertical) y «Fullscreen button».
4. **Título:** `AMAGO: Blind Duel` · **Precio:** gratis · **Género:** Strategy · **Tags:** `pvp, 1v1, multiplayer, strategy, hide-and-seek, bluffing, cute, mobile, browser, real-time`.
5. **Descripción** (en inglés, el público de itch es internacional):
   > Real-time 1v1 blind duels. Your hero hides on your island, your rival's on theirs: nobody sees anybody. Move, read the footprints and strike first, or leave a FEINT so they shoot where you are not. 9 heroes, a 5-world campaign with bosses, online matches and private rooms. Free, no ads. Also on the App Store.
6. Capturas: usa las de `store/capturas/en` y una portada de 630×500.

## 3. CrazyGames (más tráfico, revisan el juego)
1. developer.crazygames.com → «Submit game» con el .zip de `crazygames`.
2. Primero lo ponen en «Basic launch» (unos días de prueba con tráfico real). Si los jugadores vuelven y juegan rato, pasa a «Full launch» y les reparte el juego a millones de visitas al mes.

## Qué esperar (realista)
- itch.io: 3-15 jugadores al día al principio, que bajan si no se actualiza.
- CrazyGames: si supera el «Basic launch», decenas o cientos de jugadores al día; si no, casi nada.
- De la web a la App Store pasa poca gente (1-3 %), pero los jugadores web cuentan como jugadores (rellenan el online y suben las métricas).

## El enlace de reto (lo que más puede crecer solo)
En «Con amigos» → crear sala, ahora hay un botón **ENVIAR RETO**. Manda un enlace (`…/s/ABCD`) por WhatsApp o donde sea: tu amigo lo abre y juega contra ti en el navegador al momento, sin instalar nada. Desde la app de iPhone el enlace también funciona. Al compartir una jugada, el texto lleva otro enlace (`…/j`) que manda a la App Store desde iPhone y al juego web desde lo demás.

Consejo: en Railway puedes cambiar gratis la dirección por una más corta (Settings → Networking → editar el dominio, p. ej. `amago.up.railway.app`). Si lo haces, avísame y cambio la dirección del servidor en la app.

## Y8 (condiciones leídas el 19-12-2026: developer.y8.com/terms y docs.y8.com)

- **Se sube el juego completo, no el .zip que abre el servidor:** `AMAGO_SERVER=https://maker-portfolio-production-7712.up.railway.app node scripts/build-portal.js y8` → `app/portal/amago-web-y8.zip` (~90 MB). No se actualiza solo: con cada mejora importante se vuelve a subir.
- No admiten enlaces externos, pagos propios ni cuentas propias dentro del juego. Con `portal=y8` ya van apagados, y la política de privacidad se lee dentro del juego.
- No piden exclusiva. Admiten juegos hechos con ayuda de IA, pero hay que rellenar su declaración de IA con la verdad.
- Para registrarse hay que tener 18 años.
- **Fecha:** las fichas creadas en el portal antes del 1 de enero de 2027 se pueden retirar cuando se quiera; las posteriores comprometen a 12 meses.
- Piden un vídeo horizontal de 15 s o más, **de partida continua, sin cortes ni rótulos** (se graba con `creativos/video/partida_continua.py`; los de CrazyGames no valen) e imágenes con medidas exactas: 760×570, 1280×720, 1920×1080 y 1080×1920, sin direcciones web.
- Su SDK es obligatorio. Ya está preparado: se construye con `Y8_APP_ID=<App ID de la ficha> AMAGO_SERVER=… node app/scripts/build-portal.js y8`. El App ID de AMAGO es `6b26bd1d42fe753a48755fb5` (va dentro del juego, no es secreto; ficha: developer.y8.com/games/amago/edit). Sin él, el .zip no lleva el SDK y no vale para enviar.
- Exigen que el juego se pare y se calle al perder el foco (no solo al cambiar de pestaña): hecho en `Y8P` (index.html), solo en su portal.
- El estudio pasa primero por su aprobación («Waiting for Approval»). Si rechazan el juego, hay que esperar cada vez más para reenviarlo (6 h, 12 h, 24 h, 2 días, 5 días): enviar solo cuando esté todo probado.
- Los textos de la ficha están en `lanzamiento/y8/ficha.md`.

## Pruebas con jugadores reales y sitios que quedan (leído el 19-12-2026)

| Sitio | Qué da | Condiciones | Estado |
|---|---|---|---|
| **Poki, pruebas** ([guía](https://developers.poki.com/guide/playtesting)) | 10 grabaciones de jugadores reales por ronda, con botones pulsados, duración, país y dispositivo. Después, prueba con 500 jugadores: se pasa con más de 3 min de media y un 25 % de partidas de más de 3 min | Gratis, sin límite de rondas. Exclusiva web solo si se publica con ellos. No dicen nada de IA | Solicitud enviada el 19-12-2026 (declarada la ayuda de IA); esperando respuesta |
| **itch.io, Playtest & Feedback Exchange** ([nº 12](https://itch.io/jam/playtest-feedback-exchange-jam-12), hasta el 1-2-2027) | Comentarios de otros creadores | Hay que probar y comentar 3 juegos de otros. No aclara si entran los juegos hechos con ayuda de IA: preguntar antes | Enrique |
| **GamePix** ([normas](https://partners.gamepix.com/guidelines/submission)) | Portal con muchos sitios asociados | Sin exclusiva si se marca «Allow Distribution». Admite juegos sin su SDK y con multijugador propio. Prohíbe estadísticas externas: habría que quitar las nuestras | Estudiar |
| **Playgama** ([condiciones](https://developer.playgama.com/terms), [requisitos](https://wiki.playgama.com/playgama/game-requirements/content-requirements)) | Reparte el juego a muchos portales; estadísticas propias y una zona de pruebas (playgama.ai) | Sin exclusiva, pero puede dar el juego a otros portales sin avisar (choca con la exclusiva web de Poki). Salir exige 3 meses de aviso; responsabilidad sin tope por derechos de autor; tribunales de Dubái. Su SDK, nada cargado de fuera y sin estadísticas externas. Admite ayuda de IA revisada por el creador, no juegos 100 % IA. En la zona de pruebas, las condiciones las tiene que aceptar una persona, no un agente | En espera hasta que conteste Poki |
| **Lagged** (lagged.dev) | Portal grande | Obliga a poner anuncios en el juego | Descartado mientras no haya anuncios |
| **Newgrounds** | Votos de la comunidad | No admite juegos generados con IA | Descartado |
