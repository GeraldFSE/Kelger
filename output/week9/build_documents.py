from pathlib import Path
import json, csv, zipfile
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT

OUT=Path(__file__).parent
bench=json.loads((OUT/'benchmarks.json').read_text())
VERSION='Draft v0.1 | 5 October 2026 | Supervisor review and pilot required'
def new(title,tag):
 d=Document(); s=d.sections[0];s.page_width=Inches(8.5);s.page_height=Inches(11)
 s.top_margin=s.bottom_margin=Inches(.65);s.left_margin=s.right_margin=Inches(.7)
 for name in ['Normal','Title','Subtitle','Heading 1','Heading 2']:
  st=d.styles[name];st.font.name='Arial';st.font.color.rgb=RGBColor(0,0,0)
 d.styles['Normal'].font.size=Pt(10.5);d.styles['Normal'].paragraph_format.space_after=Pt(6)
 d.styles['Normal'].paragraph_format.line_spacing=1.07
 d.styles['Title'].font.size=Pt(23);d.styles['Title'].paragraph_format.space_after=Pt(9)
 d.styles['Heading 1'].font.size=Pt(14);d.styles['Heading 1'].paragraph_format.space_before=Pt(10)
 d.styles['Heading 2'].font.size=Pt(11.5)
 s.header.paragraphs[0].text='KELGER  /  UTC2704 TEAM 2  /  '+tag
 s.header.paragraphs[0].runs[0].font.size=Pt(8)
 f=s.footer.paragraphs[0];f.text='Week 9 draft v0.1   |   ';f.alignment=WD_ALIGN_PARAGRAPH.RIGHT
 field=OxmlElement('w:fldSimple');field.set(qn('w:instr'),'PAGE');f._p.append(field)
 d.add_paragraph(title,'Title');return d
def p(d,t,style=None):return d.add_paragraph(t,style)
def h(d,t):return d.add_paragraph(t,'Heading 1')
def page(d,t):d.add_paragraph(t,'Title').paragraph_format.page_break_before=True
def table(d,headers,rows,widths):
 t=d.add_table(rows=1,cols=len(headers));t.alignment=WD_TABLE_ALIGNMENT.CENTER;t.autofit=False
 for i,w in enumerate(widths):t.columns[i].width=Inches(w)
 for i,c in enumerate(t.rows[0].cells):c.text=headers[i]
 for row in rows:
  for i,c in enumerate(t.add_row().cells):c.text=str(row[i])
 for ri,row in enumerate(t.rows):
  for ci,c in enumerate(row.cells):
   c.width=Inches(widths[ci]);c.vertical_alignment=WD_CELL_VERTICAL_ALIGNMENT.CENTER
   pr=c._tc.get_or_add_tcPr();b=OxmlElement('w:tcBorders')
   for edge in ['top','left','bottom','right']:
    x=OxmlElement('w:'+edge);x.set(qn('w:val'),'single');x.set(qn('w:sz'),'4');x.set(qn('w:color'),'D9D9D9');b.append(x)
   pr.append(b);m=OxmlElement('w:tcMar')
   for edge in ['top','bottom','left','right']:
    x=OxmlElement('w:'+edge);x.set(qn('w:w'),'80');x.set(qn('w:type'),'dxa');m.append(x)
   pr.append(m)
   if ri==0:
    shade=OxmlElement('w:shd');shade.set(qn('w:fill'),'E8EDF2');pr.append(shade)
   for para in c.paragraphs:
    para.paragraph_format.space_after=Pt(2);para.paragraph_format.line_spacing=1
    for r in para.runs:r.font.size=Pt(9.5);r.bold=ri==0
  keep=OxmlElement('w:cantSplit');row._tr.get_or_add_trPr().append(keep)
 t.rows[0]._tr.get_or_add_trPr().append(OxmlElement('w:tblHeader'))
 p(d,'').paragraph_format.space_after=Pt(0)
 return t
def code(d,t):
 para=p(d,t);para.paragraph_format.space_after=Pt(4)
 for r in para.runs:r.font.name='Consolas';r.font.size=Pt(9)
def save(d,n):
 for root in [d.styles.element,d.element]:
  for border in root.xpath('.//w:pBdr'):border.getparent().remove(border)
 d.save(OUT/n)
eqs=[('Customer demand','Base_demand + STEP(Demand_increase, 10)'),('Order rate','MAX(0, Customer_demand + (Target_inventory - Inventory) / Inventory_adjustment_time)'),('Deliveries','DELAY3(Order_rate, Delivery_delay)'),('Sales','MIN(Customer_demand, Inventory / TIME_STEP)')]
for letter,scale,context,unit in [('A',1,'Hospital pharmacy inventory','sealed medicine pack'),('B',2,'Blood bank inventory','bag of blood')]:
 d=new('Activity '+letter+' '+context,'PARTICIPANT SHEET')
 p(d,'Participant ID __________   Assigned tool __________   Round _____')
 p(d,'Work individually for 25 minutes in your assigned tool. We are evaluating the software, not grading you. Follow the specification below; you do not need to invent equations. Use only this sheet and the approved tool quick guide. Ask the facilitator if you encounter a technical problem.')
 h(d,'Scenario')
 p(d,f'A hospital manages a stock of {"medicine packs" if letter=="A" else "blood bags"}. Its target and initial inventory are {100*scale} units. Demand starts at {10*scale} units per week and permanently increases by {5*scale} units per week at week 10. Orders replace demand and correct any inventory shortfall. Deliveries arrive through a third order delay. In this sheet, one unit means one {unit}; the flow called Sales represents units issued for use, not a financial transaction.')
 p(d,'This is a simplified classroom model. Ignore expiry, different product types, losses, supplier capacity and backlogs. Unfilled demand is not carried forward. These assumptions are not clinical guidance.')
 h(d,'Time settings and parameters')
 p(d,'Use weeks; start 0; finish 60; TIME STEP 0.0625 (1/16); save every 0.0625; Euler integration. Keep these settings unchanged across all runs.')
 table(d,['Element','Initial or base value','Units'],[
 ['Inventory',100*scale,'units'],['Target inventory',100*scale,'units'],['Base demand',10*scale,'units/week'],['Demand increase',5*scale,'units/week'],['Inventory adjustment time',4,'week'],['Delivery delay',3,'week']],[2.9,2,2.1])
 h(d,'Model specification')
 p(d,'Create one stock named Inventory. Deliveries flows from a source cloud into Inventory; Sales flows from Inventory to a sink cloud. Create the other named elements as variables. Use the names exactly, with spaces on the diagram and underscores in the expressions below.')
 for name,eq in eqs:code(d,name+' = '+eq)
 p(d,'Inventory accumulates Deliveries minus Sales and starts at the value in the table. Constants use their table values. Add information arrows for each referenced model variable. TIME STEP is a built-in control, not another node.')
 page(d,'Activity '+letter+' Tasks and record')
 p(d,'Participant ID __________   Tool __________   Shared clock start __________')
 h(d,'1 Build and run the base model')
 p(d,'Construct the model from page 1 and run it. Display Inventory over time. Record the shared-clock reading immediately after your first successful run, even if you still suspect an error. Save the run as '+letter+'_Base. A successful run means the tool produces a complete time series without a blocking simulation error; correctness is checked separately.')
 h(d,'2 Test inventory adjustment time')
 p(d,'Keep Delivery delay at 3. Run Inventory adjustment time at 2, then at 8. Retain both new runs and overlay them with the base Inventory curve. Do not change the initial inventory or other parameters. Name the runs '+letter+'_Adjust2 and '+letter+'_Adjust8.')
 h(d,'3 Test delivery delay')
 p(d,'Reset Inventory adjustment time to 4. Run Delivery delay at 1, then at 6. Overlay these Inventory curves with the base run. Name the runs '+letter+'_Delay1 and '+letter+'_Delay6. Restart each simulation from week 0; do not continue the previous run.')
 h(d,'Record your progress')
 p(d,'Use the shared clock in mm:ss. Leave unfinished items blank and write “not completed” in the final column. Do not guess a completion time.')
 table(d,['Milestone','Clock reading','Completed or problem'],[['First successful run','',''],['Base curve saved','',''],['Adjustment comparison complete','',''],['Delay comparison complete','',''],['Model and results submitted','','']],[3.35,1.25,2.4])
 h(d,'Record what you observe')
 p(d,'Which adjustment time produces the largest overshoot above the target? Why might a faster ordering response do this when deliveries are delayed?')
 p(d,'________________________________________________________________________\n________________________________________________________________________')
 p(d,'Which delivery delay produces the deepest inventory shortage? Compare it with the shortest delay.')
 p(d,'________________________________________________________________________\n________________________________________________________________________')
 h(d,'4 Save and submit')
 p(d,'Reset both parameters to their base values (4 and 3). Save the editable model and the five named runs or their exported results. Submit graph evidence for both comparisons. Use your ID and task letter in filenames; do not include your name. If time is called, stop editing and submit your current work. Complete the survey provided separately.')
 save(d,f'Activity_{letter}_{"Pharmacy" if letter=="A" else "Blood_bank"}.docx')

d=new('Week 9 Model answers','FACILITATOR ONLY')
p(d,VERSION)
p(d,'Do not distribute this document or the reference model files before either timed task. The participant sheets deliberately supply the equations: this is a software workflow exercise, not a test of deriving a model. The answer key checks implementation, saved runs and interpretation.')
h(d,'Expected structure for both activities')
p(d,'Source cloud → Deliveries → Inventory → Sales → Sink cloud. Inventory is the only visible stock. DELAY3 contains three internal transit stages; this is not a drawn chain of inventory stocks. Task A uses medicine packs and Task B blood bags. Both use the generic unit “units” in the software.')
table(d,['Information arrow sources','Arrow destination'],[['Base demand; Demand increase','Customer demand'],['Customer demand; Target inventory; Inventory; Inventory adjustment time','Order rate'],['Order rate; Delivery delay','Deliveries valve'],['Customer demand; Inventory','Sales valve']],[4.4,2.6])
p(d,'The balancing path is Inventory (negative influence) → Order rate → Deliveries → Inventory. More inventory reduces corrective ordering; delayed deliveries then replenish inventory. Do not force a fixed polarity on Delivery delay or adjustment time: their effects can depend on transient state. Flow direction and equation dependencies must be correct.')
h(d,'Exact equations')
for name,eq in eqs:code(d,name+' = '+eq)
code(d,'Inventory = INTEG(Deliveries - Sales, initial inventory)')
p(d,'In Vensim, use the stock INTEG equation with initial inventory 100 (A) or 200 (B). In Kelger, leave the stock net-rate override empty and set its initial value; the connected flow rates supply the net rate. Do not enter the full INTEG expression into the net-rate-only field.')
table(d,['Parameter','A','B'],[['Initial and target inventory',100,200],['Base demand',10,20],['Demand increase at week 10',5,10],['Base adjustment time',4,4],['Base delivery delay',3,3]],[4,1.5,1.5])
p(d,'Before week 10, Inventory stays at its target and Deliveries, Sales and Order rate equal base demand. At week 10, demand rises to 15 (A) or 30 (B); Inventory is still 100 or 200 at that instant. DELAY3 is initialised from the initial order rate, so there is no artificial startup delivery shortage.')
page(d,'Expected numerical results')
p(d,'Computed with Kelger and independently reproduced using explicit Euler with three material-delay stages. Native Vensim output has NOT yet been checked. Treat these as provisional reference values until the team completes the cross-tool test. Time step and save interval are both 0.0625 week; horizon is 0 to 60 weeks.')
for letter in ['A','B']:
 h(d,'Activity '+letter)
 rows=[]
 for c in bench['cases']:
  if c['task']==letter:rows.append([c['name'],f"{c['min']:.3f}",f"{c['minTime']:.4f}",f"{c['max']:.3f}",f"{c['final']:.3f}"])
 table(d,['Run','Minimum','Week of minimum','Maximum','At week 60'],rows,[1.35,1.3,1.75,1.3,1.3])
p(d,'All stock values are in units; minima and maxima use every saved sample over weeks 0–60. Exact CSV series accompany this key. As an initial software parity criterion, compare unrounded values on the same time grid with absolute error at most 0.001 unit; investigate failures before approving the key. This is a proposed verification tolerance, not a validated grading threshold.')
h(d,'Interpretation answers')
p(d,'Adjustment time 2 gives the largest overshoot of the three adjustment runs. Faster correction increases orders strongly while earlier orders are still in transit; deliveries can exceed demand after inventory has recovered. Adjustment time 8 recovers more slowly and has much smaller overshoot. These statements describe this model and these runs, not a universal optimum.')
p(d,'Delivery delay 6 gives the deepest shortage and larger overshoot than delays 1 or 3. The longer replenishment lag allows inventory to fall further before deliveries respond. Delay 1 gives the smallest dip and approaches the target without overshooting it in this simulation. Delay 6 has not fully settled by week 60; do not call the final sample its equilibrium.')
p(d,'Task B is a twofold scaling of Task A: the times and relative curve shapes match, and stock levels and rates double. This supports numerical matching but does not eliminate practice transfer or establish that perceived difficulty is identical.')
page(d,'Scoring and evidence')
p(d,'Use the same checklist for both tools and both tasks. Score exported models and saved evidence, not the participant’s confidence or visual polish. Have two raters score independently before reconciliation; agree the rubric during the pilot.')
table(d,['Check','Pass condition'],[['C1 Base run','Full run saved and Inventory curve matches the reference within the frozen tolerance.'],['C2 Adjustment comparison','Base, Adjust2 and Adjust8 saved with only adjustment time changed; all three curves visibly overlaid.'],['C3 Delay comparison','Base, Delay1 and Delay6 saved with adjustment reset to 4; all three curves visibly overlaid.'],['C4 Submission','Editable final model, run evidence and participant record are available.']],[1.5,5.5])
h(d,'Unresolved error checklist')
p(d,'For each item below assign 0 (correct) or 1 (at least one unresolved fault in that category). Sum 0–8. This is a count of predefined error categories, not a raw count of parser messages; update the report to use that definition.')
table(d,['Category','What to inspect'],[['E1 Structure','Stock, two flows and flow directions'],['E2 Dependencies','Information arrows for the specified variables, including arrows into flow valves'],['E3 Demand','Customer demand expression and the step at week 10'],['E4 Ordering','Order rate expression and its nonnegative limit'],['E5 Delay','DELAY3 input, delay parameter and initialisation'],['E6 Outflow','Sales expression and inventory availability limit'],['E7 Values and units','All constants, stock initial value and stated units'],['E8 Controls','Time bounds, Euler method, time step and save interval']],[1.6,5.4])
p(d,'Score an issue once per category even if it generates several tool warnings. Record evidence and a short rationale. If a model cannot be inspected, mark it unscorable and report it separately; do not assume eight errors or zero errors. Score interpretation responses separately as descriptive context, not a learning-gain measure.')
h(d,'Timing rules')
p(d,'Subtract the round start clock reading from each milestone. For step durations, subtract the previous relevant milestone; if a participant skips or revisits a step, record the actual sequence rather than forcing an invalid duration. A missing milestone at 25 minutes is noncompletion/right-censored, not a 25-minute successful completion. Record assistance and technical interruptions alongside timing. Report first successful run separately from first correct base run.')
save(d,'Model_answers_and_scoring.docx')

d=new('Week 9 Facilitator and replication guide','FACILITATOR ONLY')
p(d,VERSION)
h(d,'Use two versions for the proposed comparison')
p(d,'Keep A and B if the study remains a within-participant Kelger-versus-Vensim comparison: each student completes one task in each tool. Repeating the identical task gives the second tool an avoidable rehearsal advantage. Parallel versions reduce exact repetition, but still allow substantial transfer because their equations match. Pilot both; do not describe equivalence as established.')
p(d,'One task is sufficient for a Kelger-only formative usability session. Using one task twice is possible as an explicitly repeated-task design, but familiarity remains a limitation even when tool order is balanced. It is not the design currently described in section 5.3 of the report. One task per participant in a between-participant design would also change the design and require a new sample-size rationale.')
table(d,['Sequence','Round 1','Round 2'],[['1','A in Kelger','B in Vensim'],['2','A in Vensim','B in Kelger'],['3','B in Kelger','A in Vensim'],['4','B in Vensim','A in Kelger']],[1.2,2.9,2.9])
p(d,'Allocate sequences in approximately equal numbers within each class, using a prepared randomised list. With 40 students, aim for 10 per sequence; with 15, use 4/4/4/3. These are tool/task sequences, not AI-access study groups. Release only the assigned sheet at each round; do not release answers between rounds.')
h(d,'Decisions requiring review before use')
p(d,'These draft sheets use one visible stock plus a DELAY3 pipeline, not the explicit stock chain promised in section 5.4. They supply all equations to focus on tool use. Task B scales the stock and rate quantities by two. Confirm these choices with the supervisor; if an explicit multi-stock chain or equation derivation is required, redesign and re-pilot both sheets rather than relabelling this pack.')
p(d,'The repository’s frozen inventory-v1 is unchanged. These are new draft task versions w9-a-draft-v01 and w9-b-draft-v01. They retain the inventory equations and test values but use TIME STEP = SAVEPER = 1/16 week for both tools and draw information links to the actual flow valves. This smaller step also resolves the shortest DELAY3 transit stage more finely. Freeze identifiers only after approval and validation.')
p(d,'The dossier supports SFD construction, what-if experiments and delayed responses (Appendix B.3 and B.4). It does not supply these pharmacy or blood-bank tasks, and its Week 9 outline offers other topics. This pack is an original simplified adaptation, not an official course activity or an approved study instrument.')
page(d,'Replicate the models in both tools')
p(d,'This page is a facilitator setup reference. Provide participants only an equally detailed tool quick guide and their assigned sheet. Do not hand them completed reference JSON files during the timed build task.')
h(d,'Vensim')
for t in [
'1. Start a new model and set INITIAL TIME 0, FINAL TIME 60, TIME STEP 0.0625, SAVEPER 0.0625 and Units for Time week. Select Euler integration. Record the installed Vensim version; labels may differ by version.',
'2. Draw Inventory as a level. Draw Deliveries from a source cloud into Inventory and Sales from Inventory to a sink cloud. Add all seven auxiliaries/constants listed on the participant sheet and the information arrows in the answer key.',
'3. Enter the supplied rate and variable equations. Spaces may be used in Vensim variable references: Order rate = MAX(0, Customer demand + (Target inventory - Inventory) / Inventory adjustment time). Use TIME STEP as the built-in control.',
'4. Enter Inventory = INTEG(Deliveries - Sales, 100) for A, or INTEG(Deliveries - Sales, 200) for B. Set stock units to units, all rates to units/week and time parameters to week. Check model syntax and units before running.',
'5. Name the base dataset A_Base or B_Base and simulate. For each specified variant, change only the relevant constant, give the dataset a distinct run name and simulate again from time 0. Reset adjustment time to 4 before testing delays.',
'6. Select Inventory and use the graph analysis tool. In Control Panel, Datasets, load the base and the two relevant variant datasets. Verify three labelled curves on the same graph. Manual runs are sufficient; do not require a paid sensitivity-analysis feature.',
'7. Save the .mdl and all five dataset files produced by that version of Vensim, plus screenshots of the two overlays. Retain run names so the rater can verify which constant changed.'] :p(d,t)
h(d,'Kelger')
for t in [
'1. Create a separate project under /studio. Set time units to week, initial time 0, final time 60 and TIME STEP 1/16. Kelger saves every step, so SAVEPER is 0.0625. Check these values after every import: the reference JSON carries graph content, not time settings.',
'2. For facilitator checking only, import the appropriate task-A or task-B reference JSON. Import does not rename the destination project. For the timed participant task, start from a blank canvas instead.',
'3. When building manually, set Inventory initial value and units; leave its net-rate override blank. Enter equations on the variables and flow Rate equation fields. Use underscores in references. Attach information arrows to the Deliveries and Sales valves, not merely to Inventory.',
'4. Run simulation, select Inventory, then open Compare runs. Use parameter comparison for adjustment values 2 and 8. Use Delay to test for delivery-delay values 1 and 6, with adjustment at 4. Keep the original base run. Verify each run’s recorded values; do not accidentally use Global flow delay.',
'5. Export the model JSON and use Results and export to Export simulation runs. Capture the two overlays. Check the model is saved; if cloud saving fails, retain the exported local draft and record the fault.'] :p(d,t)
page(d,'Session conduct and readiness')
h(d,'Proposed 75 minute session')
table(d,['Minutes','Activity'],[['0–5','Voluntary consent and neutral briefing'],['5–10','Standardised orientation and operation check'],['10–35','Round 1 on assigned tool and task'],['35–40','Post-task survey'],['40–65','Round 2 on the other tool and task'],['65–75','Post-task survey, preference and final submission']],[1.2,5.8])
p(d,'Keep the orientation example separate from either answer model. Provide the same operation checklist for both tools; record prior Vensim experience. The proposal allows only five minutes for orientation, so pilot whether this is enough for Kelger without extending only one tool’s timed work.')
h(d,'Keep conditions consistent')
p(d,'Students work individually. Keep AI guidance disabled in both rounds and prohibit external assistants during timed work. Use the same permitted help in both tools: explain controls without supplying extra model answers. Log every help request and response. Do not assess real-time collaboration in this individual task study; verify it separately as a technical feature.')
p(d,'Display one shared elapsed clock and announce each round start. Log app failure, lost work, reconnects, assistance and any interruption. Before the pilot, decide whether an outage pauses time and apply the same rule in both tools. Record actual interruption durations so performance and reliability can be reported separately.')
h(d,'Pre study checklist')
for t in [
'Confirm seminar dates and approval. The report proposes 12 and 15 October 2026; this pack does not confirm room bookings, recruitment or consent approval.',
'Pilot the full session with three non-participants. Check task clarity, building time, overlay controls, save/export steps and survey completion. Revise both sheets together and revalidate after numerical changes.',
'Replicate both activities natively in Vensim using the listed controls. Compare all five Inventory curves per activity against the supplied CSV files. Check t = 0, 10, 20 and 60, extrema and the full time grid; document software versions and maximum absolute difference.',
'Run a numerical convergence check with half the integration step in the facilitator environment. The draft 1/16 step is a deliberate choice, not proof of exact continuous-time accuracy.',
'Test the exact participant build, browser and Vensim versions. Confirm sign-in, model export/import, overlays and recovery after disconnection. Keep a local copy of every submission; do not rely only on cloud sync.',
'Freeze task versions, rubric, permitted help, timing rules and survey. Obtain study approval and use the approved consent form and survey; these are not created or approved by this pack.'] :p(d,'• '+t)
page(d,'Files checks and report corrections')
h(d,'Pack contents')
p(d,'Activity_A_Pharmacy.docx and Activity_B_Blood_bank.docx are participant materials. Model_answers_and_scoring.docx and this guide are facilitator-only. The facilitator-models folder contains two completed Kelger JSONs, exact reference CSVs for ten runs, and two plain-text Vensim equation specifications. Completed references must not be accessible during timed tasks.')
h(d,'Verification performed')
p(d,'Both JSON files pass the current Kelger import parser. All five runs for each task complete in the current Kelger simulation engine with no reported errors or warnings. Every saved Inventory value matches an independently coded explicit Euler calculation with three delay stocks (maximum absolute difference 0 in this check). These are computational checks, not evidence of native Vensim parity, successful live cloud import, class-scale reliability or supervisor approval.')
h(d,'Changes to the interim report')
p(d,'Section 5.4: replace the unverified “stock chain” description with “two matched inventory scenarios with one visible stock, a balancing replenishment loop, a third-order delivery delay and a demand step at week 10,” if approved. State that equations are provided and the tasks measure implementation and analysis workflow, not independent equation derivation.')
p(d,'Section 5.3: define unresolved errors using the eight-category rubric, specify handling of noncompletion and technical outages, and acknowledge carryover from the shared equation structure. Tool order balancing does not remove prior Vensim familiarity. The two activity versions are intended to be comparable; pilot evidence is still needed.')
p(d,'Do not replace unfinished completion times with 25 minutes and include them as completed observations in a signed-rank test. Predefine a completion-aware timing analysis. If complete-case paired times are also reported, state their reduced sample and selection limitation. Treat correctness, completion and usability separately.')
h(d,'Source basis')
p(d,'Supplied Team 2 interim report, sections 5.3, 5.4 and 6: two tasks, individual within-subject comparison and proposed session timing. Supplied UTC1702B dossier: PDF pages 9–11 (LO3 and LO4 and course outline), 120–122 (Appendix B.3, build and what-if workflow) and 123–124 (Appendix B.4, stock-flow modelling and step input). The new scenarios are not copied course exercises.')
p(d,'Kelger repository: src/lib/inventory-task-model.ts; src/lib/session-file.ts; docs/sfd-functions.md; src/components/studio/studio-session.tsx. Existing inventory-v1 remains unchanged. The previous image-board examples are not reference outputs for these tasks.')
p(d,'Official Vensim documentation checked for implementation details on 5 October 2026:')
for t in ['DELAY3 and its initialisation: https://www.vensim.com/documentation/fn_delay3.html','Time step guidance: https://www.vensim.com/documentation/ref_time_step.html','Time controls and Euler: https://www.vensim.com/documentation/timeboundsdates.html','Loading multiple runs: https://www.vensim.com/documentation/datasets.html']:p(d,t)
save(d,'Facilitator_and_replication_guide.docx')

for letter,scale in [('A',1),('B',2)]:
 lines=[f'FACILITATOR ONLY — Activity {letter} draft v0.1', 'Vensim equation specification; this is NOT an executable .mdl file.', 'Create the diagram and enter these equations using the replication guide.', '', f'Inventory = INTEG(Deliveries - Sales, {100*scale})', 'Units: units']
 for name,eq in eqs:lines.extend([name+' = '+eq.replace('_',' '),'Units: units/week'])
 lines.extend([f'Target inventory = {100*scale} [units]',f'Base demand = {10*scale} [units/week]',f'Demand increase = {5*scale} [units/week]','Inventory adjustment time = 4 [week]','Delivery delay = 3 [week]','INITIAL TIME = 0 [week]','FINAL TIME = 60 [week]','TIME STEP = 0.0625 [week]','SAVEPER = TIME STEP [week]','Integration method: Euler','Native Vensim verification pending.'])
 (OUT/'facilitator-models'/f'task-{letter}-vensim-equations.txt').write_text('\n'.join(lines)+'\n')
print('Created four documents and two equation specifications')
