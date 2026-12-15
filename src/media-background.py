"""Remove an approximately uniform background connected to the image edge."""
import sys
from collections import deque
from PIL import Image

# Only expected image rejections use this code. Other failures are technical.
UNSUITABLE_BACKGROUND = 42

src, dst, mode = sys.argv[1:]
im = Image.open(src).convert("RGBA")
w, h = im.size
if w * h > 1024 * 1024:
    raise ValueError("image too large")
pixels = im.load()
corners = [pixels[x, y][:3] for x, y in ((0, 0), (w-1, 0), (0, h-1), (w-1, h-1))]
colors = {"white": (255,255,255), "black": (0,0,0), "green": (0,255,0), "blue": (0,0,255)}
def distance(a, b):
    return sum((int(a[i])-int(b[i]))**2 for i in range(3))
if mode == "auto":
    target = tuple(sum(p[i] for p in corners)//4 for i in range(3))
    if any(distance(p, target) > 55**2 for p in corners):
        sys.exit(UNSUITABLE_BACKGROUND)
    tolerance = 45
else:
    target = colors[mode]
    tolerance = 75
seen = bytearray(w*h)
queue = deque()
def visit(x, y):
    k = y*w+x
    if seen[k]:
        return
    seen[k] = 1
    p = pixels[x,y]
    if p[3] == 0 or distance(p, target) <= tolerance**2:
        queue.append((x,y))
for x in range(w):
    visit(x,0); visit(x,h-1)
for y in range(h):
    visit(0,y); visit(w-1,y)
changed=0
while queue:
    x,y=queue.popleft()
    r,g,b,a=pixels[x,y]
    if a:
        pixels[x,y]=(r,g,b,0)
        changed+=1
    if x: visit(x-1,y)
    if x+1<w: visit(x+1,y)
    if y: visit(x,y-1)
    if y+1<h: visit(x,y+1)
if changed == 0 or not any(p[3] for p in im.getdata()):
    sys.exit(UNSUITABLE_BACKGROUND)
im.save(dst, "PNG", optimize=True)
