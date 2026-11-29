# criaturas nuevas desde texto con FLUX.1-dev (HF PRO) + quitar fondo
import os,sys
from gradio_client import Client
from PIL import Image
from rembg import remove
c=Client('black-forest-labs/FLUX.1-dev',token=open(os.path.expanduser('~/.hf_token')).read().strip(),verbose=False)
STY=("Stylized 3D game character render, chunky cute proportions with big head, glossy vinyl toy look, soft studio lighting, "
     "mobile strategy game hero style, full body standing pose facing the camera at a slight angle, whole character visible including feet, "
     "plain pure white background, single character, no text, no shadow on background.")
J={
 "nw_pinza":"A heroic little red crab knight standing upright on two short legs, two big chunky claws, one claw raised proudly, tiny round steel helmet with a feather, big expressive eyes on stalks, confident grin.",
 "nw_puas":"A cheeky hedgehog warrior standing upright, big teal-blue spiky quills, tan face and belly, brown leather scarf and wrist wraps, small fists ready, mischievous smile.",
 "nw_nieve":"A round penguin ice mage standing upright, light blue knitted scarf, tiny wizard hat with a snowflake, holding a short ice wand with a glowing snowflake, determined eyes.",
 "nw_tinta":"A cute purple octopus ninja standing on its curled tentacles, black ninja mask band around the eyes with long tails, two tentacles holding small ink bombs, sly smile.",
 "nw_chispa":"A small yellow hamster engineer standing upright, oversized aviator goggles on the forehead, orange overalls, holding a big wrench crackling with tiny sparks, excited grin.",
 "nw_raiz":"A cute walking tree stump creature standing upright, mossy green leafy hair, wooden bark body with a friendly carved face, small branch arms, little mushrooms on its shoulders.",
 "nw_coraza":"A sturdy little green tortoise explorer standing upright on two legs, big domed brown shell on its back with golden rim like a round shield, small brass explorer helmet, tiny sturdy arms crossed, calm wise smile, short stubby legs.",
 "nw_brillo":"A cute chubby firefly sprite standing upright, round soft body, glowing warm yellow lantern-shaped belly, four small translucent wings, big sparkly eyes, two curly antennae with tiny glowing tips, holding a small brass lantern.",
 "nw_mimo":"A playful chameleon painter standing upright on two legs, body with soft gradient of turquoise, pink and yellow patches, curly spiral tail, big round swiveling eyes, small red beret, holding a paintbrush, cheeky grin.",
 "nw_cuerno":"A chunky little grey rhinoceros gladiator standing upright, one big rounded horn, bronze shoulder armor and belt, tiny tail, strong short arms with fists, determined friendly face.",
 "nw_globo":"A round orange-and-white pufferfish creature puffed up like a ball with soft rounded spikes, standing on two tiny feet, small fins as hands, little blue sailor hat, big surprised cute eyes.",
}
os.makedirs('art/h3d/new/out',exist_ok=True)
for k in (sys.argv[1].split(',') if len(sys.argv)>1 else J):
  for seed in [int(s) for s in os.environ.get('SEEDS','11,22').split(',')]:
    out=f'art/h3d/new/out/{k}_{seed}.png'
    if os.path.exists(out):continue
    try:r,_=c.predict(J[k]+" "+STY,seed,False,1024,1024,3.5,28,api_name='/infer')
    except Exception as e:print(k,seed,'ERR',str(e)[:200],flush=True);continue
    p=r['path'] if isinstance(r,dict) else r
    remove(Image.open(p).convert('RGB')).save(out);print('saved',k,seed,flush=True)
