/* AI Content Repurposing — before and after, lane by lane. Cast: Isa (writes for the team), Leo (runs the team). */
FILM={type:'how-it-works',protag:'isa',
  title:"AI Content Repurposing",
  sub:"A hand-drawn explainer of the AI Content Repurposing case study. Isa plays the writer and Leo plays the team lead.",
  aria:"Animated film: good articles used to be shared once and forgotten. The n8n build is shown lane by lane as on its process map: every 15 minutes it finds new links in a sheet and skips ones used before, it reads the article, AI writes four drafts using only the source, a person approves each draft in the sheet, approved posts go to Buffer and the newsletter to a Gmail draft, and a failed step sends a Slack alert.",
  cardTitle:"How one article becomes four drafts",
  intro:["The team writes useful articles.", "Each one was shared once, then forgotten.", "Paste a link, and four drafts come back to check."]};

const WF=workflow({token:'form',maxX:1000,
  overview:"The whole build: five lanes.",
  ovChapter:{ring:'the build',chip:'The build',title:'the whole build',mood:'setup'},
  running:"Every new link runs these lanes.",
  runChapter:{ring:'running',chip:'Running',title:'the whole line, running',mood:'finale'},
  lanes:[
    {name:"Find new content",color:'yellow',chapter:"lane 1 · find new content",intro:"Lane one: find the new article.",nodes:[
      {n:1,name:"Every 15 Minutes",icon:'clock',say:"Every 15 minutes, it checks our sheet.",desc:"Runs on its own, every 15 minutes."},
      {n:2,name:"Find New Content",icon:'search',say:"I paste a link and set it to New.",desc:"Finds rows marked New, up to 5 articles each time."},
      {n:3,name:"Load Saved Drafts",icon:'sheet',say:"It loads the drafts we already have.",desc:"Loads the saved drafts, to compare with."},
      {n:4,name:"Used Before? Skip It",icon:'filter',say:"A link we used before is skipped.",desc:"Skipped even when the link is written a little differently.",d:2.4,branch:'used before → skipped',bc:AMBER}]},
    {name:"Read it",color:'blue',chapter:"lane 2 · read it",intro:"Lane two: read the article.",nodes:[
      {n:5,name:"What Kind Of Content?",icon:'if',say:"Is it a blog link, a video or plain text?",desc:"Checks what kind of content the row holds."},
      {n:6,name:"Open The Blog Post",icon:'globe',say:"For a blog link, it opens the page.",desc:"Opens the blog post."},
      {n:7,name:"Watch The Video",icon:'agent',say:"For a video link, there is a video step.",desc:"Built for video links, and not tested yet."},
      {n:8,name:"Get The Text Ready",icon:'pdf',say:"Only the article is kept.",desc:"Keeps the article and drops the rest of the page."},
      {n:9,name:"Enough To Write From?",icon:'rules',say:"Too little to write from? The row is flagged.",desc:"No drafts are made when there is not enough text.",d:2.4,branch:'too short → flagged',bc:AMBER}]},
    {name:"Write 4 drafts",color:'green',chapter:"lane 3 · write 4 drafts",intro:"Lane three: four drafts, one source.",nodes:[
      {n:10,name:"LinkedIn And Facebook Posts",icon:'ai',say:"AI writes the LinkedIn and Facebook posts.",desc:"Each post is written for its own channel."},
      {n:11,name:"X Thread And Newsletter",icon:'ai',say:"Then an X thread and a short newsletter.",desc:"Two more drafts from the same source."},
      {n:12,name:"Check The Drafts",icon:'check',say:"Only facts from the source. All four must be there.",desc:"If one draft is missing, none are saved."},
      {n:13,name:"Save For Approval",icon:'sheet',say:"They go in the sheet, waiting for approval.",desc:"Saved as Waiting for approval."},
      {n:14,name:"Say Drafts Are Ready",icon:'chat',say:"Slack says the drafts are ready.",desc:"One short Slack message to the team."}]},
    {name:"Approved by a person",color:'purple',chapter:"lane 4 · approved by a person",intro:"Lane four: a person says yes.",nodes:[
      {n:15,name:"Find Approved Drafts",icon:'user',say:"I edit the words, then set it to Approved.",desc:"Finds drafts a person has set to Approved."},
      {n:16,name:"Lock The Row First",icon:'key',say:"The row is locked first, so nothing is made twice.",desc:"Each row is locked before it is sent on."},
      {n:17,name:"Save In Buffer",icon:'cal',say:"Posts go to Buffer with their date.",desc:"Social posts are saved in Buffer with the chosen date."},
      {n:18,name:"Save Gmail Draft",icon:'mail',say:"The newsletter becomes a Gmail draft.",desc:"A Gmail draft with no address on it."},
      {n:19,name:"Tell The Team",icon:'chat',say:"The team gets one short summary.",desc:"One Slack summary per run."}]},
    {name:"If something breaks",color:'pink',chapter:"lane 5 · if it breaks",intro:"Lane five: when a step fails.",foot:"Nobody has to go looking for the problem.",nodes:[
      {n:20,name:"When A Step Fails",icon:'alert',say:"Sometimes a step fails.",desc:"A step fails."},
      {n:21,name:"Send Slack Alert",icon:'chat',say:"Slack names the step and says why.",desc:"A Slack alert with the name of the step and the reason.",d:2.4}]}]});

const T=beats([
  {id:'hi',d:1.6,say:"I'm Isa. I write our articles.",cam:[640,430,1.0]},
  {id:'before',d:2.0,say:"Each one needs a post for every channel. I ran out of time.",cam:[360,440,1.15]},
  {id:'silent',d:2.0,who:'leo',say:"So good articles were shared once, then forgotten.",cam:[820,440,1.15]},
  ...WF.beats,
  {id:'stats',d:3.0,say:"One article becomes four drafts, ready for a person to check.",cam:[640,330,1.0],side:true}]);

CHAPS_B=[{t:0,ring:'the problem',chip:'The problem',title:"shared once",mood:'problem'}];
const GO=T('wf-ov');

// The case being followed: what it starts as, then what it becomes once a person has approved it.
const NAME=[[-99,"article link · New"],[T('L3'),"4 drafts · Approved"]];
DRAW_HUD=t=>{if(t<T('L0')||t>=T('wf-run'))return;const a=ease(seg(t,T('L0'),T('L0')+.4))*(1-seg(t,T('wf-run')-.3,T('wf-run')));
  const v=stepVal(NAME,t,''),done=v!=="article link · New";ctx.save();ctx.globalAlpha*=a;
  sk(rr(440,34,400,40,8),{seed:982,fill:done?'#CDE9E5':'rgba(252,249,241,.95)',stroke:done?TEAL:'rgba(43,38,33,.55)',lw:2.2});
  txt(v,640,55,{size:16,font:MONO,weight:600,color:done?'#1F6A62':'#6b6258'});ctx.restore();};

PROPS=[
  {k:'pile',x:330,type:'doc',n:[[-99,0],[T('before',.1),0],[T('before',.8),5]],s:.6,dy:10,label:"to share …",t1:GO}];
MARKS=[{k:'q',x:1110,y:470,t0:T('silent',.5),t1:GO}];

ACTORS={
  isa:{x:[[0,160]],poses:[[T('before',.1),T('before',.8),'type'],[T('stats',.4),T('stats',1),'celebrate']],
    moods:[[T('before',.5),T('silent',1),'tired'],[T('wf-run'),T('stats',1)+9,'happy']]},
  leo:{x:[[0,1060]],face:[[-99,-1]],vis:[[T('silent'),T('wf-ov',.4)],[T('L3'),T('stats',1)+9]],
    poses:[[T('stats',.4),T('stats',1),'celebrate']],
    moods:[[T('silent',.3),T('silent',1)+.5,'puzzled'],[T('L3'),T('stats',1)+9,'happy']]}};

WF.build(T);
{const a=ACTORS.isa.x,x0=track(a,T('stats',.02));a.push([T('stats',.05),x0],[T('stats',.35),160]);}
CHAPS_B.push({t:T('stats'),ring:'result',chip:'Result',title:'the result',mood:'finale'});

STATS={t0:T('stats',.05),t1:T('stats',1)+.3,title:"every article",stats:[
  {v:"4",l:"drafts per article",c:TEAL},{v:"15 min",l:"between checks",c:BLUE,size:44},{v:"100%",l:"approved by a person",c:TEAL,size:44}]};

RECAP={opener:"Let's recap how it works.",points:[
  {c:BLUE,h:"Find it and read it",x:"Every 15 minutes, new links are read, and ones used before are skipped."},
  {c:TEAL,h:"Write four drafts",x:"LinkedIn, Facebook, an X thread and a newsletter, using only the source."},
  {c:TEAL,h:"A person approves",x:"Approved posts go to Buffer, and the newsletter to a Gmail draft."},
  {c:RED,h:"If something breaks",x:"Slack names the step and the reason."}],
  ending:"One article becomes four drafts, ready for a person to check."};
