# PDF d'essai du livre : 20 pages A4, signets sur deux niveaux, liens, une page sans texte, une page en paysage. Contenu inventé, sans rapport avec un métier.
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.colors import HexColor as H
import pathlib, sys
D = pathlib.Path(__file__).parent
CH = [('Bienvenue au jardin', 0, 1), ('Préparer la terre', 0, 3), ('Les outils', 1, 4), ('Le compost', 1, 6), ('Semer et planter', 0, 9), ('Arroser', 0, 13), ('Récolter', 0, 17)]
def book(out, **k):
    c = canvas.Canvas(str(out), pagesize=A4, invariant=1, **k); c.setTitle('Le petit guide du jardin'); c.setAuthor('Essai')
    for n in range(1, 21):
        land = n == 12; w, h = landscape(A4) if land else A4; c.setPageSize((w, h)); c.setFillColor(H('#F6F1E4')); c.rect(0, 0, w, h, 0, 1); c.setFillColor(H('#1E5B3A')); c.rect(0, h - 26, w, 26, 0, 1); c.bookmarkPage(f'p{n}')
        for t, l, p in CH:
            if p == n: c.addOutlineEntry(t, f'p{n}', l)
        if n == 10:   # image seule
            for i, col in enumerate(['#C8553D', '#F28F3B', '#588B8B', '#FFD5C2']): c.setFillColor(H(col)); c.circle(150 + i * 95, 420 + (i % 2) * 120, 60, 0, 1)
            c.showPage(); continue
        t = next((x for x, l, p in CH if p == n), f'Suite, page {n}'); c.setFillColor(H('#1E2B23')); c.setFont('Helvetica-Bold', 26); c.drawString(60, h - 110, t); c.setFont('Times-Roman', 13); y = h - 150
        L = ["Un jardin commence par l'observation : la lumière, le vent, la terre.", 'Notez chaque semaine ce qui change, même un détail.', 'La patience est le premier des outils.']
        if n in (4, 7, 18): L += ["Rangez l'arrosoir à l'abri du gel ; un arrosoir fendu perd la moi-", 'tié de son eau avant le premier rang.']
        for s in L: c.drawString(60, y, s); y -= 20
        y -= 24; c.drawString(60, y, 'Second paragraphe, plus bas dans la page.')
        if n == 2: c.setFillColor(H('#0B5FA5')); c.drawString(60, y - 40, 'Aller au compost'); c.linkRect('', 'p6', (58, y - 44, 160, y - 28), relative=0, Border='[0 0 0]'); c.drawString(60, y - 70, 'Un site de jardinage'); c.linkURL('https://example.org/jardin', (58, y - 74, 190, y - 58), relative=0)
        c.setFillColor(H('#555555')); c.setFont('Helvetica', 10); c.drawCentredString(w / 2, 40, str(n)); c.showPage()
    c.save()
book(D / 'jardin.pdf')
from reportlab.lib.pdfencrypt import StandardEncryption
book(D / 'jardin-protege.pdf', encrypt=StandardEncryption('secret', ownerPassword='maitre', canCopy=0, strength=128))
