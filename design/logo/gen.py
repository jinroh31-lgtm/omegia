# Logo d'Eapsilon : un epsilon fait de deux arcs, dont la barre centrale est une flèche de lecture.
import math,sys
T,G,W='#006a67','#f0b323','#ffffff'
def arc(cx,cy,r,a,b):  # sens antihoraire à l'écran (par la gauche)
    p=lambda t:(cx+r*math.cos(math.radians(t)),cy+r*math.sin(math.radians(t)))
    x0,y0=p(a);x1,y1=p(b);sw=(a-b)%360
    return f'M{x0:.1f} {y0:.1f}A{r} {r} 0 {1 if sw>180 else 0} 0 {x1:.1f} {y1:.1f}'
def tri(cx,cy,s,r):  # triangle arrondi pointant à droite
    pts=[(cx-s*.5,cy-s*.62),(cx+s*.62,cy),(cx-s*.5,cy+s*.62)]
    return f'<path d="M{pts[0][0]:.1f} {pts[0][1]:.1f}L{pts[1][0]:.1f} {pts[1][1]:.1f}L{pts[2][0]:.1f} {pts[2][1]:.1f}Z" fill="{G}" stroke="{G}" stroke-width="{r}" stroke-linejoin="round"/>'
def svg(body,bg=True): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">'+(f'<rect width="512" height="512" rx="112" fill="{T}"/>' if bg else '')+body+'</svg>'
def eps(sw,cx=246,r1=70,r2=80,mid=246,o=38): return f'<path d="{arc(cx,mid-r1,r1,-o,90)}" fill="none" stroke="{W}" stroke-width="{sw}" stroke-linecap="round"/><path d="{arc(cx,mid+r2,r2,-90,o)}" fill="none" stroke="{W}" stroke-width="{sw}" stroke-linecap="round"/>'
def logo(bg=True): return svg(eps(60,cx=228,r1=78,r2=88,mid=247,o=36)+tri(351,247,88,20),bg)
def petit(): return svg(eps(74,cx=222,r1=84,r2=90,mid=250,o=26)+tri(366,250,112,20))   # 16 à 24 px : traits renforcés
if __name__=='__main__':
    for n,x in {'eapsilon':logo(),'eapsilon-petit':petit(),'eapsilon-sans-fond':logo(False).replace(W,T)}.items(): open(n+'.svg','w').write(x)
