/* AI Meeting Notes & Process Guides — before and after, lane by lane. Cast: Samantha (runs the client calls), Jeson (does the work). */
FILM={type:'how-it-works',protag:'samantha',
  title:"AI Meeting Notes & Process Guides",
  sub:"A hand-drawn explainer of the AI Meeting Notes & Process Guides case study. Samantha plays the account lead and Jeson plays a teammate.",
  aria:"Animated film: after each client call, notes were written by hand and tasks typed into ClickUp. The Zapier build is shown lane by lane as on its process map: a transcript dropped in a folder starts it, files used before are skipped, AI writes the notes or a step-by-step guide, a person edits and approves the draft, a Google Doc, a Slack summary and ClickUp tasks are created, and a failed step sends a Slack alert.",
  cardTitle:"How a call turns into notes and tasks",
  intro:["The agency has client calls every day.", "Notes were late, and promises got lost.", "Drop the transcript in a folder, then approve the draft."]};

const WF=workflow({token:'form',maxX:1000,
  overview:"The whole build: five lanes.",
  ovChapter:{ring:'the build',chip:'The build',title:'the whole build',mood:'setup'},
  running:"Every new file runs these lanes.",
  runChapter:{ring:'running',chip:'Running',title:'the whole line, running',mood:'finale'},
  lanes:[
    {name:"New file in a folder",color:'yellow',chapter:"lane 1 · new file",intro:"Lane one: drop the file in a folder.",nodes:[
      {n:1,name:"New Transcript Or Process Notes",icon:'folder',say:"I drop in a transcript, or a spoken how-to.",desc:"A new file in the Meetings or Processes folder starts it."},
      {n:2,name:"Used Before? Stop",icon:'filter',say:"A file used before is skipped.",desc:"A file already in the log stops here.",d:2.4,branch:'used before → stop',bc:AMBER},
      {n:3,name:"Read The Text",icon:'pdf',say:"It reads the text.",desc:"Reads the text in the file."},
      {n:4,name:"Add The File To The Log",icon:'sheet',say:"And the file goes in the log.",desc:"Every file gets a row in the log."}]},
    {name:"Write the draft",color:'blue',chapter:"lane 2 · write the draft",intro:"Lane two: AI writes a draft.",nodes:[
      {n:5,name:"Enough To Write Up?",icon:'if',say:"Is there enough here to write up?",desc:"Checks that the file has enough in it."},
      {n:6,name:"Meeting: Notes And Actions",icon:'ai',say:"A meeting becomes a summary, decisions and actions.",desc:"If nobody agreed an owner or a date, it says Not set.",d:2.4},
      {n:7,name:"Process: Step-By-Step Guide",icon:'list',say:"A spoken how-to becomes a step-by-step guide.",desc:"Turns a spoken explanation into clear steps."},
      {n:8,name:"Too Short? Tell The Team",icon:'chat',say:"Too short? The team is told. Nothing is made up.",desc:"A Slack note instead of made-up minutes."}]},
    {name:"A person approves",color:'green',chapter:"lane 3 · a person approves",intro:"Lane three: a person reads it.",nodes:[
      {n:9,name:"Approval Page",icon:'form',say:"An approval page shows me the draft.",desc:"The draft waits on an approval page."},
      {n:10,name:"Edit Any Part",icon:'user',say:"I can change any part of it.",desc:"What the person changes is what gets saved."},
      {n:11,name:"Approve Or Decline",icon:'check',say:"Then I approve it, or decline.",desc:"A declined draft stops here, and the log says so.",d:2.4,branch:'declined → stops',bc:AMBER}]},
    {name:"Save and share",color:'purple',chapter:"lane 4 · save and share",intro:"Lane four: save it and share it.",nodes:[
      {n:12,name:"Save As A Google Doc",icon:'pdf',say:"The notes become a Google Doc.",desc:"Saves the approved words as a Google Doc."},
      {n:13,name:"Post The Summary",icon:'chat',say:"The summary is posted in Slack.",desc:"Posts the summary in Slack."},
      {n:14,name:"Go Through The Actions",icon:'loop',say:"It goes through the actions one by one.",desc:"Takes each action item in turn."},
      {n:15,name:"Create ClickUp Tasks",icon:'set',say:"Each action becomes a ClickUp task.",desc:"The owner and due date are written in the task."},
      {n:16,name:"Mark As Done In The Log",icon:'sheet',say:"And the log says Done.",desc:"Adds a link to the finished document."}]},
    {name:"If something breaks",color:'pink',chapter:"lane 5 · if it breaks",intro:"Lane five: when a step fails.",foot:"Nobody has to go looking for the problem.",nodes:[
      {n:17,name:"When A Zap Fails",icon:'alert',say:"Sometimes a step fails.",desc:"A step in one of the Zaps fails."},
      {n:18,name:"Send Slack Alert",icon:'chat',say:"Slack names the step and says why.",desc:"A Slack alert with the name of the step and the reason.",d:2.4}]}]});

const T=beats([
  {id:'hi',d:1.6,say:"I'm Samantha. I run our client calls.",cam:[640,430,1.0]},
  {id:'before',d:2.0,say:"After each one, I write the notes and type the tasks by hand.",cam:[360,440,1.15]},
  {id:'silent',d:2.0,who:'jeson',say:"And nobody is sure who promised what.",cam:[820,440,1.15]},
  ...WF.beats,
  {id:'stats',d:3.0,say:"Every call ends with clear notes and tasks in the right place.",cam:[640,330,1.0],side:true}]);

CHAPS_B=[{t:0,ring:'the problem',chip:'The problem',title:"after the call",mood:'problem'}];
const GO=T('wf-ov');

// The case being followed: what it starts as, then what it becomes once a person has approved it.
const NAME=[[-99,"client call · transcript"],[T('L3'),"notes · Approved"]];
DRAW_HUD=t=>{if(t<T('L0')||t>=T('wf-run'))return;const a=ease(seg(t,T('L0'),T('L0')+.4))*(1-seg(t,T('wf-run')-.3,T('wf-run')));
  const v=stepVal(NAME,t,''),done=v!=="client call · transcript";ctx.save();ctx.globalAlpha*=a;
  sk(rr(440,34,400,40,8),{seed:982,fill:done?'#CDE9E5':'rgba(252,249,241,.95)',stroke:done?TEAL:'rgba(43,38,33,.55)',lw:2.2});
  txt(v,640,55,{size:16,font:MONO,weight:600,color:done?'#1F6A62':'#6b6258'});ctx.restore();};

PROPS=[
  {k:'pile',x:330,type:'doc',n:[[-99,0],[T('before',.1),0],[T('before',.8),5]],s:.6,dy:10,label:"notes to write …",t1:GO}];
MARKS=[{k:'q',x:1110,y:470,t0:T('silent',.5),t1:GO}];

ACTORS={
  samantha:{x:[[0,160]],poses:[[T('before',.1),T('before',.8),'type'],[T('stats',.4),T('stats',1),'celebrate']],
    moods:[[T('before',.5),T('silent',1),'tired'],[T('wf-run'),T('stats',1)+9,'happy']]},
  jeson:{x:[[0,1060]],face:[[-99,-1]],vis:[[T('silent'),T('wf-ov',.4)],[T('L3'),T('stats',1)+9]],
    poses:[[T('stats',.4),T('stats',1),'celebrate']],
    moods:[[T('silent',.3),T('silent',1)+.5,'puzzled'],[T('L3'),T('stats',1)+9,'happy']]}};

WF.build(T);
{const a=ACTORS.samantha.x,x0=track(a,T('stats',.02));a.push([T('stats',.05),x0],[T('stats',.35),160]);}
CHAPS_B.push({t:T('stats'),ring:'result',chip:'Result',title:'the result',mood:'finale'});

STATS={t0:T('stats',.05),t1:T('stats',1)+.3,title:"every call",stats:[
  {v:"3",l:"Zaps working together",c:TEAL},{v:"1",l:"task per action item",c:BLUE},{v:"100%",l:"drafts checked by a person",c:TEAL,size:44}]};

RECAP={opener:"Let's recap how it works.",points:[
  {c:BLUE,h:"Drop in a file",x:"A transcript or a spoken how-to starts it. Files used before are skipped."},
  {c:TEAL,h:"AI writes the draft",x:"Notes with decisions and actions, or a step-by-step guide. Gaps say Not set."},
  {c:TEAL,h:"A person approves",x:"Then a Google Doc, a Slack summary and one ClickUp task per action."},
  {c:RED,h:"If something breaks",x:"The team gets a Slack alert."}],
  ending:"Every call ends with clear notes and tasks in the right place."};
