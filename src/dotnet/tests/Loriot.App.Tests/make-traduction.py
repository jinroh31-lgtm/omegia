# Présentation d'essai pour la traduction : mise en forme mêlée, lien, saut de ligne, champ, tableau, notes, description, diapositive masquée.
from pptx import Presentation
from pptx.util import Pt, Inches
from pptx.dml.color import RGBColor
from pptx.oxml.ns import qn
import copy, sys, pathlib
from lxml import etree
p=Presentation(); L=p.slide_layouts
s=p.slides.add_slide(L[1]); s.shapes.title.text='Le petit jardin'; tf=s.placeholders[1].text_frame; a=tf.paragraphs[0]
for t,b,c in [('Arrosez ',0,0),('chaque matin',1,0),(', sauf ',0,0),('les jours de pluie',0,1),('.',0,0)]:
    r=a.add_run(); r.text=t; r.font.bold=True if b else None
    if c: r.font.color.rgb=RGBColor(0xB0,0x20,0x20)
q=tf.add_paragraph(); r=q.add_run(); r.text='Première ligne'; q.add_line_break(); r=q.add_run(); r.text='seconde ligne'
q=tf.add_paragraph(); r=q.add_run(); r.text='Voir '; r=q.add_run(); r.text='le site'; r.hyperlink.address='https://example.org/'
q=tf.add_paragraph(); q.text='2026'
f=etree.SubElement(tf.add_paragraph()._p,qn('a:fld')); f.set('id','{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}'); f.set('type','slidenum'); etree.SubElement(f,qn('a:t')).text='1'
s.notes_slide.notes_text_frame.text='Pensez à montrer l\'arrosoir.'
s=p.slides.add_slide(L[5]); s.shapes.title.text='Calendrier'; t=s.shapes.add_table(2,2,Inches(1),Inches(2),Inches(6),Inches(1.5)).table
for i,x in enumerate(['Mois','Travail','Mars','Semer']): t.cell(i//2,i%2).text=x
b=s.shapes.add_textbox(Inches(1),Inches(5),Inches(3),Inches(1)); b.text_frame.text='Le petit jardin'; b._element.nvSpPr.cNvPr.set('descr','Une étiquette de jardin')
s=p.slides.add_slide(L[6]); s._element.set('show','0'); b=s.shapes.add_textbox(0,0,Inches(3),Inches(1)); b.text_frame.text='Page cachée'
p.save(pathlib.Path(__file__).parent/'traduction.pptx')
