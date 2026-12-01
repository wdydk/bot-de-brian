"""Deterministic Discord tournament PNG; uses the same Pillow stack as score-card."""
import base64, io, json, math, sys
from PIL import Image, ImageDraw, ImageFont, ImageOps
FONT="/usr/share/fonts/truetype/dejavu/DejaVuSans"
def font(n,b=False): return ImageFont.truetype(FONT+("-Bold.ttf" if b else ".ttf"),n)
def clean(s): return " ".join(str(s or "").split())
def fit(d,s,f,w):
    s=clean(s)
    if d.textlength(s,font=f)<=w:return s
    while s and d.textlength(s+"…",font=f)>w:s=s[:-1]
    return s+"…"
def render(data):
    cap=max(2,min(15,int(data["capacity"])))
    players=data["players"][:cap]; rounds=data.get("rounds",[])
    ids=data.get("identities",{}); status=data["status"]
    reg=not rounds
    size=2**math.ceil(math.log2(cap)); levels=int(math.log2(size))
    W=1100 if reg else max(1100, 280*(levels+1)+60)
    H=232+math.ceil(cap/3)*116 if reg else 262+size*61
    im=Image.new("RGB",(W,H),"#12172b");d=ImageDraw.Draw(im)
    for y in range(H):
        a=y/H;d.line((0,y,W,y),fill=(18+int(7*a),23+int(7*a),43+int(9*a)))
    d.rounded_rectangle((2,2,W-3,H-3),24,outline="#354164",width=2)
    d.rectangle((28,25,34,102),fill="#8797ff")
    d.text((48,24),"TIMMY MAX  /  TSB COMPETITIVE",font=font(17,True),fill="#9baaff")
    d.text((48,51),fit(d,data["name"],font(34,True),W-325),font=font(34,True),fill="#f4f6ff")
    states={"registration":"INSCRIPCIONES","running":"EN CURSO","finished":"FINALIZADO","cancelled":"CANCELADO"}
    label=states.get(status,"TORNEO")
    d.rounded_rectangle((W-244,28,W-30,72),22,fill="#263453" if status!="cancelled" else "#442b43")
    d.text((W-137,50),label,font=font(16,True),fill="#d8e3ff",anchor="mm")
    d.text((48,104),fit(d,"Premio: "+clean(data.get("prize")),font(20,True),W-90),font=font(20,True),fill="#f6ce83")
    d.text((48,139),f"{len(players)} / {cap} inscritos  ·  Eliminación directa",font=font(18),fill="#b6c3e4")
    d.line((28,174,W-28,174),fill="#344060",width=2)
    def avatar(uid,x,y,r):
        p=ids.get(uid,{})
        d.ellipse((x-r-2,y-r-2,x+r+2,y+r+2),fill="#7685d5" if uid else "#45516c")
        d.ellipse((x-r,y-r,x+r,y+r),fill="#293452")
        try:
            raw=base64.b64decode(p.get("avatar") or "",validate=True)
            with Image.open(io.BytesIO(raw)) as a:
                if a.width*a.height>1024*1024:raise ValueError()
                a=ImageOps.fit(a.convert("RGB"),(2*r,2*r),method=Image.Resampling.LANCZOS)
                mask=Image.new("L",a.size);ImageDraw.Draw(mask).ellipse((0,0,2*r-1,2*r-1),fill=255)
                im.paste(a,(x-r,y-r),mask)
        except Exception:
            d.text((x,y),clean(p.get("name"))[:2].upper() or "?",font=font(max(12,r),True),fill="#c6d2f8",anchor="mm")
    def name(uid):return ids.get(uid,{}).get("name","Jugador") if uid else "Por definir"
    def card(x,y,w,h,uid,title=None,accent="#6f7fd1",small=False):
        d.rounded_rectangle((x,y,x+w,y+h),12,fill="#222b46" if uid else "#1a2238",outline=accent if uid else "#414d6b",width=2)
        r=17 if small else 29
        avatar(uid,x+r+12,y+h//2,r)
        tx=x+2*r+24; fs=font(16 if small else 20,True)
        d.text((tx,y+h//2-(8 if title else 0)),fit(d,name(uid) if uid else ("Vacante" if reg else "Por definir"),fs,w-(tx-x)-12),font=fs,fill="#f2f5ff" if uid else "#9aa8ca",anchor="lm")
        if title:d.text((tx,y+h//2+14),fit(d,title,font(12 if small else 14),w-(tx-x)-12),font=font(12 if small else 14),fill="#a4b2d5",anchor="lm")
    if reg:
        w=(W-80)//3; h=96
        for i in range(cap):
            x=28+(i%3)*(w+12);y=190+(i//3)*116
            uid=players[i] if i<len(players) else None
            card(x,y,w,h,uid,f"PLAZA {i+1:02d}  ·  "+("INSCRITO" if uid else "DISPONIBLE"))
    else:
        # Each column is the participants of that round; the final column is the champion.
        w=228; step=(W-60-w)//levels; top=250; dy=61; h=48
        cols=[]
        for k in range(levels+1):
            count=size//(2**k)
            ys=[int(top+(2**k-1)*dy/2+i*dy*2**k) for i in range(count)]
            cols.append((30+k*step,ys))
        for k in range(levels):
            x,ys=cols[k];nx,nys=cols[k+1]
            for i,ny in enumerate(nys):
                y1,y2=ys[2*i],ys[2*i+1];mx=(x+w+nx)//2
                d.line((x+w,y1,mx,y1,mx,y2,x+w,y2),fill="#63749f",width=2)
                d.line((mx,ny,nx,ny),fill="#63749f",width=2)
        for k,(x,ys) in enumerate(cols):
            heading="CAMPEÓN" if k==levels else {2:"FINAL",4:"SEMIFINAL",8:"CUARTOS",16:"OCTAVOS"}.get(size//(2**k),"RONDA")
            d.text((x,192),heading,font=font(17,True),fill="#f6ce83" if k==levels else "#aebaff")
            for i,y in enumerate(ys):
                uid=None;desc=None;accent="#6f7fd1"
                if k==levels:
                    uid=data.get("winner");desc="GANADOR" if uid else "Pendiente";accent="#e8b95b"
                elif k<len(rounds):
                    m=rounds[k][i//2];uid=m["a"] if i%2==0 else m.get("b")
                    if m.get("winner"):
                        if uid==m["winner"]:
                            accent="#6be3ae";score=m.get("score")
                            if score and score!="BYE" and uid==m.get("b"):score="-".join(reversed(score.split("-")))
                            desc="AVANZA"+(" · "+("Pase libre" if score=="BYE" else score) if score else "")
                        elif uid:accent="#b56b84";desc="Eliminado"
                        else:desc="Pase libre"
                    else:desc=f"Partida {i//2+1}"
                elif k>0 and k-1<len(rounds):
                    uid=rounds[k-1][i].get("winner");desc="Clasificado" if uid else "Pendiente"
                card(x,y-h//2,w,h,uid,desc,accent,True)
    d.text((28,H-25),"TIMMY MAX  ·  Torneo competitivo",font=font(13),fill="#8f9dc3",anchor="ls")
    d.text((W-28,H-25),"El premio lo entrega el organizador",font=font(13),fill="#8f9dc3",anchor="rs")
    out=io.BytesIO();im.save(out,format="PNG",optimize=True);return out.getvalue()
if __name__=="__main__":sys.stdout.buffer.write(render(json.load(sys.stdin)))
