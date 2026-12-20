// Fiverr gig images (1280x769, Fiverr's recommended size). Three images, one template (2026-12-20):
//   gig-primary.png  business automation (scene hf/nb3-a.png)
//   gig-2.png        AI chatbots          (scene hf/chat-a.png)
//   gig-3.png        lead follow-up       (scene hf/lead-b.png)
// Gig is n8n only; copy says any workflow type (business automation, AI agents, chatbots, leads, CRM) per Ramon.
// Scenes come from Higgsfield Nano Banana 3 with no text in them. Text, cards, the phone chat and the face
// are laid on top here so every word stays sharp and correct. Phone chats are flat UIs mapped onto the
// phone's measured screen corners with a perspective transform (a flat skewed box looked fake).
// Trust line on all three: the client owns the workflow (Ramon, 2026-12-20). Only true claims.
// Brand light theme (ramonvallejera.com): ground #f0f3f6, ink #161c24, accent #af3622, Satoshi.
// No URL, contact details, Fiverr badges or invented numbers (Fiverr policy; no reviews yet).
// v1 (headshot + faint workflow) is kept as docs/fiverr/gig-primary-v1.png.
// Run: node docs/upwork-render/fiverr-gig.js            (all three)
//      node docs/upwork-render/fiverr-gig.js gig-2      (one)
const { chromium } = require('playwright'); const path = require('path'), fs = require('fs')

const REPO = path.resolve(__dirname, '..', '..')
const url = p => 'file://' + encodeURI(path.join(REPO, p))
const OUT = path.join(REPO, 'docs/fiverr')

const dot = (fill, inner) => `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="${fill}"/>${inner}</svg>`
const TICK = '<path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'
const CHECK = dot('#af3622', TICK)
const KEY = '<svg viewBox="0 0 24 24" fill="none" stroke="#af3622" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="M10.8 12.2L19 4M16 7l2.5 2.5M14 9l2 2"/></svg>'
const ICON = {
  check: dot('#22a35a', TICK),
  bolt: dot('#f2a516', '<path d="M13 5l-6 8h4l-1 6 6-8h-4z" fill="#fff"/>'),
  chat: dot('#2f7fd8', '<path d="M7 8h10a1.5 1.5 0 0 1 1.5 1.5v5A1.5 1.5 0 0 1 17 16h-5l-3 2.5V16H7a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 7 8z" fill="#fff"/>'),
  human: dot('#7a4fd6', '<circle cx="12" cy="9.5" r="3" fill="#fff"/><path d="M6.5 17.5c.8-2.6 3-4 5.5-4s4.7 1.4 5.5 4z" fill="#fff"/>'),
  mail: dot('#2f7fd8', '<rect x="6" y="8" width="12" height="9" rx="1.5" fill="#fff"/><path d="M6.5 9l5.5 4 5.5-4" fill="none" stroke="#2f7fd8" stroke-width="1.6"/>'),
  cal: dot('#22a35a', '<rect x="6.5" y="7.5" width="11" height="10" rx="1.5" fill="#fff"/><path d="M9.3 13l1.8 1.8 3.6-3.6" fill="none" stroke="#22a35a" stroke-width="1.8" stroke-linecap="round"/>'),
  user: dot('#af3622', '<circle cx="11" cy="10" r="2.7" fill="#fff"/><path d="M6 17.5c.6-2.3 2.6-3.7 5-3.7s4.4 1.4 5 3.7z" fill="#fff"/><path d="M16.5 8v4M14.5 10h4" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>')
}

function homography(w, h, q) { // maps (0,0),(w,0),(w,h),(0,h) to q[0..3]; returns CSS matrix3d
  const src = [[0, 0], [w, 0], [w, h], [0, h]], A = [], B = []
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], { x: u, y: v } = q[i]
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u)
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v)
  }
  for (let c = 0; c < 8; c++) { // Gaussian elimination
    let m = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[m][c])) m = r
    ;[A[c], A[m]] = [A[m], A[c]]; [B[c], B[m]] = [B[m], B[c]]
    for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; B[r] -= f * B[c] }
  }
  const [a, b, c, d, e, f, g, hh] = B.map((v, i) => v / A[i][i])
  return `matrix3d(${[a, d, 0, g, b, e, 0, hh, 0, 0, 1, 0, c, f, 0, 1].map(n => +n.toFixed(8)).join(',')})`
}

// Each image: scene file and placement (scene is 2720x1530, drawn at height h from top/left; coordinates
// in `screen` and `cards` are scene pixels, measured on the scene), the copy, and what goes on the devices.
const IMAGES = [
  {
    out: 'gig-primary', scene: 'docs/fiverr/hf/nb3-a.png', place: { h: 709, top: 60, left: 24 },
    eyebrow: 'n8n business automation', h1: 'Automate<br><em>your business.</em>',
    benefit: 'Leads, support and admin on autopilot.<br>Save hours every week.',
    chips: ['AI agents', 'Chatbots', 'Lead follow-up', 'CRM &amp; email'],
    screen: { corners: [[1205, 777], [1412, 762], [1507, 1255], [1292, 1282]], w: 270, h: 640, notch: true, font: 17,
      name: 'Smile Dental', initial: 'S',
      msgs: [['in', 'Hi! Can I book a cleaning for Friday at 3pm?'], ['out', "Yes! You're booked for Fri, 3:00pm ✓ A confirmation is in your email."], ['in', 'Perfect, thank you!']] },
    cards: [
      { at: [1495, 617], dx: -4, dy: -2, icon: 'check', b: 'Lead added to CRM', s: 'Follow-up email sent' },
      { at: [2505, 895], dx: -26, dy: 10, icon: 'bolt', b: 'Reply sent in 3s', s: 'Nights and weekends too' }
    ]
  },
  {
    out: 'gig-2', scene: 'docs/fiverr/hf/chat-a.png', place: { h: 769, top: 0, left: -40 },
    eyebrow: 'n8n AI chatbots', h1: 'AI chatbots<br><em>that never sleep.</em>',
    benefit: 'Answer customers 24/7 on WhatsApp and<br>your website, trained on your FAQs and data.',
    chips: ['Answers FAQs', 'Trained on your info', 'Bookings', 'Hands off to a human'],
    screen: { corners: [[1704, 207], [2216, 207], [2216, 1340], [1704, 1340]], w: 300, h: 664, notch: false, font: 17, radius: 30,
      name: 'Bloom Boutique', initial: 'B',
      msgs: [['in', "Hi, where's my order #1042?"], ['out', 'It shipped today 📦 It should arrive Thursday. Tracking is in your email.'],
        ['in', 'Can I change the size to M?'], ['out', "Sure! I've passed this to Anna on our team. She'll reply here in a few minutes."]] },
    cards: [
      { at: [2315, 444], dx: 0, dy: 0, icon: 'chat', b: 'New chat at 2:14am', s: 'Answered instantly' },
      { at: [1594, 901], dx: -20, dy: 0, icon: 'check', b: 'Order status answered', s: 'From your store data' },
      { at: [2290, 1096], dx: 0, dy: 0, icon: 'human', b: 'Handed to a human', s: 'Full chat history attached' }
    ]
  },
  {
    out: 'gig-3', scene: 'docs/fiverr/hf/lead-b.png', place: { h: 709, top: 60, left: 60 },
    eyebrow: 'n8n lead automation', h1: 'Never lose<br><em>a lead again.</em>',
    benefit: 'Every lead captured, followed up<br>and booked, automatically.',
    chips: ['Instant replies', 'CRM updates', 'Follow-up emails', 'Call booking'],
    screen: { kind: 'crm', corners: [[1613, 421], [2498, 431], [2440, 1076], [1556, 1019]], w: 900, h: 620,
      cols: [
        ['New', [['Maria Santos', 'Web form · now', true], ['James Lee', 'Facebook ad'], ['Priya Shah', 'Web form']]],
        ['Contacted', [['Tom Becker', 'Follow-up sent ✓'], ['Ana Cruz', 'Follow-up sent ✓']]],
        ['Call booked', [['Leo Martin', 'Thu, 10:00am'], ['Sara Kim', 'Fri, 2:30pm']]],
        ['Won', [['David Ortiz', 'Signed · $2,400']]]
      ] },
    cards: [
      // read top to bottom as the lead's journey: captured, followed up, booked
      { at: [1497, 556], dx: -30, dy: 0, icon: 'user', b: 'New lead added to CRM', s: 'From your website form', sm: true },
      { at: [1442, 711], dx: -30, dy: 0, icon: 'mail', b: 'Follow-up email sent', s: '2 minutes later', sm: true },
      { at: [1497, 868], dx: -30, dy: 0, icon: 'cal', b: 'Call booked', s: 'Thursday, 10:00am', sm: true }
    ]
  }
]

function page(cfg) {
  const P = cfg.place, K = P.h / 1530
  const at = ([x, y]) => ({ x: Math.round(P.left + x * K), y: Math.round(P.top + y * K) })
  const fade = P.top > 0 ? `-webkit-mask-image:linear-gradient(180deg,transparent 0,#000 90px);mask-image:linear-gradient(180deg,transparent 0,#000 90px);` : ''
  const S = cfg.screen
  const crm = S && S.kind === 'crm' ? `<div class="crm" style="width:${S.w}px;height:${S.h}px;transform:${homography(S.w, S.h, S.corners.map(at))}">
  <div class="side"><i></i><span class="on">Pipeline</span><span>Contacts</span><span>Emails</span></div>
  <div class="main"><div class="hd"><b>Sales pipeline</b><span>8 active leads</span><em>+ New lead</em></div>
    <div class="cols">${S.cols.map(([t, cards]) => `<div class="col"><h4>${t} <small>${cards.length}</small></h4>${cards.map(([n, d, hot]) => `<div class="lc${hot ? ' hot' : ''}"><b>${n}</b><span>${d}</span>${hot ? '<u>NEW</u>' : ''}</div>`).join('')}</div>`).join('')}</div>
  </div>
</div>` : ''
  const ui = S && S.kind !== 'crm' ? `<div class="ui" style="width:${S.w}px;height:${S.h}px;transform:${homography(S.w, S.h, S.corners.map(at))};border-radius:${S.radius || 34}px">${S.notch ? '<div class="notch"></div>' : ''}
  <div class="top"><div class="av">${S.initial}</div><div><b>${S.name}</b><span>AI assistant · online</span></div></div>
  <div class="msgs" style="font-size:${S.font}px">${S.msgs.map(([k, t]) => `<p class="${k}">${t}</p>`).join('')}</div>
  <div class="bar"><div>Message</div></div>
</div>` : ''
  const cards = cfg.cards.map(c => { const p = at(c.at); return `<div class="card${c.sm ? ' sm' : ''}" style="left:${p.x + c.dx}px;top:${p.y + c.dy}px">${ICON[c.icon]}<div><b>${c.b}</b><span>${c.s}</span></div></div>` }).join('\n')
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Satoshi;src:url("${url('src/assets/fonts/satoshi/satoshi-500.woff2')}") format("woff2");font-weight:500}
@font-face{font-family:Satoshi;src:url("${url('src/assets/fonts/satoshi/satoshi-700.woff2')}") format("woff2");font-weight:700}
@font-face{font-family:Satoshi;src:url("${url('src/assets/fonts/satoshi/satoshi-900.woff2')}") format("woff2");font-weight:900}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1280px;height:769px;overflow:hidden}
body{position:relative;font-family:Satoshi,sans-serif;color:#161c24;background:#e9edf1}
.bg{position:absolute;inset:-60px;width:calc(100% + 120px);height:calc(100% + 120px);object-fit:cover;filter:blur(40px)}
.scene{position:absolute;top:${P.top}px;left:${P.left}px;height:${P.h}px;width:auto;${fade}}
/* soften the empty left side so the text reads cleanly */
.wash{position:absolute;inset:0;background:linear-gradient(90deg,rgba(240,243,246,.94) 0%,rgba(240,243,246,.8) 32%,rgba(240,243,246,0) 47%)}
/* flat phone UI, mapped onto the phone's display with a perspective transform */
.ui{position:absolute;left:0;top:0;transform-origin:0 0;background:#efeae2;overflow:hidden;display:flex;flex-direction:column;font-weight:500}
.ui .notch{position:absolute;top:0;left:50%;transform:translateX(-50%);width:120px;height:26px;background:#0b0b0c;border-radius:0 0 16px 16px;z-index:2}
.ui .top{background:#f7f7f7;padding:36px 14px 10px;display:flex;align-items:center;gap:9px;border-bottom:1px solid #e2e2e2}
.ui .av{width:34px;height:34px;border-radius:50%;background:#af3622;color:#fff;display:grid;place-items:center;font-weight:700;font-size:15px}
.ui .top b{display:block;font-weight:700;font-size:16px;color:#161c24}
.ui .top span{display:block;font-size:12px;color:#22a35a}
.ui .msgs{flex:1;display:flex;flex-direction:column;gap:10px;padding:16px 12px}
.ui p{max-width:82%;padding:9px 12px;border-radius:14px;line-height:1.28;color:#161c24;box-shadow:0 1px 1px rgba(0,0,0,.08)}
.ui .in{background:#fff;border-top-left-radius:4px}
.ui .out{align-self:flex-end;background:#d9fdd3;border-top-right-radius:4px}
.ui .bar{background:#f7f7f7;padding:10px 12px 26px;border-top:1px solid #e2e2e2}
.ui .bar div{height:34px;border-radius:17px;background:#fff;border:1px solid #e2e2e2;font-size:14px;color:#9aa0a6;padding:8px 14px}
.crm{position:absolute;left:0;top:0;transform-origin:0 0;background:#f6f8fa;display:flex;font-weight:500;color:#161c24;overflow:hidden}
.crm::after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(115deg,rgba(255,255,255,.18) 0%,rgba(255,255,255,0) 38%),linear-gradient(180deg,rgba(0,0,0,0) 70%,rgba(0,0,0,.05) 100%)}
.crm .side{width:120px;background:#fff;border-right:1px solid #e3e8ee;padding:22px 16px;display:flex;flex-direction:column;gap:14px;font-size:17px;color:#6b7280}
.crm .side i{width:34px;height:34px;border-radius:9px;background:#af3622;margin-bottom:10px}
.crm .side .on{color:#af3622;font-weight:700}
.crm .main{flex:1;padding:20px 20px 0}
.crm .hd{display:flex;align-items:baseline;gap:12px;margin-bottom:16px}
.crm .hd b{font-size:26px;font-weight:700}
.crm .hd span{font-size:16px;color:#6b7280}
.crm .hd em{margin-left:auto;font-style:normal;font-weight:700;font-size:15px;color:#fff;background:#af3622;border-radius:8px;padding:7px 12px}
.crm .cols{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.crm .col{background:#eceff3;border-radius:12px;padding:10px;min-height:480px}
.crm h4{font-size:17px;font-weight:700;margin:2px 4px 10px}
.crm h4 small{font-size:14px;color:#6b7280;font-weight:500}
.crm .lc{position:relative;background:#fff;border-radius:10px;padding:10px 12px;margin-bottom:9px;box-shadow:0 1px 2px rgba(0,0,0,.08)}
.crm .lc b{display:block;font-size:17px;font-weight:700}
.crm .lc span{display:block;font-size:13.5px;color:#6b7280;margin-top:3px}
.crm .lc.hot{outline:2.5px solid #af3622}
.crm .lc u{position:absolute;top:-8px;right:8px;text-decoration:none;font-size:11px;font-weight:700;color:#fff;background:#af3622;border-radius:5px;padding:2px 6px}
.card{position:absolute;display:flex;align-items:center;gap:9px;background:#fff;border:1px solid #fff;border-radius:14px;
  min-height:86px;padding:15px 20px 15px 15px;box-shadow:0 14px 30px rgba(22,28,36,.18);transform:translate(-50%,-50%);white-space:nowrap}
.card.sm{min-height:62px;min-width:240px;padding:10px 16px 10px 12px}
.card svg{width:26px;height:26px;flex:none}
.card b{display:block;font-weight:700;font-size:16px}
.card span{display:block;font-weight:500;font-size:12.5px;color:#555b64;margin-top:1px}
.copy{position:absolute;left:58px;top:62px}
.eyebrow{display:inline-flex;align-items:center;gap:10px;font-weight:700;font-size:20px;letter-spacing:.02em;color:#af3622;background:#fff;border:1px solid #e3c9c3;border-radius:999px;padding:9px 18px 9px 14px}
.eyebrow i{width:9px;height:9px;border-radius:50%;background:#af3622}
h1{margin-top:20px;font-weight:900;font-size:74px;line-height:.94;letter-spacing:-.03em;text-transform:uppercase}
h1 em{font-style:normal;color:#af3622}
.benefit{margin-top:18px;font-weight:700;font-size:27px;line-height:1.25;color:#3a414b}
.badges{position:absolute;left:58px;top:430px;display:grid;grid-template-columns:repeat(2,max-content);gap:12px}
.badges div{display:flex;align-items:center;gap:12px;font-weight:700;font-size:22px;background:#fff;border:1px solid #d7e0e9;border-radius:14px;padding:11px 20px 11px 13px;box-shadow:0 8px 20px rgba(22,28,36,.08);width:max-content}
.badges svg{width:26px;height:26px;flex:none}
.own{position:absolute;left:58px;top:576px;display:flex;align-items:center;gap:10px;font-weight:700;font-size:19px;color:#3a414b}
.own svg{width:22px;height:22px;flex:none}
.me{position:absolute;left:58px;bottom:34px;display:flex;align-items:center;gap:14px}
.me img{width:62px;height:62px;border-radius:50%;object-fit:cover;border:3px solid #fff;box-shadow:0 4px 12px rgba(22,28,36,.18)}
.me b{display:block;font-weight:700;font-size:20px}
.me span{display:block;font-weight:500;font-size:16px;color:#555b64;margin-top:2px}
</style></head><body>
<img class="bg" src="${url(cfg.scene)}">
<img class="scene" src="${url(cfg.scene)}">
<div class="wash"></div>
${ui}${crm}
${cards}
<div class="copy">
  <div class="eyebrow"><i></i>${cfg.eyebrow}</div>
  <h1>${cfg.h1}</h1>
  <div class="benefit">${cfg.benefit}</div>
</div>
<div class="badges">${cfg.chips.map(c => `<div>${CHECK}${c}</div>`).join('')}</div>
<div class="own">${KEY}You own every workflow I build. No lock-in.</div>
<div class="me"><img src="${url('docs/fiverr/ramon-face-crop.png')}"><div><b>Ramon Vallejera Jr.</b><span>AI Automation Specialist</span></div></div>
</body></html>`
}

;(async () => {
  const only = process.argv[2]
  const b = await chromium.launch()
  for (const cfg of IMAGES.filter(c => !only || c.out === only)) {
    const tmp = path.join(__dirname, 'out', `fiverr-${cfg.out}.html`); fs.writeFileSync(tmp, page(cfg))
    for (const s of [1, 2]) {
      const p = await b.newPage({ viewport: { width: 1280, height: 769 }, deviceScaleFactor: s })
      await p.goto('file://' + encodeURI(tmp), { waitUntil: 'load' }); await p.evaluate(() => document.fonts.ready) // file:// page so local images and fonts load
      const file = path.join(OUT, s === 1 ? `${cfg.out}.png` : `${cfg.out}@2x.png`)
      await p.screenshot({ path: file }); console.log('wrote', file)
      if (s === 1) { // layout check: text blocks must not run into each other
        const r = await p.evaluate(() => { const q = s => document.querySelector(s).getBoundingClientRect(); const h = q('.copy'), bd = q('.badges'); return { copyRight: Math.round(h.right), copyBottom: Math.round(h.bottom), badgesTop: Math.round(bd.top), badgesRight: Math.round(bd.right), font: document.fonts.check('900 74px Satoshi') } })
        console.log('  layout', JSON.stringify(r))
      }
      await p.close()
    }
  }
  await b.close()
})()
