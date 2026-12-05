"""Train a small offline route-display reader on rendered glyphs. Requires Pillow and numpy."""
import json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import os
rng = np.random.default_rng(21)
font_dir = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"
fonts = "arial arialbd segoeui segoeuib calibri calibrib tahoma tahomabd consola consolab verdana verdanab".split()
def samples(names, repeats):
    x, y = [], []
    for name in names:
        font = ImageFont.truetype(str(font_dir / (name + ".ttf")), 48)
        for char in "0123456789ABCDEFGHJKLMNPQRSTUVWXYZ":
            for _ in range(repeats if char.isdigit() else max(1, repeats//4)):
                im = Image.new("L",(90,90))
                ImageDraw.Draw(im).text((12,4),char,255,font=font)
                im = im.rotate(rng.uniform(-7,7),resample=Image.Resampling.BILINEAR)
                im = im.filter(ImageFilter.GaussianBlur(rng.uniform(0,.95))).point(lambda p: 255 if p>100 else 0)
                box = im.getbbox()
                digit = np.asarray(im.crop(box).resize((12,16),Image.Resampling.BOX)).flatten()/255
                x.append(np.r_[digit, min(1.5,(box[2]-box[0])/(box[3]-box[1]))])
                y.append(int(char) if char.isdigit() else 10)
    return np.array(x,dtype=np.float32),np.array(y)
x,y=samples(fonts,10)
w=rng.normal(0,.06,(193,48)).astype("f"); b=np.zeros(48,"f")
v=rng.normal(0,.1,(48,11)).astype("f"); c=np.zeros(11,"f")
for epoch in range(135):
    for ids in np.array_split(rng.permutation(len(y)),32):
        a=x[ids]; h=np.maximum(0,a@w+b); z=h@v+c
        p=np.exp(z-z.max(axis=1,keepdims=True)); p/=p.sum(axis=1,keepdims=True)
        p[np.arange(len(ids)),y[ids]]-=1; p/=len(ids)
        dh=(p@v.T)*(h>0)
        lr=.075 if epoch<90 else .025
        v-=lr*h.T@p; c-=lr*p.sum(0); w-=lr*a.T@dh; b-=lr*dh.sum(0)
xt,yt=samples(["trebuc","bahnschrift"],6)
print("Held-out synthetic glyph accuracy:",round(float((((np.maximum(0,xt@w+b)@v+c).argmax(1))==yt).mean()),3))
out=Path(__file__).resolve().parents[1]/"android/app/src/main/assets/companion/digits.json"
out.write_text(json.dumps({k:np.round(a.astype(float),5).flatten().tolist() for k,a in dict(w=w,b=b,v=v,c=c).items()},separators=(",",":")))
