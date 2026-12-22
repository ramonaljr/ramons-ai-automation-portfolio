/* AI Review Replies — before and after, lane by lane. Cast: Myk (owns the restaurant), Leo (a guest). */
FILM={type:'how-it-works',protag:'myk',
  title:"AI Review Replies",
  sub:"A hand-drawn explainer of the AI Review Replies case study. Myk plays the restaurant owner and Leo plays a guest.",
  aria:"Animated film: reviews were answered late or not at all. The n8n build is shown lane by lane as on its process map: every hour it finds new reviews, AI notes the tone and drafts a reply in the guest’s language, fixed rules take out any promise, the owner gets a normal or urgent Slack message and approves the reply, the review is read again before the reply is saved, and a failed step sends a Slack alert.",
  cardTitle:"How every review gets an answer",
  intro:["A busy restaurant gets reviews every week.", "Bad ones waited the longest.", "Every new review gets a drafted reply to approve."]};

const WF=workflow({token:'form',maxX:1000,
  overview:"The whole build: five lanes.",
  ovChapter:{ring:'the build',chip:'The build',title:'the whole build',mood:'setup'},
  running:"Every new review runs these lanes.",
  runChapter:{ring:'running',chip:'Running',title:'the whole line, running',mood:'finale'},
  lanes:[
    {name:"Find new reviews",color:'yellow',chapter:"lane 1 · find new reviews",intro:"Lane one: find the new reviews.",nodes:[
      {n:1,name:"Every Hour",icon:'clock',say:"Every hour, it looks for new reviews.",desc:"Runs on its own, every hour."},
      {n:2,name:"Get The Reviews",icon:'search',say:"It collects them, lowest stars first.",desc:"Unhappy guests are never at the back of the line."},
      {n:3,name:"Leave Out Finished Ones",icon:'filter',say:"Ones already answered are left out.",desc:"Reviews with a reply or in the log are left out.",d:2.4,branch:'already answered → left out',bc:AMBER},
      {n:4,name:"Start One Reply Each",icon:'loop',say:"Each review starts its own reply.",desc:"One slow answer never holds up the others."}]},
    {name:"Read and draft",color:'blue',chapter:"lane 2 · read and draft",intro:"Lane two: read it and draft a reply.",nodes:[
      {n:5,name:"Note Tone And Topic",icon:'robot',say:"AI notes the tone, the topic and how serious.",desc:"Reads the review and notes tone, topic and whether it is serious."},
      {n:6,name:"Draft In Their Language",icon:'ai',say:"It drafts a short reply in the guest’s language.",desc:"Drafts in the language the guest used."},
      {n:7,name:"Take Out Any Promise",icon:'rules',say:"Fixed rules take out any promise.",desc:"Removes refunds, discounts and free offers.",d:2.4},
      {n:8,name:"Save The Draft",icon:'sheet',say:"And the draft is saved.",desc:"Saves the draft in the log."}]},
    {name:"The owner decides",color:'green',chapter:"lane 3 · the owner decides",intro:"Lane three: I decide.",nodes:[
      {n:9,name:"Low Stars Or Serious?",icon:'if',say:"Low stars, or something serious?",desc:"1 to 3 stars, illness or safety count as urgent.",branch:'safety → always urgent',bc:RED},
      {n:10,name:"Normal Or Urgent Message",icon:'chat',say:"I get a normal message, or an urgent one.",desc:"Urgent alerts include the likely problem."},
      {n:11,name:"Remind After 24 Hours",icon:'bell',say:"No answer on an urgent one? It asks again.",desc:"A reminder after 24 hours."},
      {n:12,name:"Edit, Approve Or Skip",icon:'user',say:"I edit it, then approve or skip.",desc:"Nothing is posted without the owner.",d:2.4}]},
    {name:"Look again, then post",color:'purple',chapter:"lane 4 · look again, then post",intro:"Lane four: look again, then post.",nodes:[
      {n:13,name:"Read The Review Again",icon:'search',say:"First it reads the review once more.",desc:"Reads the review again before posting."},
      {n:14,name:"Still OK To Post?",icon:'if',say:"Changed, deleted or answered? It stops.",desc:"If anything changed, nothing is posted.",d:2.4,branch:'changed → not posted',bc:AMBER},
      {n:15,name:"Save The Reply",icon:'sheet',say:"Still the same? The reply is saved.",desc:"Saves the reply. Posting on Google itself is built in, but switched off."},
      {n:16,name:"Tell The Team",icon:'chat',say:"And the team is told.",desc:"A short Slack message to the team."}]},
    {name:"If something breaks",color:'pink',chapter:"lane 5 · if it breaks",intro:"Lane five: when a step fails.",foot:"Nobody has to go looking for the problem.",nodes:[
      {n:17,name:"When A Step Fails",icon:'alert',say:"Sometimes a step fails.",desc:"A step fails."},
      {n:18,name:"Send Slack Alert",icon:'chat',say:"Slack names the step and says why.",desc:"A Slack alert with the name of the step and the reason.",d:2.4}]}]});

const T=beats([
  {id:'hi',d:1.6,say:"I'm Myk. This is my restaurant.",cam:[640,430,1.0]},
  {id:'before',d:2.0,say:"I answer reviews when I remember. The bad ones I put off.",cam:[360,440,1.15]},
  {id:'silent',d:2.0,who:'leo',say:"I left two stars. Nobody ever wrote back.",cam:[820,440,1.15]},
  ...WF.beats,
  {id:'stats',d:3.0,say:"No review is forgotten, and serious problems reach the owner fast.",cam:[640,330,1.0],side:true}]);

CHAPS_B=[{t:0,ring:'the problem',chip:'The problem',title:"no answer",mood:'problem'}];
const GO=T('wf-ov');

// The case being followed: what it starts as, then what it becomes once a person has approved it.
const NAME=[[-99,"new review · 2 stars"],[T('L3'),"reply · Approved"]];
DRAW_HUD=t=>{if(t<T('L0')||t>=T('wf-run'))return;const a=ease(seg(t,T('L0'),T('L0')+.4))*(1-seg(t,T('wf-run')-.3,T('wf-run')));
  const v=stepVal(NAME,t,''),done=v!=="new review · 2 stars";ctx.save();ctx.globalAlpha*=a;
  sk(rr(440,34,400,40,8),{seed:982,fill:done?'#CDE9E5':'rgba(252,249,241,.95)',stroke:done?TEAL:'rgba(43,38,33,.55)',lw:2.2});
  txt(v,640,55,{size:16,font:MONO,weight:600,color:done?'#1F6A62':'#6b6258'});ctx.restore();};

PROPS=[
  {k:'pile',x:330,type:'email',n:[[-99,0],[T('before',.1),0],[T('before',.8),5]],s:.6,dy:10,label:"reviews …",t1:GO}];
MARKS=[{k:'q',x:1110,y:470,t0:T('silent',.5),t1:GO}];

ACTORS={
  myk:{x:[[0,160]],poses:[[T('before',.1),T('before',.8),'type'],[T('stats',.4),T('stats',1),'celebrate']],
    moods:[[T('before',.5),T('silent',1),'tired'],[T('wf-run'),T('stats',1)+9,'happy']]},
  leo:{x:[[0,1060]],face:[[-99,-1]],vis:[[T('silent'),T('wf-ov',.4)],[T('L3'),T('stats',1)+9]],
    poses:[[T('stats',.4),T('stats',1),'celebrate']],
    moods:[[T('silent',.3),T('silent',1)+.5,'puzzled'],[T('L3'),T('stats',1)+9,'happy']]}};

WF.build(T);
{const a=ACTORS.myk.x,x0=track(a,T('stats',.02));a.push([T('stats',.05),x0],[T('stats',.35),160]);}
CHAPS_B.push({t:T('stats'),ring:'result',chip:'Result',title:'the result',mood:'finale'});

STATS={t0:T('stats',.05),t1:T('stats',1)+.3,title:"every review",stats:[
  {v:"1 hour",l:"between review checks",c:TEAL,size:44},{v:"24 h",l:"until a reminder",c:BLUE,size:44},{v:"100%",l:"approved by the owner",c:TEAL,size:44}]};

RECAP={opener:"Let's recap how it works.",points:[
  {c:BLUE,h:"Find new reviews",x:"Every hour, lowest stars first. Ones already answered are left out."},
  {c:TEAL,h:"Read and draft",x:"A reply in the guest’s language, with any promise taken out."},
  {c:TEAL,h:"The owner decides",x:"Edit, approve or skip. Then the review is read again before posting."},
  {c:RED,h:"If something breaks",x:"Slack names the step and the reason."}],
  ending:"No review is forgotten, and serious problems reach the owner fast."};
