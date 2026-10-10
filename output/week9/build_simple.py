from pathlib import Path
import zipfile
from PIL import Image, ImageDraw, ImageFont
import math

ROOT=Path(__file__).parent
# Reuse only the document formatting helpers, not the previous authoring workflow.
exec((ROOT/'build_documents.py').read_text().split('eqs=')[0])
OUT=ROOT/'v02';OUT.mkdir(exist_ok=True)

im=Image.new('RGB',(2400,1260),'white');draw=ImageDraw.Draw(im)
def pt(p):return (p[0]*200,(6.3-p[1])*200)
def line(points,width=3,fill='#555555'):draw.line([pt(p) for p in points],fill=fill,width=width)
def text(x,y,label,size=32,bold=False):
 font=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial'+(' Bold' if bold else '')+'.ttf',size)
 draw.multiline_text(pt((x,y)),label,font=font,fill='#111111',anchor='mm',align='center',spacing=4)
def box(x0,y0,x1,y1,kind='ellipse'):
 coords=[pt((x0,y1)),pt((x1,y0))]
 getattr(draw,kind)(coords,fill='white',outline='#222222',width=3)
def node(x,y,label,w=2.1):
 box(x-w/2,y-.31,x+w/2,y+.31);text(x,y,label)
def arrow(a,b,rad=0):
 dx=b[0]-a[0];dy=b[1]-a[1];c=((a[0]+b[0])/2-rad*dy,(a[1]+b[1])/2+rad*dx)
 points=[((1-t)**2*a[0]+2*(1-t)*t*c[0]+t*t*b[0],(1-t)**2*a[1]+2*(1-t)*t*c[1]+t*t*b[1]) for t in [i/80 for i in range(81)]]
 line(points);theta=math.atan2(b[1]-points[-2][1],b[0]-points[-2][0]);length=.14
 draw.polygon([pt(b),pt((b[0]-length*math.cos(theta-.45),b[1]-length*math.sin(theta-.45))),pt((b[0]-length*math.cos(theta+.45),b[1]-length*math.sin(theta+.45)))],fill='#555555')
def cloud(x):
 points=[(x-.42,2.75),(x-.68,2.82),(x-.76,3.04),(x-.68,3.25),(x-.41,3.3),(x-.24,3.5),(x+.15,3.53),(x+.4,3.32),(x+.67,3.26),(x+.76,3.03),(x+.67,2.82),(x+.4,2.75),(x+.2,2.64),(x-.22,2.64),(x-.42,2.75)]
 draw.polygon([pt(p) for p in points],fill='white',outline='#222222',width=3)
cloud(.9);cloud(11.1)
box(5.05,2.6,6.95,3.5,'rectangle');text(6,3.05,'Inventory',36,True)
for a,b in [(1.62,5.05),(6.95,10.36)]:
 line([(a,3),(b,3)],10,'#222222');line([(a,3),(b,3)],4,'white')
 arrow((b-.28,3),(b,3))
for x,label in [(3.4,'Deliveries'),(8.6,'Sales')]:
 draw.polygon([pt(p) for p in [(x-.15,3.18),(x+.15,2.82),(x+.15,3.18),(x-.15,2.82)]],fill='white',outline='#222222',width=3)
 text(x,3.6 if label=='Deliveries' else 2.5,label,34,True)
node(1.9,1,'Delivery delay');node(4.6,1,'Order rate')
node(7.6,1,'Target inventory');node(10.25,1,'Inventory\nadjustment time',2.6)
node(8.6,4.55,'Customer demand',2.6)
node(6.65,5.8,'Base demand');node(10.4,5.8,'Demand increase',2.45)
for a,b,r in [((6.9,5.5),(7.85,4.83),0),((10.1,5.5),(9.35,4.83),0),((8.6,4.24),(8.6,3.2),0),((6.96,3.13),(8.4,3.13),.55),((5.55,2.6),(4.65,1.33),0),((6.54,1),(5.68,1),0),((9.8,.71),(5.25,.76),.22),((4.1,1.29),(3.42,2.8),-.12),((2.35,1.28),(3.26,2.84),.16),((7.35,4.4),(4.48,1.32),.58)]:arrow(a,b,r)
im.save(OUT/'inventory-diagram.png')

def init(title,tag):
 d=new(title,tag)
 d.sections[0].footer.paragraphs[0].runs[0].text='Week 9 draft v0.2   |   '
 return d
def formula(d,name,expression):
 para=p(d,name);para.paragraph_format.space_after=Pt(2);para.runs[0].bold=True
 para=p(d,expression);para.paragraph_format.space_after=Pt(8)
 for r in para.runs:r.font.name='Arial';r.font.size=Pt(10.5)

for letter,scale,title in [('A',1,'Pharmacy inventory'),('B',2,'Blood bank inventory')]:
 d=init(f'Activity {letter} {title}','PARTICIPANT WORKED EXAMPLE')
 p(d,'Participant ID __________   Tool __________   Round _____')
 p(d,'Recreate the completed model below in your assigned tool. You may copy and paste the formulas. We are interested in your experience using the software; this is not a test of your modelling knowledge.')
 h(d,'1 Recreate this diagram')
 p(d,'Start with a blank model. Add the shapes, names, flows and thin information arrows shown below. The layout does not need to match exactly.')
 pic=d.add_picture(str(OUT/'inventory-diagram.png'),width=Inches(7))
 pic._inline.docPr.set('descr','Complete inventory model. Deliveries flows from a source cloud into Inventory; Sales flows to a sink cloud. Ten information arrows connect the variables to the equations they supply.')
 p(d,'Rectangle = stock. Ovals = variables or constants. Thick pipes = flows. Thin arrows = information links. Connect information arrows to the flow valve when they supply Deliveries or Sales.')
 h(d,'2 Enter these values')
 table(d,['Element','Value','Units'],[['Inventory initial value',100*scale,'units'],['Target inventory',100*scale,'units'],['Base demand',10*scale,'units/week'],['Demand increase',5*scale,'units/week'],['Inventory adjustment time',4,'week'],['Delivery delay',3,'week']],[3.5,1.1,2.4])
 p(d,f'In this example, one unit means one {"medicine pack" if letter=="A" else "blood bag"}. Sales means items issued for use. This is a simplified practice model, not a clinical model.')
 page(d,f'Activity {letter} Formulas and steps')
 h(d,'3 Copy these formulas')
 p(d,'Use the names shown in the diagram. Paste only the expression below each name into its equation field. Customer demand, Order rate, Deliveries and Sales all use units/week.')
 formula(d,'Customer demand','Base_demand + STEP(Demand_increase, 10)')
 formula(d,'Order rate','MAX(0, Customer_demand + (Target_inventory - Inventory) / Inventory_adjustment_time)')
 formula(d,'Deliveries','DELAY3(Order_rate, Delivery_delay)')
 formula(d,'Sales','MIN(Customer_demand, Inventory / TIME_STEP)')
 p(d,'Vensim: spaces can replace underscores in variable references. TIME STEP is a built-in setting; do not draw it as another variable.')
 formula(d,'Inventory in Vensim',f'INTEG(Deliveries - Sales, {100*scale})')
 p(d,f'Inventory in Kelger: set Initial value to {100*scale} and leave Net rate empty. The connected flows calculate it automatically. Enter the Deliveries and Sales formulas in their flow Rate equation fields.')
 h(d,'4 Run and make one change')
 p(d,'Set time units to week, start 0, finish 60 and TIME STEP 0.0625 (1/16). Use Euler integration and save every 0.0625 week. Kelger saves every simulation step automatically.')
 p(d,f'Run the model and display Inventory over time. Keep this run as {letter}_Base. Change Delivery delay from 3 to 6, leave everything else unchanged, and run again from time 0. Keep it as {letter}_Delay6 and display both curves together.')
 p(d,'Kelger: use Compare runs and select the delivery delay to test. Vensim: give each simulation a different run name and load both datasets for the Inventory graph. Ask for help if you cannot find a control.')
 h(d,'5 Save and tell us about the experience')
 p(d,'Save or export your model and keep a screenshot of the two curves. Use your participant ID and activity letter in the filename. Complete the usability survey provided by the facilitator. There are no written model answers to submit.')
 p(d,'What felt easy or difficult while creating the diagram or entering formulas?\n\n__________________________________________________________________\n\n__________________________________________________________________')
 save(d,f'Activity_{letter}_Worked_example.docx')

d=init('Week 9 Facilitator notes','GUIDED REPLICATION STUDY')
p(d,'Draft v0.2 | 5 October 2026 | Review and pilot before use')
h(d,'What changed')
p(d,'The participant sheets are now complete worked examples. Each includes the full diagram, all values and formulas. Students recreate the diagram and may paste formula text. There is no hidden answer key, correctness score, interpretation quiz or unresolved-error mark. This version supersedes the v0.1 activity sheets and scoring rubric for the revised workflow.')
p(d,'The task now consists of a base run and one delivery-delay comparison. The earlier five-run exercise has been shortened. Both contexts retain the same model structure, with quantities in B twice those in A. No application code or frozen inventory-v1 fixture has been changed.')
h(d,'What participants should copy')
p(d,'Participants copy the diagram by creating and connecting its elements in a blank canvas; they can copy and paste the supplied formula text. A picture pasted into the canvas is not an editable model. Importing a completed model would skip the creation experience, so reserve reference JSON files for facilitator setup and troubleshooting, unless import itself becomes the task being evaluated.')
h(d,'Observe the software experience')
p(d,'Use the approved usability survey and note confusing controls, hesitation, help requests, recovery from mistakes and saving problems. Treat errors as evidence about interaction difficulties, not as student marks. If timing or completion is retained, define it as descriptive workflow evidence; do not infer model knowledge or learning improvement.')
p(d,'Do not interrupt participants to check every formula. Provide consistent help when requested, record what was given, and distinguish a software fault from a participant having difficulty finding a control. Decide the assistance and interruption rules before the pilot.')
h(d,'Two versions are optional but useful')
p(d,'For a study in which everyone uses both Kelger and Vensim, A and B can reduce exact repetition, but their shared structure still creates practice effects. Balance both task and tool order across four sequences: A Kelger then B Vensim; A Vensim then B Kelger; B Kelger then A Vensim; B Vensim then A Kelger. One worked example is sufficient for a Kelger-only formative session.')
h(d,'Before the session')
p(d,'Update the proposal to describe guided diagram replication, the two-run exercise and UX-focused measures. Remove claims that this task tests independent model correctness. Obtain approval for the revised protocol and pilot the sheets, paste behaviour, graph comparison and timing in the actual tool versions.')
p(d,'Use identical time settings in both tools. Existing reference files contain the same equations and base values; use only Base and Delay6 for this shorter activity. Kelger JSON imports do not carry time settings, so enter them separately. Numerical verification remains a facilitator software check, not participant scoring. Native Vensim parity has not yet been checked.')
save(d,'Facilitator_notes_v02.docx')
with zipfile.ZipFile(OUT/'Week9_worked_examples_v02.zip','w',zipfile.ZIP_DEFLATED) as z:
 for f in OUT.glob('*.docx'):z.write(f,f.name)
print('Created two worked examples and revised facilitator notes')
