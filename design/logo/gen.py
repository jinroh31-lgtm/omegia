# Logo d'Omegia : un oméga ouvert dont le centre est une flèche de lecture. python3 gen.py écrit les SVG, les PNG et l'icône.
import math, subprocess
T, G, W = '#006a67', '#f0b323', '#ffffff'
def omega(sw, cx, cy, r, gap, foot):   # anneau ouvert en bas, deux pieds
    a = math.radians(gap); x, y = r * math.sin(a), r * math.cos(a); b = cy + r + sw * .1
    return (f'<path d="M{cx-x-foot:.1f} {b:.1f}L{cx-x:.1f} {b:.1f}L{cx-x:.1f} {cy+y:.1f}A{r} {r} 0 1 1 {cx+x:.1f} {cy+y:.1f}L{cx+x:.1f} {b:.1f}L{cx+x+foot:.1f} {b:.1f}" fill="none" stroke="{W}" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>')
def tri(cx, cy, s, r):
    p = [(cx - s * .5, cy - s * .62), (cx + s * .62, cy), (cx - s * .5, cy + s * .62)]
    return f'<path d="M{p[0][0]:.1f} {p[0][1]:.1f}L{p[1][0]:.1f} {p[1][1]:.1f}L{p[2][0]:.1f} {p[2][1]:.1f}Z" fill="{G}" stroke="{G}" stroke-width="{r}" stroke-linejoin="round"/>'
def svg(body, bg=True): return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">' + (f'<rect width="512" height="512" rx="112" fill="{T}"/>' if bg else '') + body + '</svg>'
def logo(bg=True): return svg(omega(50, 256, 238, 134, 30, 66) + tri(254, 234, 92, 20), bg)
def petit(): return svg(omega(62, 256, 236, 142, 31, 68) + tri(254, 230, 104, 18))   # 16 à 24 px : traits renforcés
if __name__ == '__main__':
    for n, x in {'omegia': logo(), 'omegia-petit': petit(), 'omegia-sans-fond': logo(False).replace(W, T)}.items(): open(n + '.svg', 'w').write(x)
    for z in (144, 1024): subprocess.run(['rsvg-convert', '-w', str(z), 'omegia.svg', '-o', f'omegia-{z}.png'], check=True)
    from PIL import Image; import io
    im = [Image.open(io.BytesIO(subprocess.run(['rsvg-convert', '-w', str(z), 'omegia-petit.svg' if z <= 24 else 'omegia.svg'], capture_output=True, check=True).stdout)) for z in (256, 128, 64, 48, 32, 24, 20, 16)]
    im[0].save('omegia.ico', format='ICO', append_images=im[1:], sizes=[i.size for i in im])
