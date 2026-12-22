/* Weekly Business Report — before and after, lane by lane. Cast: Dennice (runs the office), Carlos (owns the company). */
FILM={type:'how-it-works',protag:'dennice',
  title:"Weekly Business Report",
  sub:"A hand-drawn explainer of the Weekly Business Report case study. Dennice plays the office lead and Carlos plays the owner.",
  aria:"Animated film: last week used to be spread over four places. The n8n build is shown lane by lane as on its process map: every Monday at 8 AM it collects deals from HubSpot, finished jobs and ad results, fixed rules do the math, AI writes the wins, problems and three next steps, the numbers are checked, the owner edits and approves the report in Slack, the team gets it in Slack and by email, and a failed step sends a Slack alert.",
  cardTitle:"How the week becomes one report",
  intro:["Sales, jobs and ads live in four places.", "The owner rarely saw the full picture.", "Every Monday at 8 AM, one report is ready."]};

const WF=workflow({token:'form',maxX:1000,
  overview:"The whole build: five lanes.",
  ovChapter:{ring:'the build',chip:'The build',title:'the whole build',mood:'setup'},
  running:"Every Monday runs these lanes.",
  runChapter:{ring:'running',chip:'Running',title:'the whole line, running',mood:'finale'},
  lanes:[
    {name:"Collect the week",color:'yellow',chapter:"lane 1 · collect the week",intro:"Lane one: collect last week.",nodes:[
      {n:1,name:"Every Monday At 8 AM",icon:'clock',say:"It starts by itself, Monday at 8 AM.",desc:"Picks the last full week."},
      {n:2,name:"Week Already Done?",icon:'filter',say:"A week that is done is not done twice.",desc:"Checks the log, and skips a week already reported.",d:2.4,branch:'already done → skipped',bc:AMBER},
      {n:3,name:"Get Deals From HubSpot",icon:'deal',say:"Enquiries, jobs won and open quotes: HubSpot.",desc:"Gets new enquiries, jobs won and lost, and open quotes."},
      {n:4,name:"Get Finished Jobs",icon:'sheet',say:"Finished jobs come from a sheet.",desc:"Gets the finished jobs from Google Sheets."},
      {n:5,name:"Get Ad Results",icon:'score',say:"Ad results too. Missing is never shown as zero.",desc:"If a source is empty, the report says so."}]},
    {name:"Write the report",color:'blue',chapter:"lane 2 · write the report",intro:"Lane two: write the report.",nodes:[
      {n:6,name:"Do The Math With Rules",icon:'rules',say:"Fixed rules do the math, not AI.",desc:"Adds up the week and compares it with the week before."},
      {n:7,name:"Write Wins And Problems",icon:'ai',say:"AI writes the wins and the problems.",desc:"Customer names are not sent to the AI."},
      {n:8,name:"Suggest 3 Next Steps",icon:'list',say:"And three next steps, like calling a big quote.",desc:"Three things to do, based on that week."},
      {n:9,name:"Check The Numbers",icon:'check',say:"Its numbers are checked against the data.",desc:"The numbers in the text are compared with the data.",d:2.4}]},
    {name:"The owner approves",color:'green',chapter:"lane 3 · the owner approves",intro:"Lane three: the owner reads it first.",nodes:[
      {n:10,name:"Ask The Owner In Slack",icon:'chat',say:"Carlos gets a button in Slack.",desc:"A Slack message with a button that opens the report."},
      {n:11,name:"Edit The Report",icon:'user',say:"The owner can change anything.",desc:"The owner can edit the report."},
      {n:12,name:"Approve Or Decline",icon:'check',say:"Then approve or decline. No answer, no report.",desc:"No answer in 2 days means it is not sent.",d:2.4,branch:'no answer in 2 days → not sent',bc:AMBER}]},
    {name:"Share and save",color:'purple',chapter:"lane 4 · share and save",intro:"Lane four: share it and save it.",nodes:[
      {n:13,name:"Share With The Team",icon:'chat',say:"The team gets it in Slack.",desc:"Posts the approved report in Slack."},
      {n:14,name:"Email The Team",icon:'mail',say:"And by email.",desc:"Emails the approved report to the team."},
      {n:15,name:"Update The Report Log",icon:'sheet',say:"Every report is kept in a log.",desc:"Saves the report in the log."}]},
    {name:"If something breaks",color:'pink',chapter:"lane 5 · if it breaks",intro:"Lane five: when a step fails.",foot:"Nobody has to go looking for the problem.",nodes:[
      {n:16,name:"When A Step Fails",icon:'alert',say:"Sometimes a step fails.",desc:"A step fails."},
      {n:17,name:"Send Slack Alert",icon:'chat',say:"Slack names the step and says why.",desc:"A Slack alert with the name of the step and the reason.",d:2.4}]}]});

const T=beats([
  {id:'hi',d:1.6,say:"I'm Dennice. I look after the numbers.",cam:[640,430,1.0]},
  {id:'before',d:2.0,say:"Last week is in four places. I copy it together by hand.",cam:[360,440,1.15]},
  {id:'silent',d:2.0,who:'carlos',say:"So I hear about problems too late.",cam:[820,440,1.15]},
  ...WF.beats,
  {id:'stats',d:3.0,say:"One clear report to start the week, with nothing to put together by hand.",cam:[640,330,1.0],side:true}]);

CHAPS_B=[{t:0,ring:'the problem',chip:'The problem',title:"four places",mood:'problem'}];
const GO=T('wf-ov');

// The case being followed: what it starts as, then what it becomes once a person has approved it.
const NAME=[[-99,"last week · 4 places"],[T('L3'),"weekly report · Approved"]];
DRAW_HUD=t=>{if(t<T('L0')||t>=T('wf-run'))return;const a=ease(seg(t,T('L0'),T('L0')+.4))*(1-seg(t,T('wf-run')-.3,T('wf-run')));
  const v=stepVal(NAME,t,''),done=v!=="last week · 4 places";ctx.save();ctx.globalAlpha*=a;
  sk(rr(440,34,400,40,8),{seed:982,fill:done?'#CDE9E5':'rgba(252,249,241,.95)',stroke:done?TEAL:'rgba(43,38,33,.55)',lw:2.2});
  txt(v,640,55,{size:16,font:MONO,weight:600,color:done?'#1F6A62':'#6b6258'});ctx.restore();};

PROPS=[
  {k:'pile',x:330,type:'doc',n:[[-99,0],[T('before',.1),0],[T('before',.8),5]],s:.6,dy:10,label:"numbers …",t1:GO}];
MARKS=[{k:'q',x:1110,y:470,t0:T('silent',.5),t1:GO}];

ACTORS={
  dennice:{x:[[0,160]],poses:[[T('before',.1),T('before',.8),'type'],[T('stats',.4),T('stats',1),'celebrate']],
    moods:[[T('before',.5),T('silent',1),'tired'],[T('wf-run'),T('stats',1)+9,'happy']]},
  carlos:{x:[[0,1060]],face:[[-99,-1]],vis:[[T('silent'),T('wf-ov',.4)],[T('L2'),T('stats',1)+9]],
    poses:[[T('stats',.4),T('stats',1),'celebrate']],
    moods:[[T('silent',.3),T('silent',1)+.5,'puzzled'],[T('L3'),T('stats',1)+9,'happy']]}};

WF.build(T);
{const a=ACTORS.dennice.x,x0=track(a,T('stats',.02));a.push([T('stats',.05),x0],[T('stats',.35),160]);}
CHAPS_B.push({t:T('stats'),ring:'result',chip:'Result',title:'the result',mood:'finale'});

STATS={t0:T('stats',.05),t1:T('stats',1)+.3,title:"every Monday",stats:[
  {v:"4",l:"places read together",c:TEAL},{v:"3",l:"next steps each week",c:BLUE},{v:"1",l:"report per week",c:TEAL}]};

RECAP={opener:"Let's recap how it works.",points:[
  {c:BLUE,h:"Collect the week",x:"Monday at 8 AM: sales from HubSpot, finished jobs and ad results."},
  {c:TEAL,h:"Write the report",x:"Rules do the math. AI writes wins, problems and 3 next steps."},
  {c:TEAL,h:"The owner approves",x:"Only then does the team get it, in Slack and by email."},
  {c:RED,h:"If something breaks",x:"Slack names the step and the reason."}],
  ending:"One clear report to start the week, with nothing to put together by hand."};
