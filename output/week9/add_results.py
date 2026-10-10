from pathlib import Path
import csv, zipfile
from PIL import Image, ImageDraw, ImageFont
from docx import Document
from docx.shared import Inches, Pt

root=Path(__file__).parent
out=root/'v04';out.mkdir(exist_ok=True)
fontpath='/System/Library/Fonts/Supplemental/Arial.ttf'
for letter,scale in [('A',1),('B',2)]:
 im=Image.new('RGB',(1800,570),'white');g=ImageDraw.Draw(im)
 def text(x,y,s,size=28,anchor='la'):
  g.text((x,y),s,font=ImageFont.truetype(fontpath,size),fill='#222222',anchor=anchor)
 def xy(t,v):return (130+t/60*1610,465-(v/scale-70)/50*355)
 text(130,7,'Inventory (units)',30)
 for y in [70,80,90,100,110,120]:
  py=xy(0,y*scale)[1];g.line([(130,py),(1740,py)],fill='#dddddd',width=2);text(110,py,str(y*scale),anchor='rm')
 for t in range(0,61,10):
  px=xy(t,70*scale)[0];g.line([(px,465),(px,473)],fill='#333333',width=2);text(px,480,str(t),anchor='ma')
 text(935,532,'Time (weeks)',28,'ma')
 g.line([(130,110),(130,465),(1740,465)],fill='#333333',width=2)
 for i,(run,color,label) in enumerate([('Base','#245ca6',f'{letter}_Base  (delay 3 weeks)'),('Delay6','#ad4c13',f'{letter}_Delay6  (delay 6 weeks)')]):
  with (root/'facilitator-models'/f'{letter}-{run}-reference.csv').open() as f:
   points=[xy(float(r['Time']),float(r['Inventory'])) for r in csv.DictReader(f)]
  for j in range(len(points)-1):
   if i==0 or j%16<10:g.line([points[j],points[j+1]],fill=color,width=5)
  lx=460+i*630
  for a in range(lx,lx+95,16 if i else 95):g.line([(a,60),(min(a+(10 if i else 95),lx+95),60)],fill=color,width=5)
  text(lx+110,60,label,28,'lm')
 chart=out/f'{letter}-expected-results.png';im.save(chart)
 d=Document(root/'v03'/f'Activity_{letter}_Concise.docx')
 # Keep the existing two-page structure; use modestly tighter paragraph spacing.
 on_second=False
 for p in list(d.paragraphs):
  if p.paragraph_format.page_break_before:on_second=True
  if on_second:
   p.paragraph_format.space_after=Pt(4)
   p.paragraph_format.line_spacing=1.0
  if p.text.startswith('Need help?'):
   p._element.getparent().remove(p._element)
 anchor=next(p for p in d.paragraphs if p.text.startswith('5 Save'))
 h=anchor.insert_paragraph_before('Expected simulation results','Heading 1')
 h.paragraph_format.space_before=Pt(6);h.paragraph_format.space_after=Pt(3)
 p=anchor.insert_paragraph_before();p.paragraph_format.space_after=Pt(2)
 pic=p.add_run().add_picture(str(chart),width=Inches(7))
 pic._inline.docPr.set('descr',f'Inventory over 60 weeks. Base delay 3 weeks has a shallower dip and settles near {100*scale}; delay 6 weeks has a deeper dip and larger oscillations.')
 p=anchor.insert_paragraph_before('The longer delay produces a deeper dip and larger swings. Kelger reference output; Vensim verification pending.')
 p.paragraph_format.space_after=Pt(4)
 for r in p.runs:r.font.size=Pt(10)
 for s in d.sections:s.footer.paragraphs[0].runs[0].text='Week 9 draft v0.4   |   '
 d.save(out/f'Activity_{letter}_With_results.docx')
with zipfile.ZipFile(out/'Week9_activity_sheets_with_results.zip','w',zipfile.ZIP_DEFLATED) as z:
 for f in out.glob('*.docx'):z.write(f,f.name)
