import sys, json, unicodedata
from PIL import Image, ImageOps, ImageFilter, ImageDraw, ImageFont, ImageChops

FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
LIGHT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-ExtraLight.ttf'

def font(n, light=False):
    try: return ImageFont.truetype(LIGHT if light else FONT, n)
    except OSError: return ImageFont.truetype(FONT,n)

def clean(s):
    return ''.join(c for c in s if c == '\n' or unicodedata.category(c) not in ('Cc','Cf')).strip()

def wrap(draw, text, f, max_width):
    lines=[]
    for paragraph in text.split('\n'):
        line=''
        for word in paragraph.split():
            trial=(line+' '+word).strip()
            if draw.textlength(trial,font=f)<=max_width:
                line=trial; continue
            if line: lines.append(line); line=''
            for char in word:
                if line and draw.textlength(line+char,font=f)>max_width:
                    lines.append(line); line=''
                line+=char
        lines.append(line)
    return '\n'.join(lines)

def quote(im, text, author):
    w,h=1536,864
    text,author=clean(text),clean(author)
    if not text or len(text)>500 or not author or len(author)>100: raise ValueError('invalid quote')
    im=im.convert('RGB')
    left=ImageOps.fit(im,(900,h),method=Image.Resampling.LANCZOS)
    blurred=ImageOps.fit(im,(900,h),method=Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(25))
    right=Image.new('RGB',(w,h)); right.paste(blurred,(636,0))
    right=Image.blend(right,Image.new('RGB',(w,h),'black'),.48)
    front=Image.new('RGB',(w,h)); front.paste(left,(0,0))
    front=Image.blend(front,Image.new('RGB',(w,h),'black'),.19)
    mask=Image.new('L',(w,h)); ImageDraw.Draw(mask).polygon([(0,0),(850,0),(655,h),(0,h)],fill=255)
    out=Image.composite(front,right,mask)
    d=ImageDraw.Draw(out)
    for size in range(39 if len(text)<35 else 33,19,-2):
        f=font(size,True); lines=wrap(d,text,f,760)
        bbox=d.multiline_textbbox((0,0),lines,font=f,spacing=9,align='center')
        if bbox[3]-bbox[1]<=400: break
    if bbox[3]-bbox[1]>400: raise ValueError('quote too long')
    af=font(20,True); by='-by '+author
    while d.textlength(by,font=af)>1120 and af.size>12: af=font(af.size-1,True)
    th=bbox[3]-bbox[1]; y=(h-th-42)//2
    for dx,dy,col in [(2,3,(0,0,0)),(0,0,(250,250,250))]:
        d.multiline_text((w/2+dx,y-bbox[1]+dy),lines,font=f,fill=col,anchor='ma',spacing=9,align='center',stroke_width=0)
        d.text((w/2+dx,y+th+20+dy),by,font=af,fill=col,anchor='mt')
    return out

def bubble(im):
    im=im.convert('RGBA'); w,h=im.size
    s=3; mask=Image.new('L',(w*s,h*s),255); d=ImageDraw.Draw(mask)
    d.ellipse((-int(.025*w*s),-int(.35*h*s),int(1.025*w*s),int(.10*h*s)),fill=0)
    d.polygon([(int(.80*w*s),0),(int(.59*w*s),int(.235*h*s)),(int(.97*w*s),0)],fill=0)
    alpha=mask.resize((w,h),Image.Resampling.LANCZOS)
    im.putalpha(ImageChops.multiply(im.getchannel('A'),alpha)); return im

def main():
    mode,src,dst,*extra=sys.argv[1:]
    im=Image.open(src)
    if im.width*im.height>12000000: raise ValueError('image too large')
    im.load()
    if mode=='speechbubble':
        im.thumbnail((1024,1024),Image.Resampling.LANCZOS)
        out=bubble(im)
    elif mode=='mt':
        with open(extra[0],encoding='utf-8') as f: data=json.load(f)
        out=quote(im,data['text'],data['author'])
    else: raise ValueError('unknown mode')
    out.save(dst,'PNG',optimize=True)

if __name__=='__main__': main()
