"""Render one compact, deterministic TSB match card to PNG on stdout."""
import base64
import io
import json
import sys
from datetime import datetime, timezone
from PIL import Image, ImageDraw, ImageFont, ImageOps

W, H = 1000, 490
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans"
def font(size, bold=False):
    return ImageFont.truetype(FONT + ("-Bold.ttf" if bold else ".ttf"), size)

def safe(s):
    return " ".join(str(s or "").split())

def fit(draw, s, f, width):
    s = safe(s)
    if draw.textlength(s, font=f) <= width:
        return s
    while s and draw.textlength(s + "…", font=f) > width:
        s = s[:-1]
    return s + "…"

def render(data):
    im = Image.new("RGB", (W, H))
    d = ImageDraw.Draw(im)
    for y in range(H):
        t = y / H
        d.line((0, y, W, y), fill=(int(17+7*t), int(22+9*t), int(43+15*t)))
    d.rounded_rectangle((1, 1, W-2, H-2), 25, outline="#364367", width=2)
    d.rectangle((36, 32, 41, 94), fill="#8594ff")
    d.text((56, 31), "TIMMY MAX  /  COMPETITIVE", font=font(18, True), fill="#9aa9ef")
    d.text((56, 57), "Resultado oficial · 1v1", font=font(30, True), fill="#f2f5ff")
    d.text((960, 49), "MATCH RESULT", font=font(16, True), fill="#9ba8cb", anchor="ra")
    d.line((36, 108, 964, 108), fill="#303b5b", width=2)

    def player(p, x):
        accent = "#6be3ae" if p["won"] else "#f08b9c"
        cx, cy, r = x, 192, 65
        d.ellipse((cx-r-5, cy-r-5, cx+r+5, cy+r+5), fill=accent)
        d.ellipse((cx-r, cy-r, cx+r, cy+r), fill="#222c49")
        try:
            raw = base64.b64decode(p.get("avatar") or "", validate=True)
            with Image.open(io.BytesIO(raw)) as avatar:
                if avatar.width * avatar.height > 1024*1024:
                    raise ValueError("oversized avatar")
                avatar = ImageOps.fit(avatar.convert("RGB"), (2*r, 2*r), method=Image.Resampling.LANCZOS)
                mask = Image.new("L", avatar.size)
                ImageDraw.Draw(mask).ellipse((0, 0, 2*r-1, 2*r-1), fill=255)
                im.paste(avatar, (cx-r, cy-r), mask)
        except Exception:
            d.text((cx, cy), safe(p["name"])[:2].upper() or "?", font=font(42, True), fill="#dbe3ff", anchor="mm")
        d.text((x, 279), fit(d,p["name"],font(29,True),300), font=font(29,True), fill="#f7f8ff", anchor="mm")
        d.text((x, 310), fit(d,p["rank"],font(18),300), font=font(18), fill="#b7c3df", anchor="mm")
        d.text((x, 338), fit(d,p["record"]+"  ·  "+p["top"],font(17),300),font=font(17),fill="#a2b1d4",anchor="mm")
        d.rounded_rectangle((x-74, 355, x+74, 385), radius=15, fill="#263748" if p["won"] else "#392c40")
        d.text((x, 370), "VICTORIA" if p["won"] else "DERROTA", font=font(16,True),fill=accent,anchor="mm")
    player(data["players"][0], 205)
    player(data["players"][1], 795)
    d.text((500, 163), "FINAL SCORE", font=font(17,True), fill="#aeb9d8", anchor="mm")
    d.text((500, 220), data["score"].replace("-", " : "), font=font(76,True), fill="#ffffff", anchor="mm")
    d.text((500, 278), "1  V S  1", font=font(15,True), fill="#8798da", anchor="mm")
    d.line((36, 405, 964, 405), fill="#303b5b", width=2)
    d.text((38, 423), fit(d,"Árbitro: "+data["referee"],font(17,True),560),font=font(17,True),fill="#c6d0ee")
    d.text((963, 423), "#"+data["id"][:8],font=font(16),fill="#aeb9d8",anchor="ra")
    d.text((38, 452), fit(d,"Nota: "+(data.get("note") or "Sin nota"),font(17),745),font=font(17),fill="#c6d0ee")
    date = datetime.fromtimestamp(data["at"]/1000, timezone.utc).strftime("%d/%m/%Y")
    d.text((963, 452),date,font=font(16),fill="#aeb9d8",anchor="ra")
    out=io.BytesIO()
    im.save(out,format="PNG",optimize=True)
    return out.getvalue()

if __name__ == "__main__":
    sys.stdout.buffer.write(render(json.load(sys.stdin)))
