from pathlib import Path
from docx import Document
from docx.shared import Pt
import zipfile

root=Path(__file__).parent
out=root/'v03';out.mkdir(exist_ok=True)
for letter,value,context in [('A',100,'medicine pack'),('B',200,'blood bag')]:
 d=Document(root/'v02'/f'Activity_{letter}_Worked_example.docx')
 replacements={
 'Recreate the completed model': 'Copy this model in your assigned tool. All answers are provided. We are testing the software experience, not your modelling knowledge.',
 '1 Recreate this diagram':'1 Copy the diagram',
 'Start with a blank model.':'Start with a blank model. Copy every shape, name and arrow. Exact positioning does not matter.',
 'Rectangle = stock.':'Rectangle = stock; ovals = variables; thick pipes = flows; thin arrows = information. Arrows into flows point to the valve symbol.',
 '2 Enter these values':'2 Enter the values',
 'In this example,':f'One unit = one {context}. Sales means items issued for use. This is a practice model.',
 '3 Copy these formulas':'3 Paste the formulas',
 'Use the names shown':'Paste each formula into the named element. Set all four elements below to units/week.',
 'Vensim: spaces can replace':'In Vensim, underscores can be replaced with spaces. TIME STEP is a setting, not a diagram element.',
 'Inventory in Kelger:':f'Kelger: set Inventory’s Initial value to {value}; leave Net rate empty. Paste Deliveries and Sales into their flow Rate equation fields.',
 '4 Run and make one change':'4 Run and compare',
 'Set time units to':'Settings: week; start 0; finish 60; TIME STEP 0.0625 (1/16); Euler. Save every 0.0625 week in Vensim; Kelger does this automatically.',
 'Run the model and display':f'1. Run the model. Show Inventory over time and keep the run as {letter}_Base.\n2. Change only Delivery delay from 3 to 6. Run again from time 0 as {letter}_Delay6.\n3. Show both Inventory curves on the same graph.',
 'Kelger: use Compare runs':'Kelger: use Compare runs and select the delivery delay.\nVensim: use different run names, then load both datasets for the graph.',
 '5 Save and tell us':'5 Save and give feedback',
 'Save or export your model':'Save or export the model and a screenshot of both curves. Name files with your participant ID and activity letter. Complete the usability survey.',
 'What felt easy or difficult':'Need help? Ask the facilitator. There are no written model answers to submit.',
 }
 before=sum(len(p.text.split()) for p in d.paragraphs)
 for p in d.paragraphs:
  for start,replacement in replacements.items():
   if p.text.startswith(start):
    p.text=replacement
    break
 d.styles['Normal'].font.size=Pt(11)
 for s in d.sections:
  s.footer.paragraphs[0].runs[0].text='Week 9 draft v0.3   |   '
 d.save(out/f'Activity_{letter}_Concise.docx')
 after=sum(len(p.text.split()) for p in d.paragraphs)
 print(letter,before,after)
with zipfile.ZipFile(out/'Week9_concise_activity_sheets.zip','w',zipfile.ZIP_DEFLATED) as z:
 for f in out.glob('*.docx'):z.write(f,f.name)
