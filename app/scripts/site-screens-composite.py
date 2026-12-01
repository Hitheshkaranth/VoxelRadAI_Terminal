import numpy as np
from PIL import Image, ImageDraw, ImageFilter
SITE='/Users/hitheshkaranth/Documents/Skanda-Radiology/app/public/landing/site'
LAND='/Users/hitheshkaranth/Documents/Skanda-Radiology/app/public/landing'
def coeffs(dst, src):
    A=[];B=[]
    for (x,y),(u,v) in zip(dst,src):
        A+= [[x,y,1,0,0,0,-u*x,-u*y],[0,0,0,x,y,1,-v*x,-v*y]]; B+=[u,v]
    return np.linalg.solve(np.array(A,float),np.array(B,float)).tolist()
def fit(im, aspect):
    w,h=im.size
    if w/h>aspect: nw=round(h*aspect); return im.crop(((w-nw)//2,0,(w-nw)//2+nw,h))
    nh=round(w/aspect); return im.crop((0,0,w,nh))
def smooth(x,a,b): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def compose(name, quad, content, key, gain=1.0):
    base=Image.open(f'codex2/{name}.png').convert('RGB'); W,H=base.size
    (x0,y0),(x1,_),(_,y2),_=quad
    aw=np.hypot(quad[1][0]-quad[0][0],quad[1][1]-quad[0][1]); ah=np.hypot(quad[3][0]-quad[0][0],quad[3][1]-quad[0][1])
    c=fit(content, aw/ah) if content.size[0]/content.size[1]!=aw/ah else content
    cw,ch=c.size
    warped=c.transform((W,H),Image.PERSPECTIVE,coeffs(quad,[(0,0),(cw,0),(cw,ch),(0,ch)]),Image.BICUBIC)
    qm=Image.new('L',(W*4,H*4),0); ImageDraw.Draw(qm).polygon([(x*4,y*4) for x,y in quad],fill=255)
    qm=np.asarray(qm.resize((W,H),Image.LANCZOS)).astype(float)/255
    a=np.asarray(base).astype(float); k=key(a)
    k=np.asarray(Image.fromarray((k*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))).astype(float)/255
    m=(qm*k)[...,None]
    s=np.asarray(warped).astype(float)*gain
    out=a*(1-m)+s*m
    # keep a faint screen sheen from the original glow
    out=out*0.96+a*0.04*m+out*0.04*(1-m)
    Image.fromarray(np.clip(out,0,255).astype(np.uint8)).save(f'mock/{name}.png')
    Image.fromarray((m[...,0]*255).astype(np.uint8)).resize((W//3,H//3)).save(f'mock/mask-{name}.png')
lum=lambda a:a.mean(2)
analyse=Image.open(f'{SITE}/stage-analyse.webp').convert('RGB')
read=Image.open(f'{SITE}/stage-read.webp').convert('RGB')
review=Image.open(f'{SITE}/stage-review.webp').convert('RGB')
compose('about-hero',[(366,884),(918,884),(918,1185),(366,1185)],analyse,lambda a:smooth(lum(a),40,90))
compose('impact-remote',[(405,160),(1272,160),(1272,582),(405,582)],read,lambda a:smooth(a[...,0]-a[...,2],45,75)*smooth(lum(a),120,160))
compose('impact-second',[(372,118),(1497,52),(1489,736),(372,740)],review,lambda a:smooth(lum(a),45,75))
# light table: two chest films on a white panel
films=Image.new('RGB',(1600,1000),(246,244,240))
for i,f in enumerate(['cxr-69598','cxr-41481-skanda']):
    im=Image.open(f'{LAND}/{f}.webp').convert('RGB'); im.thumbnail((640,800)); films.paste(im,(150+i*700+(640-im.width)//2,100))
compose('impact-teaching',[(702,598),(1240,668),(1128,942),(380,712)],films,lambda a:smooth(lum(a),180,225))
