/* AI Proposal Builder — before and after, lane by lane. Cast: Carlos (builds gardens), Samantha (a client). */
FILM={type:'how-it-works',protag:'carlos',
  title:"AI Proposal Builder",
  sub:"A hand-drawn explainer of the AI Proposal Builder case study. Carlos plays the garden builder and Samantha plays a client.",
  aria:"Animated film: each site visit ended in rough notes and an evening of paperwork. The n8n build is shown lane by lane as on its process map: notes go in a form, AI picks items from the price list, fixed rules add up three options, a finished proposal waits in Google Docs, the owner approves it from Slack, the totals are added up again, the PDF goes in a Gmail draft, and a failed step sends a Slack alert.",
  cardTitle:"How rough notes become a proposal",
  intro:["Every site visit ends with rough notes.", "Writing the proposal took an evening.", "Paste the notes, and a proposal is ready to check."]};

const WF=workflow({token:'form',maxX:1000,
  overview:"The whole build: five lanes.",
  ovChapter:{ring:'the build',chip:'The build',title:'the whole build',mood:'setup'},
  running:"Every site visit runs these lanes.",
  runChapter:{ring:'running',chip:'Running',title:'the whole line, running',mood:'finale'},
  lanes:[
    {name:"Notes come in",color:'yellow',chapter:"lane 1 · notes come in",intro:"Lane one: the notes come in.",nodes:[
      {n:1,name:"Proposal Form",icon:'form',say:"I fill in a form and paste my notes.",desc:"A short form: client, project, budget and notes."},
      {n:2,name:"Add To Proposal Log",icon:'sheet',say:"It goes in the proposal log.",desc:"Adds a row to the proposal log."},
      {n:3,name:"Already Working On It?",icon:'filter',say:"The same project is never started twice.",desc:"An open proposal for the same project stops here.",d:2.4,branch:'already open → stop',bc:AMBER},
      {n:4,name:"Get Price List",icon:'money',say:"It gets our price list.",desc:"Loads the company price list."}]},
    {name:"Write and price it",color:'blue',chapter:"lane 2 · write and price it",intro:"Lane two: write it and price it.",nodes:[
      {n:5,name:"Read The Notes",icon:'robot',say:"AI reads the notes.",desc:"Writes the summary, the work and the timeline."},
      {n:6,name:"Pick The Items",icon:'list',say:"It picks the items, never the prices.",desc:"AI picks items and amounts. Prices come from the list.",d:2.4},
      {n:7,name:"Add Up 3 Options",icon:'rules',say:"Fixed rules add up three options.",desc:"Essential, Recommended and Complete."},
      {n:8,name:"Can We Make It?",icon:'if',say:"A missing size becomes a question.",desc:"A missing size becomes a question for the client."},
      {n:9,name:"Fill In The Proposal",icon:'pdf',say:"And the proposal is filled in.",desc:"Fills in a copy of the company template in Google Docs."}]},
    {name:"The owner approves",color:'green',chapter:"lane 3 · the owner approves",intro:"Lane three: I check it.",nodes:[
      {n:10,name:"Totals And Check First List",icon:'chat',say:"Slack shows what to check first.",desc:"Three totals, a Check first list and a link."},
      {n:11,name:"Edit The Document",icon:'user',say:"I can change the document.",desc:"The owner can change anything in the document."},
      {n:12,name:"Remind After 2 Days",icon:'bell',say:"If I forget, it reminds me.",desc:"A reminder after 2 days. After 3 more, it stops."},
      {n:13,name:"Approve Or Do Not Send",icon:'check',say:"Then I approve it, or do not send.",desc:"No email is made without a yes.",d:2.4}]},
    {name:"Check and draft email",color:'purple',chapter:"lane 4 · check and draft email",intro:"Lane four: check again, then the email.",nodes:[
      {n:14,name:"Add Up The Totals Again",icon:'rules',say:"The totals are added up again.",desc:"If a total no longer matches, it goes back to the owner.",d:2.4,branch:'no match → back to the owner',bc:AMBER},
      {n:15,name:"Make The PDF",icon:'pdf',say:"It becomes a PDF.",desc:"Saves the proposal as a PDF."},
      {n:16,name:"Make The Gmail Draft",icon:'mail',say:"A Gmail draft. I press Send.",desc:"A draft only. A person sends it."},
      {n:17,name:"Update Proposal Log",icon:'sheet',say:"And the log is updated.",desc:"Updates the proposal log."}]},
    {name:"If something breaks",color:'pink',chapter:"lane 5 · if it breaks",intro:"Lane five: when a step fails.",foot:"Nobody has to go looking for the problem.",nodes:[
      {n:18,name:"When A Step Fails",icon:'alert',say:"Sometimes a step fails.",desc:"A step fails."},
      {n:19,name:"Send Slack Alert",icon:'chat',say:"Slack names the step and says why.",desc:"A Slack alert with the name of the step and the reason.",d:2.4}]}]});

const T=beats([
  {id:'hi',d:1.6,say:"I'm Carlos. I design and build gardens.",cam:[640,430,1.0]},
  {id:'before',d:2.0,say:"Every proposal is written at night, from rough notes.",cam:[360,440,1.15]},
  {id:'silent',d:2.0,who:'samantha',say:"I waited days for a price.",cam:[820,440,1.15]},
  ...WF.beats,
  {id:'stats',d:3.0,say:"A finished proposal about a minute after the notes go in.",cam:[640,330,1.0],side:true}]);

CHAPS_B=[{t:0,ring:'the problem',chip:'The problem',title:"evenings of paperwork",mood:'problem'}];
const GO=T('wf-ov');

// The case being followed: what it starts as, then what it becomes once a person has approved it.
const NAME=[[-99,"site visit notes"],[T('L3'),"proposal · Approved"]];
DRAW_HUD=t=>{if(t<T('L0')||t>=T('wf-run'))return;const a=ease(seg(t,T('L0'),T('L0')+.4))*(1-seg(t,T('wf-run')-.3,T('wf-run')));
  const v=stepVal(NAME,t,''),done=v!=="site visit notes";ctx.save();ctx.globalAlpha*=a;
  sk(rr(440,34,400,40,8),{seed:982,fill:done?'#CDE9E5':'rgba(252,249,241,.95)',stroke:done?TEAL:'rgba(43,38,33,.55)',lw:2.2});
  txt(v,640,55,{size:16,font:MONO,weight:600,color:done?'#1F6A62':'#6b6258'});ctx.restore();};

PROPS=[
  {k:'pile',x:330,type:'doc',n:[[-99,0],[T('before',.1),0],[T('before',.8),5]],s:.6,dy:10,label:"to write up …",t1:GO}];
MARKS=[{k:'q',x:1110,y:470,t0:T('silent',.5),t1:GO}];

ACTORS={
  carlos:{x:[[0,160]],poses:[[T('before',.1),T('before',.8),'type'],[T('stats',.4),T('stats',1),'celebrate']],
    moods:[[T('before',.5),T('silent',1),'tired'],[T('wf-run'),T('stats',1)+9,'happy']]},
  samantha:{x:[[0,1060]],face:[[-99,-1]],vis:[[T('silent'),T('wf-ov',.4)],[T('L3'),T('stats',1)+9]],
    poses:[[T('stats',.4),T('stats',1),'celebrate']],
    moods:[[T('silent',.3),T('silent',1)+.5,'puzzled'],[T('L3'),T('stats',1)+9,'happy']]}};

WF.build(T);
{const a=ACTORS.carlos.x,x0=track(a,T('stats',.02));a.push([T('stats',.05),x0],[T('stats',.35),160]);}
CHAPS_B.push({t:T('stats'),ring:'result',chip:'Result',title:'the result',mood:'finale'});

STATS={t0:T('stats',.05),t1:T('stats',1)+.3,title:"every visit",stats:[
  {v:"1 min",l:"notes to finished draft",c:TEAL,size:44},{v:"3",l:"options to choose from",c:BLUE},{v:"2",l:"checks on the totals",c:TEAL}]};

RECAP={opener:"Let's recap how it works.",points:[
  {c:BLUE,h:"Notes come in",x:"A short form. The same project is never started twice."},
  {c:TEAL,h:"Write and price it",x:"AI picks the items. Prices come from the price list, in three options."},
  {c:TEAL,h:"The owner approves",x:"Totals are checked again, then the PDF goes in a Gmail draft."},
  {c:RED,h:"If something breaks",x:"Slack names the step and the reason."}],
  ending:"A finished proposal about a minute after the notes go in."};
