// Cloudflare Pages Function：主域名人机验证（通过后 10 分钟内免重复验证）
const SITE_KEY = "0x4AAAAAAGtZ1SP4YNfO9JMl";
const COOKIE_NAME = "iamx_hv2";
const COOKIE_VALUE = "7d1f4c9ab6e35a02";
const COOKIE_MAX_AGE = 600; // 验证通过后 10 分钟内免重复验证
const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const CANONICAL = "https://iamx.cc.cd";

export async function onRequest(context) {
  const request = context.request;
  const url = new URL(request.url);

  if (url.hostname.endsWith(".pages.dev")) {
    return Response.redirect(CANONICAL + url.pathname + url.search, 302);
  }

  // 去掉 Cloudflare 验证跳转附带的 ?__cf_chl_... 长参数，让地址栏保持干净
  if (request.method === "GET" || request.method === "HEAD") {
    let dirty = false;
    const clean = new URL(url.href);
    const keys = [];
    clean.searchParams.forEach(function (v, k) { keys.push(k); });
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].indexOf("__cf_chl") === 0) {
        clean.searchParams.delete(keys[i]);
        dirty = true;
      }
    }
    if (dirty) return Response.redirect(clean.href, 302);
  }

  if (request.method === "POST" && url.searchParams.get("__check") === "1") {
    return handleSubmit(context, url);
  }

  if (url.pathname === "/__cm") {
    if (!hasCookie(request)) return jsonRes({ ok: false, err: "gate" }, 403);
    return handleComments(context, request, url);
  }  if (url.pathname === "/__tr") {
    if (!hasCookie(request)) return new Response(JSON.stringify({ ok: false, err: "gate" }), { status: 403, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
    return handleTranslate(request);
  }

  if (!isDocument(request)) {
    if (url.pathname === "/rss.xml" || url.pathname === "/postList.json") return blogResponse(context);
    return context.next();
  }

  if (!hasCookie(request)) return gateResponse(url, 200, "", rayIdOf(request));

  // 无后缀地址 /rss 映射到 rss.xml
  if (url.pathname === "/rss") {
    const rssUrl = new URL(url.href);
    rssUrl.pathname = "/rss.xml";
    return blogResponse(context, new Request(rssUrl.href, request));
  }

  return blogResponse(context);
}

function rayIdOf(request) {
  const raw = request.headers.get("cf-ray") || "";
  return raw.split("-")[0] || "-";
}

function hasCookie(request) {
  if (COOKIE_MAX_AGE <= 0) return false;
  const cookieHeader = request.headers.get("Cookie") || "";
  return cookieHeader.split(";").some(function (part) {
    return part.trim() === COOKIE_NAME + "=" + COOKIE_VALUE;
  });
}

async function handleSubmit(context, url) {
  const request = context.request;
  const secret = context.env.TURNSTILE_SECRET;

  let token = "";
  try {
    const form = await request.formData();
    token = String(form.get("cf-turnstile-response") || "");
  } catch (err) {
    token = "";
  }

  let pass = false;
  if (token && secret) {
    try {
      const result = await verifyToken(secret, token, request.headers.get("CF-Connecting-IP") || "");
      pass = result.ok === true;
    } catch (err) {
      pass = false;
    }
  }

  if (pass) {
    const target = safeNext(url.searchParams.get("next"));
    const headers = { Location: target, "Cache-Control": "no-store" };
    if (COOKIE_MAX_AGE > 0) {
      headers["Set-Cookie"] =
        COOKIE_NAME + "=" + COOKIE_VALUE +
        "; Path=/; Max-Age=" + COOKIE_MAX_AGE +
        "; HttpOnly; Secure; SameSite=Lax";
    }
    return new Response(null, { status: 303, headers });
  }

  return gateResponse(url, 403, "验证未通过，请重新验证。", rayIdOf(request));
}

async function verifyToken(secret, token, ip) {
  const body = new URLSearchParams();
  body.append("secret", secret);
  body.append("response", token);
  if (ip) body.append("remoteip", ip);

  const res = await fetch(VERIFY_URL, { method: "POST", body });
  const data = await res.json();
  return { ok: data.success === true };
}

function safeNext(value) {
  const target = value || "/";
  if (!target.startsWith("/") || target.startsWith("//")) return "/";
  return target;
}

function isDocument(request) {
  const accept = request.headers.get("Accept") || "";
  const dest = request.headers.get("Sec-Fetch-Dest") || "";
  return accept.indexOf("text/html") !== -1 || dest === "document";
}

function jsonRes(obj, status) {
  return new Response(JSON.stringify(obj), { status: status || 200, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}

function cleanPostPath(p) {
  p = String(p || "");
  if (!/^\/post\/[A-Za-z0-9_-]+$/.test(p)) return "";
  return p;
}

async function handleComments(context, request, url) {
  const kv = context.env && context.env.COMMENTS;
  if (!kv) return jsonRes({ ok: false, err: "storage" }, 503);
  const post = cleanPostPath(url.searchParams.get("post") || "");
  if (!post) return jsonRes({ ok: false, err: "bad post" }, 400);
  const key = "cm" + post;
  let list = [];
  try {
    const raw = await kv.get(key);
    if (raw) list = JSON.parse(raw);
  } catch (e) { list = []; }
  if (!Array.isArray(list)) list = [];

  if (request.method === "GET") return jsonRes({ ok: true, list: list.slice(-200) });

  if (request.method === "POST") {
    let body = {};
    try { body = await request.json(); } catch (e) { body = {}; }
    if (body && body.hp) return jsonRes({ ok: true, skipped: true });
    const name = String((body && body.name) || "").replace(/[\r\n\t]/g, " ").trim().slice(0, 24) || "匿名访客";
    const text = String((body && body.text) || "").replace(/\r\n/g, "\n").trim().slice(0, 1000);
    if (!text) return jsonRes({ ok: false, err: "empty" }, 400);
    const now = Date.now();
    const last = list[list.length - 1];
    if (last && last.text === text && last.name === name && now - last.t < 60000) return jsonRes({ ok: false, err: "duplicate" }, 429);
    const item = { id: now.toString(36) + Math.random().toString(36).slice(2, 7), name: name, text: text, t: now };
    list.push(item);
    if (list.length > 200) list = list.slice(-200);
    try { await kv.put(key, JSON.stringify(list)); } catch (e) { return jsonRes({ ok: false, err: "write" }, 500); }
    return jsonRes({ ok: true, item: item, count: list.length });
  }

  return jsonRes({ ok: false, err: "method" }, 405);
}
async function handleTranslate(request) {
  const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
  let text = "";
  try {
    if (request.method === "POST") text = await request.text();
    else text = new URL(request.url).searchParams.get("q") || "";
  } catch (e) { text = ""; }
  text = String(text).slice(0, 4500);
  if (!text.trim()) return new Response(JSON.stringify({ ok: true, t: "" }), { headers });

  // 先走 Google 翻译（由 Cloudflare 边缘节点发起请求）
  try {
    const u = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=" + encodeURIComponent(text);
    const r = await fetch(u, { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36" } });
    if (r.ok) {
      const data = await r.json();
      let out = "";
      if (Array.isArray(data) && Array.isArray(data[0])) {
        for (const seg of data[0]) if (seg && typeof seg[0] === "string") out += seg[0];
      }
      if (out.trim()) return new Response(JSON.stringify({ ok: true, t: out, src: "g" }), { headers });
    }
  } catch (e) {}

  // 备用：MyMemory（单次最长 500 字节）
  try {
    const u2 = "https://api.mymemory.translated.net/get?q=" + encodeURIComponent(text.slice(0, 480)) + "&langpair=zh-CN|en";
    const r2 = await fetch(u2);
    if (r2.ok) {
      const j = await r2.json();
      const t2 = j && j.responseData && j.responseData.translatedText;
      if (t2 && j.responseStatus === 200) return new Response(JSON.stringify({ ok: true, t: t2, src: "m" }), { headers });
    }
  } catch (e) {}
  return new Response(JSON.stringify({ ok: false, err: "translate failed" }), { status: 502, headers });
}
function gateResponse(url, status, message, rayId) {
  const next = url.pathname + url.search;
  const action = escapeHtml(url.pathname) + "?__check=1&next=" + encodeURIComponent(next);
  const tip = message ? '<p class="warn">' + escapeHtml(message) + '</p>' : "";
  const ray = escapeHtml(rayId || "-");

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>请稍候…</title>
<style>
*{box-sizing:border-box}
html,body{min-height:100%}
body{margin:0;background:#1a1208;color:#1c1917;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;-webkit-font-smoothing:antialiased;display:flex;flex-direction:column;min-height:100vh;position:relative;overflow-x:hidden}
.bg{position:fixed;inset:-5%;z-index:-2;background:url('https://cdn.pixabay.com/photo/2018/02/02/17/29/nature-3125912_1280.jpg') center/cover no-repeat;animation:kenburns 32s ease-in-out infinite alternate;will-change:transform;filter:saturate(1.06)}
@keyframes kenburns{from{transform:scale(1.02) translate3d(0,0,0)}to{transform:scale(1.15) translate3d(-1.4%,-1.2%,0)}}
.veil{position:fixed;inset:0;z-index:-1;pointer-events:none;background:radial-gradient(900px 520px at 74% 30%,rgba(255,186,84,.24),rgba(255,186,84,0) 62%),linear-gradient(116deg,rgba(18,10,4,.78) 0%,rgba(26,14,6,.56) 44%,rgba(34,18,8,.3) 100%)}
.dust{position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden}
.dust i{position:absolute;top:100%;border-radius:50%;background:radial-gradient(circle at 35% 35%,#fff7e0 0%,rgba(255,214,130,.75) 40%,rgba(255,214,130,0) 72%);box-shadow:0 0 12px 2px rgba(255,196,92,.75);opacity:0;animation:drift linear infinite;will-change:transform,opacity}
@keyframes drift{0%{transform:translate3d(0,0,0) scale(var(--s,1));opacity:0}12%{opacity:var(--o,.55)}85%{opacity:var(--o,.55)}100%{transform:translate3d(var(--dx,26px),-112vh,0) scale(var(--s,1));opacity:0}}
.glow{position:fixed;border-radius:50%;pointer-events:none;filter:blur(72px);z-index:0;will-change:transform}
.g1{width:640px;height:640px;left:-200px;top:-240px;background:radial-gradient(circle,rgba(255,176,64,.2),rgba(255,176,64,0) 70%);animation:float1 18s ease-in-out infinite alternate}
.g2{width:600px;height:600px;right:-200px;bottom:-240px;background:radial-gradient(circle,rgba(255,120,90,.16),rgba(255,120,90,0) 70%);animation:float2 22s ease-in-out infinite alternate}
.g3{width:420px;height:420px;left:44%;top:10%;background:radial-gradient(circle,rgba(255,210,140,.1),rgba(255,210,140,0) 70%);animation:float1 26s ease-in-out infinite alternate-reverse}
@keyframes float1{from{transform:translate3d(0,0,0) scale(1)}to{transform:translate3d(40px,34px,0) scale(1.08)}}
@keyframes float2{from{transform:translate3d(0,0,0) scale(1)}to{transform:translate3d(-36px,-28px,0) scale(1.06)}}
.wrap{position:relative;z-index:1;width:100%;max-width:1120px;margin:0 auto;padding:0 28px}
main{flex:1;display:flex;align-items:center;justify-content:center;padding:7vh 0 8vh}
.card{position:relative;width:100%;max-width:580px;padding:44px 46px 40px;border-radius:2px;background:linear-gradient(165deg,rgba(255,255,255,.93),rgba(255,246,232,.86));-webkit-backdrop-filter:blur(20px) saturate(1.25);backdrop-filter:blur(20px) saturate(1.25);border:1px solid rgba(255,255,255,.9);box-shadow:0 32px 80px rgba(15,8,0,.5),0 4px 14px rgba(15,8,0,.2),inset 0 1px 0 rgba(255,255,255,.9);overflow:hidden}
.card::after{content:'';position:absolute;width:360px;height:360px;right:-150px;top:-170px;border-radius:50%;background:radial-gradient(circle,rgba(251,146,60,.28),rgba(251,146,60,0) 68%);pointer-events:none;animation:pulse 6s ease-in-out infinite alternate}
@keyframes pulse{from{transform:scale(.92);opacity:.6}to{transform:scale(1.1);opacity:1}}
@keyframes shine{to{background-position:300% 0}}
.col{min-width:0}
h1{margin:0 0 12px;font-size:clamp(32px,3.8vw,46px);line-height:1.15;font-weight:800;letter-spacing:-.6px;background:linear-gradient(100deg,#92400e,#c2410c 28%,#be185d 55%,#7c3aed 78%,#92400e);background-size:260% 100%;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:#92400e;animation:shine 9s linear infinite}
h2{margin:0 0 14px;font-size:clamp(20px,2vw,25px);line-height:1.3;font-weight:700;color:#1c1917}
.lead{margin:0;font-size:15.5px;line-height:1.85;color:#44403c;max-width:640px}
.warn{margin:10px 0 0;font-size:13.5px;color:#c2410c}
#stage{margin-top:26px;min-height:74px;display:flex;align-items:flex-start}
#f{display:flex;flex-direction:column;align-items:flex-start;padding:7px;border-radius:2px;background:#ffffff;box-shadow:0 10px 26px rgba(146,64,14,.16);border:1px solid rgba(245,158,11,.28)}
#cf-widget{position:relative;display:flex;align-items:center;justify-content:center;min-height:66px;animation:pop .55s cubic-bezier(.2,.8,.2,1) both;animation-delay:.5s}
@keyframes pop{from{opacity:0;transform:translateY(6px) scale(.985)}to{opacity:1;transform:none}}
.hint{position:absolute;left:0;top:0;height:65px;width:300px;display:flex;align-items:center;gap:8px;font-size:13px;color:#6b7280;pointer-events:none;z-index:0}
.sp{width:14px;height:14px;border-radius:50%;border:2px solid #f3e8d8;border-top-color:#f59e0b;animation:spin .8s linear infinite;flex:none}
@keyframes spin{to{transform:rotate(360deg)}}
.retry{margin-top:8px;padding:7px 15px;border:1px solid #e3e5e8;border-radius:2px;background:#fff;color:#3a3d44;font-size:12.5px;cursor:pointer;pointer-events:auto}
.retry:hover{background:#f6f7f9}
.done{display:flex;align-items:center;gap:12px;font-size:15px;color:#3f4550;animation:pop .35s ease both}
.ring{width:24px;height:24px;border-radius:50%;border:2.4px solid #f3e8d8;border-top-color:#f59e0b;animation:spin .8s linear infinite;flex:none}
.note{margin:16px 0 0;font-size:12.5px;color:#8a7f73;display:flex;align-items:center;gap:7px}
.note::before{content:'';width:5px;height:5px;border-radius:50%;background:#f59e0b;box-shadow:0 0 8px rgba(245,158,11,.8);flex:none}
.footwrap{padding-bottom:30px}
.line{height:1px;background:linear-gradient(90deg,rgba(255,255,255,0),rgba(255,232,190,.5),rgba(255,255,255,0));margin-bottom:16px;transform-origin:center;animation:grow .9s cubic-bezier(.2,.8,.2,1) both}
@keyframes grow{from{transform:scaleX(0);opacity:0}to{transform:scaleX(1);opacity:1}}
.footwrap p{margin:0;text-align:center;font-size:13px;line-height:1.95;color:rgba(255,242,226,.9);text-shadow:0 1px 6px rgba(0,0,0,.55)}
.footwrap a{color:rgba(255,242,226,.92);text-decoration:underline;text-underline-offset:2px}
.footwrap a:hover{color:#fff}
.sep{margin:0 6px;color:rgba(255,242,226,.55)}
.fade{animation:rise .6s cubic-bezier(.2,.8,.2,1) both}
.d1{animation-delay:.05s}
.d2{animation-delay:.13s}
.d3{animation-delay:.21s}
.d4{animation-delay:.3s}
.d5{animation-delay:.42s}
.d6{animation-delay:.54s}
@keyframes rise{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:translateY(0)}}
@media (max-width:640px){main{padding:5vh 0 7vh}.wrap{padding:0 18px}.card{padding:34px 24px 32px;border-radius:2px}h1{letter-spacing:-.3px}.hint{width:100%}}
@media (prefers-reduced-motion:reduce){.fade,.done,.line,.glow,#cf-widget,.bg,.card::after,.dust i,h1{animation:none!important}}
</style>
${CLEAN_SCRIPT}
</head>
<body>
<div class="bg" aria-hidden="true"></div>
<div class="veil" aria-hidden="true"></div>
<div class="glow g1"></div>
<div class="glow g2"></div>
<div class="glow g3"></div>
<div class="dust" id="dust" aria-hidden="true"></div>
<main class="wrap">
  <section class="card fade d1">
    <div class="col">
    
    <h1 class="fade d1">Iamx的博客</h1>
    <h2 class="fade d2">正在进行安全验证</h2>
    <p class="lead fade d3">本网站使用安全服务防护恶意自动程序。在验证您不是自动程序期间，将显示此页面。</p>
    ${tip}
    <div id="stage" class="fade d4">
      <form method="POST" action="${action}" id="f">
        <div id="cf-widget">
          <div class="hint" id="hint"><span class="sp"></span>正在验证…</div>
          <div id="w"></div>
        </div>
      </form>
    </div>
    <p class="note fade d5">验证通过后 10 分钟内无需重复验证</p>
    </div>
  </section>
</main>
<footer class="wrap footwrap fade d5">
  <div class="line"></div>
  <p>Ray ID: ${ray}</p>
  <p>由 <a href="https://www.cloudflare.com/?utm_source=challenge&amp;utm_campaign=m" target="_blank" rel="noopener">Cloudflare</a> 提供的性能和安全服务<span class="sep">|</span><a href="https://www.cloudflare.com/zh-cn/privacypolicy/" target="_blank" rel="noopener">隐私</a></p>
</footer>
<script>
(function(){
  var form=document.getElementById('f');
  var box=document.getElementById('w');
  var hint=document.getElementById('hint');
  var stage=document.getElementById('stage');
  var loaded=false;
  var submitted=false;
  var hintOff=false;
  var dust=document.getElementById('dust');
  if(dust){
    for(var di=0;di<18;di++){
      var dd=document.createElement('i');
      var dw=(5+Math.random()*7).toFixed(1);
      dd.style.left=(Math.random()*100).toFixed(2)+'%';
      dd.style.width=dw+'px';
      dd.style.height=dw+'px';
      var dx=(Math.random()*120-60).toFixed(0)+'px';
      dd.style.setProperty('--dx',dx);
      var ds=(0.4+Math.random()*0.9).toFixed(2);
      dd.style.setProperty('--s',ds);
      var doo=(0.3+Math.random()*0.45).toFixed(2);
      dd.style.setProperty('--o',doo);
      var ddur=(12+Math.random()*16).toFixed(1)+'s';
      dd.style.animationDuration=ddur;
      var ddel=(-Math.random()*24).toFixed(1)+'s';
      dd.style.animationDelay=ddel;
      dust.appendChild(dd);
    }
  }

  function hideHint(){
    if(hintOff||!hint) return;
    hintOff=true;
    hint.style.display='none';
  }

  function successText(t){
    if(submitted) return;
    submitted=true;
    hideHint();
    var input=form.querySelector('[name="cf-turnstile-response"]');
    if(!input){input=document.createElement('input');input.type='hidden';input.name='cf-turnstile-response';form.appendChild(input);}
    input.value=t||'';
    var done=document.createElement('div');
    done.className='done';
    done.innerHTML='<span class="ring"></span><span>验证成功。正在等待 Iamx的博客 响应.</span>';
    stage.appendChild(done);
    form.style.display='none';
    setTimeout(function(){ form.submit(); },520);
  }

  function fail(){
    if(submitted) return;
    box.innerHTML='';
    hint.style.display='flex';
    hintOff=false;
    hint.innerHTML='<span>验证组件加载失败</span><button type="button" class="retry" id="retry">刷新重试</button>';
    var r=document.getElementById('retry');
    if(r){r.addEventListener('click',function(){location.reload();});}
  }

  function watch(){
    var waited=0;
    var iv=setInterval(function(){
      waited+=100;
      var node=box.querySelector('iframe');
      if(node && (node.offsetHeight>0||node.clientHeight>0)){ hideHint(); clearInterval(iv); return; }
      if(box.childElementCount>0 && box.textContent.trim().length===0){ hideHint(); clearInterval(iv); return; }
      if(waited>6000){ clearInterval(iv); }
    },100);
  }

  var s=document.createElement('script');
  s.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  s.async=true;
  s.onload=function(){
    try{
      loaded=true;
      turnstile.render(box,{
        sitekey:'${SITE_KEY}',
        theme:'light',
        language:'zh-cn',
        callback:function(token){ successText(token); },
        'error-callback':function(){fail();}
      });
      watch();
    }catch(e){fail();}
  };
  s.onerror=function(){fail();};
  document.head.appendChild(s);

  setTimeout(function(){ if(!loaded){fail();} },12000);
})();
</script>
</body>
</html>`;

  return new Response(html, {
    status: status,
    headers: {
      "Content-Type": "text/html; charset=UTF-8",
      "Cache-Control": "no-store",
    },
  });
}

const CLEAN_SCRIPT = '<script>(function(){try{var u=new URL(location.href);var k=[];u.searchParams.forEach(function(v,n){if(n.indexOf("__cf_chl")===0)k.push(n);});if(k.length){k.forEach(function(n){u.searchParams.delete(n);});history.replaceState(null,"",u.pathname+u.search+u.hash);}}catch(e){}})();</script>';

const BG_IMG = "https://cdn.pixabay.com/photo/2018/02/02/17/29/nature-3125912_1280.jpg";

const HOME_SKIN = `
html{background:#1a1207 url("${BG_IMG}") center/cover fixed no-repeat!important;min-height:100%}
body{background:transparent!important;color:#fff!important}
body>div[style*="text-align"]{color:rgba(255,246,232,.92)!important;text-shadow:0 1px 6px rgba(0,0,0,.45)}
#header{border-bottom-color:rgba(255,255,255,.32)!important}
#header .title-left a{color:#fff!important;text-shadow:0 2px 12px rgba(0,0,0,.5)}
#header .btn,#header a.btn{color:#fff!important}
#content>div:first-child{color:#fff!important;text-shadow:0 1px 8px rgba(0,0,0,.5);font-weight:500}
nav.SideNav{background:#fff!important;border:1px solid rgba(255,255,255,.6)!important;border-radius:16px!important;box-shadow:0 22px 60px rgba(0,0,0,.42)!important;overflow:hidden}
nav.SideNav .SideNav-item{background:#fff!important;color:#1f2328!important}
nav.SideNav .SideNav-item:hover{background:#f6f8fa!important}
#footer{color:rgba(255,246,232,.9)!important;text-shadow:0 1px 6px rgba(0,0,0,.5)}
#footer a{color:#fff!important}
@media (prefers-color-scheme: dark){html{background-color:#1a1207!important}body{background:transparent!important;color:#fff!important}}
`;

const POST_SKIN = `
html{background:linear-gradient(180deg,rgba(255,255,255,.86) 0%,rgba(255,255,255,.7) 38%,rgba(255,255,255,.8) 100%),url("${BG_IMG}") center/cover fixed no-repeat #1a1207!important;min-height:100%}
body{background:transparent!important}
#header{border-bottom-color:rgba(31,35,40,.18)!important}
#header .postTitle{color:#1f2328!important;text-shadow:0 1px 0 rgba(255,255,255,.65)}
#header .btn{color:#1f2328!important}

#postBody{color:#1f2328!important;border-bottom-color:rgba(31,35,40,.15)!important;--color-fg-default:#1f2328;--color-fg-muted:#59636e;--color-border-default:rgba(31,35,40,.15);--color-canvas-default:transparent}
#footer{color:#333a42!important;text-shadow:0 1px 0 rgba(255,255,255,.6)}
#footer a{color:#1f2a37!important}
@media (prefers-color-scheme: dark){html{background-color:#1a1207!important}body{background:transparent!important}}
`;
const POST_TOC_CSS = `
.iamx-toc{position:fixed;top:0;right:0;bottom:0;width:min(78vw,320px);height:100%;overflow-y:auto;-webkit-overflow-scrolling:touch;background:rgba(255,255,255,.96);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);border-left:1px solid rgba(31,35,40,.1);border-radius:16px 0 0 16px;padding:16px 12px 24px;box-shadow:-12px 0 40px rgba(0,0,0,.25);z-index:100003;transform:translateX(105%);visibility:hidden;transition:transform .28s cubic-bezier(.2,.7,.3,1),visibility .28s}
.iamx-toc.open{transform:translateX(0);visibility:visible}
.iamx-toc-title{font-weight:700;color:#1f2328;font-size:14px;padding:2px 8px 10px;margin-bottom:6px;border-bottom:1px solid rgba(31,35,40,.12);letter-spacing:.5px}
.iamx-toc-link{display:block;color:#2b3138;text-decoration:none;padding:6px 8px;border-radius:8px;line-height:1.45;font-size:13.5px;transition:background-color .18s ease,color .18s ease}
.iamx-toc-link:hover{background:rgba(31,35,40,.07);color:#0b0d10}
.iamx-toc-link.active{background:linear-gradient(90deg,rgba(245,158,11,.22),rgba(245,158,11,.06));color:#b45309;font-weight:700;box-shadow:inset 3px 0 0 #f59e0b}
.iamx-toc-l2{font-weight:600}
.iamx-toc-l4,.iamx-toc-l5,.iamx-toc-l6{color:#5b636d;font-size:12.5px}
.iamx-toc-top{display:block;text-align:center;margin-top:8px;padding:8px;border-top:1px solid rgba(31,35,40,.12);color:#2b3138;text-decoration:none;font-weight:600;font-size:13px;border-radius:8px}
.iamx-toc-top:hover{background:rgba(31,35,40,.07)}
.iamx-toc-mask{position:fixed;inset:0;background:rgba(10,12,16,.42);z-index:100002;opacity:0;pointer-events:none;transition:opacity .25s ease}
.iamx-toc-mask.open{opacity:1;pointer-events:auto}
.iamx-toc-btn{display:flex;align-items:center;gap:5px;position:fixed;left:16px;bottom:20px;z-index:100001;padding:9px 15px;border:1px solid rgba(255,255,255,.75);border-radius:999px;background:rgba(255,255,255,.86);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);color:#1f2328;font-size:13.5px;font-weight:600;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.22);-webkit-tap-highlight-color:transparent;user-select:none;font-family:inherit;white-space:nowrap}
.iamx-toc-btn:active{transform:scale(.96)}
.iamx-toc-open,.iamx-toc-open body{overflow:hidden}
`;

const POST_TOC_SCRIPT = `
<script>
(function () {
  function build() {
    var content = document.getElementById("content");
    if (!content) return;
    if (document.getElementById("iamx-toc")) return;
    var body = content.querySelector(".markdown-body") || content;
    var hs = body.querySelectorAll("h1,h2,h3,h4,h5,h6");
    if (!hs.length) return;
    var panel = document.createElement("nav");
    panel.className = "iamx-toc"; panel.id = "iamx-toc"; panel.setAttribute("aria-label", "文章目录");
    var title = document.createElement("div");
    title.className = "iamx-toc-title"; title.textContent = "文章目录";
    panel.appendChild(title);
    var headEls = [], linkEls = [];
    for (var i = 0; i < hs.length; i++) {
      var h = hs[i];
      headEls.push(h);
      if (!h.id) h.id = (h.textContent || "").trim().replace(/ +/g, "-").toLowerCase();
      var a = document.createElement("a");
      a.href = "#" + h.id; a.textContent = h.textContent; a.className = "iamx-toc-link iamx-toc-l" + h.tagName.charAt(1);
      a.style.paddingLeft = (((parseInt(h.tagName.charAt(1), 10) - 1) * 10) + 8) + "px";
      a.addEventListener("click", function () { close(); });
      panel.appendChild(a);
      linkEls.push(a);
    }
    var top = document.createElement("a");
    top.href = "#"; top.className = "iamx-toc-top"; top.textContent = "↑ 回到顶部";
    top.addEventListener("click", function (e) { e.preventDefault(); close(); window.scrollTo({ top: 0, behavior: "smooth" }); });
    panel.appendChild(top);
    var mask = document.createElement("div"); mask.className = "iamx-toc-mask";
    var btn = document.createElement("button"); btn.type = "button"; btn.className = "iamx-toc-btn"; btn.setAttribute("aria-label", "文章目录"); btn.textContent = "☰ 目录";
    document.body.appendChild(mask); document.body.appendChild(panel); document.body.appendChild(btn);
    function open() { panel.classList.add("open"); mask.classList.add("open"); btn.textContent = "✕ 关闭"; document.documentElement.classList.add("iamx-toc-open"); if (activeIdx >= 0 && linkEls[activeIdx]) { var ae = linkEls[activeIdx]; var at = ae.offsetTop; if (at < panel.scrollTop || at > panel.scrollTop + panel.clientHeight - 90) panel.scrollTop = Math.max(0, at - 90); } }
    function close() { panel.classList.remove("open"); mask.classList.remove("open"); btn.textContent = "☰ 目录"; document.documentElement.classList.remove("iamx-toc-open"); }
    btn.addEventListener("click", function () { if (panel.classList.contains("open")) close(); else open(); });
    mask.addEventListener("click", close);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
    var activeIdx = -1;
    function spy() {
      var y = window.scrollY + 150;
      var cur = 0;
      for (var k = 0; k < headEls.length; k++) {
        if (headEls[k].getBoundingClientRect().top + window.scrollY <= y) cur = k;
      }
      if (cur === activeIdx) return;
      if (activeIdx >= 0 && linkEls[activeIdx]) linkEls[activeIdx].classList.remove("active");
      activeIdx = cur;
      if (linkEls[cur]) linkEls[cur].classList.add("active");
    }
    var spyTick = false;
    window.addEventListener("scroll", function () { if (!spyTick) { spyTick = true; requestAnimationFrame(function () { spyTick = false; spy(); }); } }, { passive: true });
    spy();
    window.addEventListener("resize", function () { if (window.innerWidth >= 1400) close(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build); else build();
})();
</script>
`;

const FX_CSS = `
#iamx-fx{position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:-1;pointer-events:none;display:block}
#iamx-cursor{position:fixed;left:0;top:0;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;border:1.5px solid rgba(240,165,70,.85);box-shadow:0 0 14px rgba(255,190,90,.55),inset 0 0 6px rgba(255,205,120,.35);pointer-events:none;z-index:99998;opacity:0;transition:width .18s ease,height .18s ease,margin .18s ease,border-color .18s ease,opacity .25s ease;will-change:transform}
#iamx-cursor.on{opacity:1}
#iamx-cursor.hot{width:38px;height:38px;margin:-19px 0 0 -19px;border-color:rgba(240,140,50,.95);background:rgba(255,200,110,.12)}
@media (hover:none),(pointer:coarse){#iamx-cursor{display:none}}
html.iamx-js .iamx-reveal{opacity:0;transform:translate3d(0,18px,0);transition:opacity .65s cubic-bezier(.2,.7,.3,1),transform .65s cubic-bezier(.2,.7,.3,1);transition-delay:var(--iamx-d,0ms)}
html.iamx-js .iamx-reveal.iamx-in{opacity:1;transform:none}
.iamx-tilt{transform-style:preserve-3d;transition:transform .22s cubic-bezier(.2,.7,.3,1),box-shadow .22s ease}
.iamx-tilt.iamx-tilting{transition:transform .06s linear,box-shadow .22s ease;box-shadow:0 16px 34px rgba(0,0,0,.2)!important}
a.SideNav-item.iamx-tilt{border-radius:12px}
#header .title-left a.blogTitle{display:inline-block;text-shadow:0 1px 0 rgba(0,0,0,.28),0 2px 0 rgba(0,0,0,.22),0 3px 0 rgba(0,0,0,.16),0 4px 0 rgba(0,0,0,.1),0 10px 22px rgba(0,0,0,.5)!important;animation:iamx-float 5.5s ease-in-out infinite}
@keyframes iamx-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}
#header h1.postTitle{text-shadow:0 1px 0 rgba(255,255,255,.85),0 2px 0 rgba(255,255,255,.55),0 3px 0 rgba(255,255,255,.3),0 8px 18px rgba(0,0,0,.22)!important;letter-spacing:.3px}
.iamx-type::after{content:"▍";margin-left:2px;font-weight:400;opacity:.9;animation:iamx-blink 1s steps(1) infinite}
@keyframes iamx-blink{0%,49%{opacity:.9}50%,100%{opacity:0}}
.markdown-body img{transition:transform .3s cubic-bezier(.2,.7,.3,1),box-shadow .3s ease;border-radius:8px}
.markdown-body img:hover{transform:translateY(-3px) scale(1.015);box-shadow:0 14px 30px rgba(0,0,0,.22)}
html.iamx-js .iamx-reveal.iamx-in.iamx-tilt{transition:transform .22s cubic-bezier(.2,.7,.3,1),box-shadow .22s ease}
html.iamx-js .iamx-reveal.iamx-in.iamx-tilt.iamx-tilting{transition:transform .06s linear,box-shadow .22s ease}
@media (prefers-reduced-motion:reduce){html.iamx-js .iamx-reveal{opacity:1!important;transform:none!important}#iamx-cursor,#iamx-fx{display:none!important}#header .title-left a.blogTitle{animation:none!important}}
#iamx-page-mask{position:fixed;inset:0;z-index:2147483000;background:radial-gradient(circle at 50% 40%,rgba(255,240,214,.97),rgba(255,214,160,.97));opacity:0;pointer-events:none;transition:opacity .26s ease}
#iamx-page-mask.on{opacity:1;pointer-events:auto}
@keyframes iamx-pagein{from{opacity:0}to{opacity:1}}
@keyframes iamx-rise{from{opacity:0;transform:translate3d(0,16px,0)}to{opacity:1;transform:none}}
body{animation:iamx-pagein .35s ease}
#header{animation:iamx-rise .55s cubic-bezier(.2,.7,.3,1)}
#content{animation:iamx-rise .6s .07s cubic-bezier(.2,.7,.3,1)}
#footer{animation:iamx-rise .6s .12s cubic-bezier(.2,.7,.3,1)}
#iamx-top{position:fixed;left:16px;bottom:70px;z-index:100001;width:38px;height:38px;padding:0;border-radius:50%;border:1px solid rgba(255,255,255,.65);background:linear-gradient(135deg,#ffb347,#f97316);color:#fff;font-size:17px;font-weight:800;line-height:1;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 8px 20px rgba(249,115,22,.35);opacity:0;transform:translateY(10px) scale(.9);pointer-events:none;transition:opacity .25s ease,transform .25s cubic-bezier(.2,.7,.3,1),box-shadow .2s ease;-webkit-tap-highlight-color:transparent}
#iamx-top.show{opacity:1;transform:none;pointer-events:auto}
#iamx-top:hover{box-shadow:0 11px 24px rgba(249,115,22,.48)}
#iamx-top:active{transform:scale(.94)}
nav.SideNav a.SideNav-item{flex-wrap:wrap;row-gap:2px}
nav.SideNav a.SideNav-item:hover{box-shadow:0 10px 24px rgba(0,0,0,.13)!important}
nav.SideNav a.SideNav-item .listTitle{font-weight:600}
.iamx-excerpt{flex:0 0 100%;width:100%;display:flex;align-items:center;gap:8px;margin-top:4px;padding-left:32px;box-sizing:border-box;font-size:12.5px;line-height:1.5;color:#6b6359;min-width:0}
.iamx-ex{flex:1 1 auto;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.iamx-rt{flex:0 0 auto;padding:1px 8px;border-radius:999px;background:rgba(245,158,11,.16);color:#b45309;font-size:11.5px;font-weight:600;white-space:nowrap}
@media (max-width:600px){.iamx-excerpt{padding-left:0}.iamx-ex{display:none}}
@media (prefers-reduced-motion:reduce){#iamx-page-mask{display:none!important}}`;

const FX_SCRIPT = `
<script>
(function () {
  function boot() {
    var reduce = false;
    try { reduce = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) {}
    var fine = false;
    try { fine = !!(window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches); } catch (e) {}

    // 1) 光影粒子画布 + 点击爆裂 + 鼠标火花
    (function () {
      if (reduce) return;
      var cv = document.createElement("canvas");
      cv.id = "iamx-fx";
      document.body.appendChild(cv);
      var ctx = cv.getContext("2d");
      if (!ctx) return;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var W = 0, H = 0;
      var parts = [], sparks = [];
      var mouse = { x: -9999, y: -9999, active: false };
      function resize() {
        W = window.innerWidth; H = window.innerHeight;
        cv.width = Math.floor(W * dpr); cv.height = Math.floor(H * dpr);
        cv.style.width = W + "px"; cv.style.height = H + "px";
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      resize();
      window.addEventListener("resize", resize);
      function makeParticle(init) {
        var big = Math.random() < 0.16;
        return {
          x: Math.random() * W,
          y: init ? Math.random() * H : H + 12,
          r: big ? (2.6 + Math.random() * 2.8) : (0.7 + Math.random() * 1.5),
          a: big ? 0.16 + Math.random() * 0.2 : 0.35 + Math.random() * 0.45,
          vy: -(0.12 + Math.random() * 0.42) * (big ? 0.55 : 1),
          sway: 0.4 + Math.random() * 1.1,
          ph: Math.random() * 6.28,
          sp: 0.004 + Math.random() * 0.012,
          big: big
        };
      }
      var count = Math.max(26, Math.min(64, Math.floor(W * H / 26000)));
      for (var i = 0; i < count; i++) parts.push(makeParticle(true));
      function spawnSparks(x, y, n, power) {
        for (var k = 0; k < n; k++) {
          var ang = Math.random() * 6.283, sp = (0.6 + Math.random() * 2.4) * power;
          sparks.push({ x: x, y: y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 0.6 * power, life: 1, decay: 0.016 + Math.random() * 0.02, r: 1 + Math.random() * 2.2 });
        }
        if (sparks.length > 260) sparks.splice(0, sparks.length - 260);
      }
      function frame() {
        ctx.clearRect(0, 0, W, H);
        if (mouse.active) {
          for (var k = 0; k < parts.length; k++) {
            var p = parts[k];
            if (!p.big) continue;
            var dx = p.x - mouse.x, dy = p.y - mouse.y, d2 = dx * dx + dy * dy;
            if (d2 < 19600) {
              var al = (1 - Math.sqrt(d2) / 140) * 0.35;
              ctx.strokeStyle = "rgba(255,206,120," + al.toFixed(3) + ")";
              ctx.lineWidth = 1;
              ctx.beginPath(); ctx.moveTo(mouse.x, mouse.y); ctx.lineTo(p.x, p.y); ctx.stroke();
            }
          }
        }
        for (var j = 0; j < parts.length; j++) {
          var q = parts[j];
          q.ph += q.sp; q.y += q.vy; q.x += Math.sin(q.ph) * q.sway * 0.22;
          if (q.y < -20 || q.x < -30 || q.x > W + 30) { parts[j] = makeParticle(false); continue; }
          var tw = 0.62 + 0.38 * Math.sin(q.ph * 1.7);
          var grd = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, q.r * 4.2);
          grd.addColorStop(0, "rgba(255,236,190," + (q.a * tw).toFixed(3) + ")");
          grd.addColorStop(0.45, "rgba(255,196,96," + (q.a * tw * 0.5).toFixed(3) + ")");
          grd.addColorStop(1, "rgba(255,180,70,0)");
          ctx.fillStyle = grd;
          ctx.beginPath(); ctx.arc(q.x, q.y, q.r * 4.2, 0, 6.283); ctx.fill();
          if (!q.big) {
            ctx.fillStyle = "rgba(255,244,214," + Math.min(1, q.a * tw * 1.4).toFixed(3) + ")";
            ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, 6.283); ctx.fill();
          }
        }
        for (var m = sparks.length - 1; m >= 0; m--) {
          var s = sparks[m];
          s.x += s.vx; s.y += s.vy; s.vy += 0.035; s.vx *= 0.985; s.vy *= 0.985; s.life -= s.decay;
          if (s.life <= 0) { sparks.splice(m, 1); continue; }
          ctx.fillStyle = "rgba(255," + (210 + Math.floor(30 * s.life)) + ",140," + (s.life * 0.9).toFixed(3) + ")";
          ctx.beginPath(); ctx.arc(s.x, s.y, s.r * s.life + 0.3, 0, 6.283); ctx.fill();
        }
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
      var lastSx = -999, lastSy = -999;
      window.addEventListener("pointermove", function (e) {
        mouse.x = e.clientX; mouse.y = e.clientY; mouse.active = true;
        if (e.pointerType === "mouse") {
          var ddx = e.clientX - lastSx, ddy = e.clientY - lastSy;
          if (ddx * ddx + ddy * ddy > 900) {
            lastSx = e.clientX; lastSy = e.clientY;
            sparks.push({ x: e.clientX + (Math.random() * 10 - 5), y: e.clientY + (Math.random() * 10 - 5), vx: (Math.random() - 0.5) * 0.5, vy: -0.2 - Math.random() * 0.5, life: 1, decay: 0.028, r: 0.8 + Math.random() * 1.6 });
          }
        }
      }, { passive: true });
      window.addEventListener("pointerdown", function (e) { spawnSparks(e.clientX, e.clientY, 14, 1); }, { passive: true });
      document.addEventListener("mouseleave", function () { mouse.active = false; });
    })();

    // 2) 鼠标跟随光环球
    (function () {
      if (reduce || !fine) return;
      var cur = document.createElement("div");
      cur.id = "iamx-cursor";
      document.body.appendChild(cur);
      var tx = -100, ty = -100, cx = -100, cy = -100, shown = false;
      window.addEventListener("pointermove", function (e) {
        tx = e.clientX; ty = e.clientY;
        if (!shown) { shown = true; cx = tx; cy = ty; cur.classList.add("on"); }
      }, { passive: true });
      window.addEventListener("pointerdown", function () { cur.classList.add("hot"); }, { passive: true });
      window.addEventListener("pointerup", function () { cur.classList.remove("hot"); }, { passive: true });
      document.addEventListener("mouseover", function (e) {
        var el = e.target;
        var hot = el && el.closest && el.closest("a,button,.SideNav-item,.Label,input,textarea,select");
        cur.classList.toggle("hot", !!hot);
      }, true);
      function loop() {
        cx += (tx - cx) * 0.22; cy += (ty - cy) * 0.22;
        cur.style.transform = "translate3d(" + cx.toFixed(1) + "px," + cy.toFixed(1) + "px,0)";
        requestAnimationFrame(loop);
      }
      requestAnimationFrame(loop);
    })();

    // 3) 主页标语打字机
    (function () {
      if (reduce) return;
      var tag = document.querySelector("#content > div[style*='margin-bottom']");
      if (!tag) return;
      var full = (tag.textContent || "").trim();
      if (!full || full.length > 80) return;
      tag.classList.add("iamx-type");
      var i = 0, del = false;
      tag.textContent = "";
      function step() {
        if (!del) {
          i++; tag.textContent = full.slice(0, i);
          if (i >= full.length) { del = true; return setTimeout(step, 2600); }
          return setTimeout(step, 110);
        }
        i--; tag.textContent = full.slice(0, i);
        if (i <= 0) { del = false; return setTimeout(step, 500); }
        return setTimeout(step, 45);
      }
      setTimeout(step, 500);
    })();

    // 4) 滚动渐入
    (function () {
      if (reduce || !("IntersectionObserver" in window)) return;
      document.documentElement.classList.add("iamx-js");
      var io = new IntersectionObserver(function (ents) {
        ents.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add("iamx-in"); io.unobserve(en.target); } });
      }, { rootMargin: "0px 0px -8% 0px", threshold: 0.05 });
      var items = [];
      document.querySelectorAll("#postBody > *").forEach(function (el) { items.push(el); });
      document.querySelectorAll("nav.SideNav .SideNav-item").forEach(function (el) { items.push(el); });
      items.forEach(function (el, idx) {
        el.classList.add("iamx-reveal");
        el.style.setProperty("--iamx-d", (Math.min(idx % 12, 10) * 45) + "ms");
        io.observe(el);
      });
      setTimeout(function () { items.forEach(function (el) { el.classList.add("iamx-in"); }); }, 2600);
    })();

    // 5) 主页列表卡片 3D 倾斜
    (function () {
      if (reduce || !fine) return;
      document.querySelectorAll("nav.SideNav .SideNav-item").forEach(function (card) {
        card.classList.add("iamx-tilt");
        card.addEventListener("mousemove", function (e) {
          var r = card.getBoundingClientRect();
          var px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
          card.classList.add("iamx-tilting");
          card.style.transform = "perspective(800px) rotateY(" + (px * 7).toFixed(2) + "deg) rotateX(" + (-py * 6).toFixed(2) + "deg) translateY(-2px) scale(1.012)";
        });
        card.addEventListener("mouseleave", function () { card.classList.remove("iamx-tilting"); card.style.transform = ""; });
      });
    })();
    // 6) 站内链接页面切换过渡
    (function () {
      var mask = null;
      function getMask() {
        if (!mask) { mask = document.createElement("div"); mask.id = "iamx-page-mask"; document.body.appendChild(mask); }
        return mask;
      }
      document.addEventListener("click", function (e) {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        var a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
        if (!a) return;
        if (a.target && a.target !== "_self") return;
        if (a.hasAttribute("download")) return;
        var href = a.getAttribute("href") || "";
        if (!href || href.charAt(0) === "#" || href.indexOf("javascript:") === 0 || href.indexOf("mailto:") === 0) return;
        var u; try { u = new URL(a.href, location.href); } catch (err) { return; }
        if (u.origin !== location.origin) return;
        if (u.pathname === location.pathname && u.search === location.search) return;
        e.preventDefault();
        getMask().classList.add("on");
        setTimeout(function () { location.href = u.href; }, 260);
      });
      window.addEventListener("pageshow", function () { if (mask) mask.classList.remove("on"); });
    })();

    // 7) 回到顶部按钮
    (function () {
      var btn = document.createElement("button");
      btn.type = "button"; btn.id = "iamx-top"; btn.setAttribute("aria-label", "回到顶部"); btn.title = "回到顶部"; btn.textContent = "↑";
      document.body.appendChild(btn);
      var ticking = false;
      function upd() { ticking = false; if (window.scrollY > 360) btn.classList.add("show"); else btn.classList.remove("show"); }
      window.addEventListener("scroll", function () { if (!ticking) { ticking = true; requestAnimationFrame(upd); } }, { passive: true });
      upd();
      btn.addEventListener("click", function () { window.scrollTo({ top: 0, behavior: "smooth" }); });
    })();

    // 8) 首页帖子卡片：首段摘要 + 预计阅读时长（本地缓存，后台逐篇解析）
    (function () {
      var cards = document.querySelectorAll("nav.SideNav a.SideNav-item");
      if (!cards.length) return;
      var cache = {};
      try { cache = JSON.parse(localStorage.getItem("iamx_meta_v1") || "{}") || {}; } catch (e) { cache = {}; }
      var dirty = false;
      function save() { if (dirty) { try { localStorage.setItem("iamx_meta_v1", JSON.stringify(cache)); dirty = false; } catch (e) {} } }
      function render(card, meta) {
        if (!meta || card.querySelector(".iamx-excerpt")) return;
        var ex = document.createElement("div");
        ex.className = "iamx-excerpt";
        var sp1 = document.createElement("span"); sp1.className = "iamx-ex"; sp1.textContent = meta.ex;
        var sp2 = document.createElement("span"); sp2.className = "iamx-rt"; sp2.textContent = "约 " + meta.min + " 分钟";
        ex.appendChild(sp1); ex.appendChild(sp2);
        card.appendChild(ex);
      }
      var queue = [];
      for (var i = 0; i < cards.length; i++) {
        var card = cards[i];
        var u; try { u = new URL(card.getAttribute("href") || "", location.href); } catch (e) { continue; }
        if (u.origin !== location.origin || !/^\\/post\\//.test(u.pathname)) continue;
        if (cache[u.pathname]) render(card, cache[u.pathname]);
        else queue.push({ card: card, key: u.pathname });
      }
      function analyze(html) {
        var doc = new DOMParser().parseFromString(html, "text/html");
        var body = doc.getElementById("postBody");
        if (!body) return null;
        var ps = body.querySelectorAll("p");
        var ex = "";
        for (var k = 0; k < ps.length; k++) {
          var t = (ps[k].textContent || "").replace(/\\s+/g, " ").trim();
          if (t.length >= 12 && t.indexOf("![") !== 0) { ex = t; break; }
        }
        if (!ex) ex = (body.textContent || "").replace(/\\s+/g, " ").trim();
        ex = ex.slice(0, 78) + (ex.length > 78 ? "…" : "");
        var all = body.textContent || "";
        var cjk = (all.match(/[\\u4e00-\\u9fff]/g) || []).length;
        var min = Math.max(1, Math.round(cjk / 320 + Math.max(0, all.length - cjk) / 600));
        return { ex: ex, min: min };
      }
      var idx = 0, active = 0;
      function next() {
        if (idx >= queue.length) { save(); return; }
        if (active >= 2) return;
        var it = queue[idx++]; active++;
        fetch(it.key, { headers: { "Accept": "text/html" }, credentials: "same-origin" })
          .then(function (r) { if (!r.ok) throw 0; return r.text(); })
          .then(function (html) { var meta = analyze(html); if (meta && meta.ex) { cache[it.key] = meta; dirty = true; render(it.card, meta); } })
          .catch(function () {})
          .then(function () { active--; next(); });
        next();
      }
      if (queue.length) setTimeout(function () { next(); }, 700);
    })();  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
</script>
`;

const TR_CSS = `
#iamx-tr{position:fixed;left:16px;bottom:20px;z-index:100001;display:flex;align-items:center;gap:5px;padding:9px 14px;border:1px solid rgba(255,255,255,.75);border-radius:999px;background:rgba(255,255,255,.86);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);color:#1f2328;font-size:13.5px;font-weight:600;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.22);font-family:inherit;user-select:none;-webkit-tap-highlight-color:transparent;white-space:nowrap}
#iamx-tr:active{transform:scale(.96)}
#iamx-tr[disabled]{opacity:.75;cursor:progress}
.iamx-en{display:block;margin:4px 0 2px;padding-left:10px;border-left:2px solid rgba(245,158,11,.55);color:#6b5b4a;font-size:.86em;line-height:1.6;font-weight:400;font-style:normal;opacity:.95;letter-spacing:0}
`;

const TR_SCRIPT = `
<script>
(function () {
  function init() {
    var isPost = !!document.getElementById("postBody");
    var content = document.getElementById("content");
    if (!content) return;
    if (document.getElementById("iamx-tr")) return;
    var btn = document.createElement("button");
    btn.type = "button"; btn.id = "iamx-tr"; btn.textContent = "译 · EN";
    btn.title = "一键翻译成英文（显示在原文下方）";
    if (document.querySelector(".iamx-toc-btn")) btn.style.left = "104px";
    document.body.appendChild(btn);
    var active = false, busy = false, added = [];
    var cache = {};
    try { cache = JSON.parse(localStorage.getItem("iamx_tr_v2") || "{}") || {}; } catch (e) { cache = {}; }
    function saveCache() { try { localStorage.setItem("iamx_tr_v2", JSON.stringify(cache)); } catch (e) {} }
    function hasCJK(s) { return /[\\u3400-\\u9fff\\uf900-\\ufaff]/.test(s); }
    function norm(s) { return String(s || "").replace(/\\s+/g, " ").trim(); }
    function clearAdded() {
      added.forEach(function (sp) { if (sp.parentNode) sp.parentNode.removeChild(sp); });
      added = [];
      content.querySelectorAll(".iamx-en").forEach(function (sp) { if (sp.parentNode) sp.parentNode.removeChild(sp); });
    }
    function collect() {
      var out = [];
      var sels = isPost
        ? "#postBody h1,#postBody h2,#postBody h3,#postBody h4,#postBody h5,#postBody h6,#postBody p,#postBody li,#postBody td,#postBody th,#postBody blockquote,#postBody figcaption,#postBody dt,#postBody dd"
        : "#content > div, nav.SideNav .listTitle";
      var list = document.querySelectorAll(sels);
      for (var i = 0; i < list.length; i++) {
        var el = list[i];
        if (el.closest("pre") || el.closest(".highlight")) continue;
        if (el.children.length && el.querySelector("p,li,ul,ol,table,pre,div,h1,h2,h3,h4,h5,h6,blockquote")) continue;
        var t = norm(el.innerText);
        if (t.length < 2 || t.length > 3000) continue;
        if (!hasCJK(t)) continue;
        out.push({ el: el, text: t });
      }
      return out;
    }
    function buildGroups(items) {
      var groups = [], cur = [], curLen = 0;
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (cache[it.text] !== undefined) { it.result = cache[it.text]; continue; }
        var len = it.text.length + 1;
        if (cur.length && curLen + len > 650) { groups.push(cur); cur = []; curLen = 0; }
        cur.push(it); curLen += len;
      }
      if (cur.length) groups.push(cur);
      return groups;
    }
    function req(text) {
      return fetch("/__tr", { method: "POST", headers: { "Content-Type": "text/plain" }, body: text })
        .then(function (r) { return r.json(); })
        .then(function (j) { if (!j || !j.ok) throw new Error((j && j.err) || "tr"); return j.t || ""; });
    }
    function translateGroup(g) {
      if (g.length === 1) {
        return req(g[0].text).then(function (t) { g[0].result = norm(t); });
      }
      return req(g.map(function (x) { return x.text; }).join("\\n")).then(function (t) {
        var lines = String(t || "").split("\\n").map(norm).filter(function (s) { return s.length > 0; });
        if (lines.length === g.length) {
          for (var i = 0; i < g.length; i++) g[i].result = lines[i];
          return;
        }
        var p = Promise.resolve();
        g.forEach(function (item) {
          p = p.then(function () { return req(item.text).then(function (x) { item.result = norm(x); }); });
        });
        return p;
      });
    }
    function appendAll(items) {
      items.forEach(function (it) {
        var tr = it.result !== undefined ? it.result : cache[it.text];
        if (!tr) return;
        var sp = document.createElement("span");
        sp.className = "iamx-en"; sp.textContent = tr;
        it.el.appendChild(sp);
        added.push(sp);
      });
    }
    function apply() {
      clearAdded();
      var items = collect();
      if (!items.length) { btn.textContent = "显示原文"; return; }
      busy = true; btn.disabled = true; btn.textContent = "翻译中…";
      var groups = buildGroups(items);
      var total = groups.length, done = 0;
      var chain = Promise.resolve();
      groups.forEach(function (g) {
        chain = chain.then(function () {
          return translateGroup(g).then(function () {
            g.forEach(function (it) { if (it.result !== undefined) cache[it.text] = it.result; });
            saveCache(); done++;
            btn.textContent = "翻译中 " + done + "/" + total;
          });
        });
      });
      chain.then(function () {
        appendAll(items);
        busy = false; btn.disabled = false; btn.textContent = "显示原文";
      }).catch(function () {
        appendAll(items);
        busy = false; btn.disabled = false; btn.textContent = "翻译失败，点此重试";
        active = false;
      });
    }
    btn.addEventListener("click", function () {
      if (busy) return;
      if (active) {
        clearAdded();
        active = false; btn.textContent = "译 · EN";
        return;
      }
      active = true;
      apply();
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
</script>
`;

const CM_CSS = `
#cmButton, #comments { display: none !important; }
.iamx-cm{margin-top:34px;padding:20px 20px 14px;border-radius:16px;border:1px solid rgba(255,255,255,.75);background:rgba(255,255,255,.82);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);box-shadow:0 12px 34px rgba(0,0,0,.12)}
.iamx-cm-head{display:flex;align-items:baseline;gap:10px;margin-bottom:14px}
.iamx-cm-title{position:relative;padding-left:12px;font-size:17px;font-weight:800;color:#1f2328;letter-spacing:.5px}
.iamx-cm-title::before{content:"";position:absolute;left:0;top:50%;width:4px;height:16px;margin-top:-8px;border-radius:2px;background:linear-gradient(180deg,#ffb347,#f97316)}
.iamx-cm-sub{font-size:12px;color:#8a7a67}
.iamx-cm-row{display:flex;align-items:center;gap:10px}
.iamx-cm-name{flex:0 1 240px;min-width:0;padding:8px 12px;border:1px solid rgba(31,35,40,.14);border-radius:10px;background:rgba(255,255,255,.9);font:inherit;font-size:13.5px;color:#1f2328;outline:none;transition:border-color .2s ease,box-shadow .2s ease}
.iamx-cm-count{margin-left:auto;font-size:12px;color:#9a8c7b}
.iamx-cm-text{display:block;width:100%;box-sizing:border-box;min-height:96px;margin-top:10px;padding:10px 12px;border:1px solid rgba(31,35,40,.14);border-radius:10px;background:rgba(255,255,255,.9);font:inherit;font-size:14px;line-height:1.65;color:#1f2328;resize:vertical;outline:none;transition:border-color .2s ease,box-shadow .2s ease}
.iamx-cm-name:focus,.iamx-cm-text:focus{border-color:#f59e0b;box-shadow:0 0 0 3px rgba(245,158,11,.18)}
.iamx-cm-hp{position:absolute;left:-9999px;width:1px;height:1px;opacity:0;pointer-events:none}
.iamx-cm-actions{display:flex;align-items:center;gap:10px;margin-top:10px}
.iamx-cm-send{padding:9px 26px;border:none;border-radius:999px;background:linear-gradient(135deg,#ffb347,#f97316);color:#fff;font:inherit;font-size:14px;font-weight:700;letter-spacing:.5px;cursor:pointer;box-shadow:0 8px 18px rgba(249,115,22,.32);transition:transform .15s ease,box-shadow .15s ease,opacity .15s ease}
.iamx-cm-send:hover{transform:translateY(-1px);box-shadow:0 11px 22px rgba(249,115,22,.4)}
.iamx-cm-send:active{transform:scale(.97)}
.iamx-cm-send[disabled]{opacity:.6;cursor:progress;transform:none}
.iamx-cm-msg{font-size:12.5px;color:#c2410c}
.iamx-cm-list{margin-top:16px}
.iamx-cm-empty{padding:18px 0 10px;text-align:center;font-size:13px;color:#9a8c7b}
.iamx-cm-item{display:flex;gap:12px;padding:14px 2px;border-top:1px dashed rgba(31,35,40,.13);animation:iamx-cm-in .35s ease both}
@keyframes iamx-cm-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
.iamx-cm-av{flex:0 0 36px;width:36px;height:36px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;font-size:15px;font-weight:700;box-shadow:0 4px 10px rgba(0,0,0,.15);user-select:none}
.iamx-cm-main{min-width:0;flex:1 1 auto}
.iamx-cm-meta{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.iamx-cm-nick{font-size:13.5px;font-weight:700;color:#3b2f21}
.iamx-cm-time{font-size:11.5px;color:#a3937f}
.iamx-cm-body{margin-top:4px;font-size:14.5px;line-height:1.7;color:#2b2a28;white-space:pre-wrap;word-break:break-word}
@media (max-width:600px){.iamx-cm{padding:16px 14px 10px}.iamx-cm-name{flex:1 1 auto}}
`;

const CM_SCRIPT = `
<script>
(function () {
  function init() {
    if (!document.getElementById("postBody")) return;
    if (document.getElementById("iamx-cm")) return;
    var sec = document.createElement("section");
    sec.id = "iamx-cm"; sec.className = "iamx-cm";
    sec.innerHTML =
      '<div class="iamx-cm-head"><span class="iamx-cm-title">留言板</span><span class="iamx-cm-sub">无需登录，畅所欲言</span></div>' +
      '<div class="iamx-cm-form">' +
        '<div class="iamx-cm-row"><input id="iamx-cm-name" class="iamx-cm-name" type="text" maxlength="24" placeholder="昵称（选填，默认匿名访客）" autocomplete="off"><span class="iamx-cm-count"><span id="iamx-cm-cnt">0</span>/1000</span></div>' +
        '<textarea id="iamx-cm-text" class="iamx-cm-text" maxlength="1000" placeholder="说点什么吧～（提交后自动保存）"></textarea>' +
        '<input id="iamx-cm-hp" class="iamx-cm-hp" type="text" tabindex="-1" autocomplete="off" aria-hidden="true">' +
        '<div class="iamx-cm-actions"><button type="button" id="iamx-cm-send" class="iamx-cm-send">发表评论</button><span class="iamx-cm-msg" id="iamx-cm-msg"></span></div>' +
      '</div>' +
      '<div class="iamx-cm-list" id="iamx-cm-list"><div class="iamx-cm-empty">评论加载中…</div></div>';
    var footer = document.getElementById("footer");
    if (footer && footer.parentNode) footer.parentNode.insertBefore(sec, footer);
    else (document.getElementById("content") || document.body).appendChild(sec);

    var listEl = document.getElementById("iamx-cm-list");
    var nameEl = document.getElementById("iamx-cm-name");
    var textEl = document.getElementById("iamx-cm-text");
    var sendEl = document.getElementById("iamx-cm-send");
    var msgEl = document.getElementById("iamx-cm-msg");
    var cntEl = document.getElementById("iamx-cm-cnt");
    var hpEl = document.getElementById("iamx-cm-hp");
    var postPath = location.pathname.replace(/\\/+$/, "") || "/";
    var colors = ["#f59e0b","#ef6c57","#10b981","#3b82f6","#8b5cf6","#ec4899","#14b8a6","#f97316"];
    var comments = [];

    try { var savedName = localStorage.getItem("iamx_cm_name"); if (savedName) nameEl.value = savedName; } catch (e) {}

    function pad(n) { return n < 10 ? "0" + n : "" + n; }
    function fmt(t) {
      var d = new Date(t), now = Date.now(), diff = Math.max(0, now - t);
      if (diff < 60000) return "刚刚";
      if (diff < 3600000) return Math.floor(diff / 60000) + " 分钟前";
      if (diff < 86400000) return Math.floor(diff / 3600000) + " 小时前";
      return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
    }
    function hashColor(s) {
      var h = 0;
      for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
      return colors[h % colors.length];
    }
    function makeItem(c) {
      var item = document.createElement("div"); item.className = "iamx-cm-item";
      var av = document.createElement("span"); av.className = "iamx-cm-av"; av.textContent = (c.name || "匿").charAt(0); av.style.background = hashColor(c.name || "匿名访客");
      var main = document.createElement("div"); main.className = "iamx-cm-main";
      var meta = document.createElement("div"); meta.className = "iamx-cm-meta";
      var nick = document.createElement("span"); nick.className = "iamx-cm-nick"; nick.textContent = c.name || "匿名访客";
      var time = document.createElement("span"); time.className = "iamx-cm-time"; time.textContent = fmt(c.t || Date.now());
      meta.appendChild(nick); meta.appendChild(time);
      var body = document.createElement("div"); body.className = "iamx-cm-body"; body.textContent = c.text || "";
      main.appendChild(meta); main.appendChild(body);
      item.appendChild(av); item.appendChild(main);
      return item;
    }
    function render() {
      listEl.textContent = "";
      if (!comments.length) {
        var e = document.createElement("div"); e.className = "iamx-cm-empty"; e.textContent = "还没有评论，快来抢沙发～";
        listEl.appendChild(e); return;
      }
      for (var i = comments.length - 1; i >= 0; i--) listEl.appendChild(makeItem(comments[i]));
    }
    function load() {
      fetch("/__cm?post=" + encodeURIComponent(postPath), { headers: { "Accept": "application/json" }, credentials: "same-origin" })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (j && j.ok && Array.isArray(j.list)) { comments = j.list; render(); }
          else { listEl.textContent = ""; var e = document.createElement("div"); e.className = "iamx-cm-empty"; e.textContent = "评论加载失败，请稍后刷新"; listEl.appendChild(e); }
        })
        .catch(function () { listEl.textContent = ""; var e = document.createElement("div"); e.className = "iamx-cm-empty"; e.textContent = "评论加载失败，请检查网络"; listEl.appendChild(e); });
    }
    textEl.addEventListener("input", function () { cntEl.textContent = String(textEl.value.length); });
    sendEl.addEventListener("click", function () {
      if (sendEl.disabled) return;
      var text = textEl.value.trim();
      if (!text) { msgEl.textContent = "先写点内容吧～"; textEl.focus(); return; }
      msgEl.textContent = "";
      sendEl.disabled = true; sendEl.textContent = "发布中…";
      var payload = { name: nameEl.value.trim(), text: text, hp: hpEl.value };
      try { if (payload.name) localStorage.setItem("iamx_cm_name", payload.name); } catch (e) {}
      fetch("/__cm?post=" + encodeURIComponent(postPath), { method: "POST", headers: { "Content-Type": "application/json", "Accept": "application/json" }, credentials: "same-origin", body: JSON.stringify(payload) })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          sendEl.disabled = false; sendEl.textContent = "发表评论";
          if (j && j.ok && j.item) {
            comments.push(j.item);
            textEl.value = ""; cntEl.textContent = "0";
            render(); msgEl.textContent = "已发布 ✓";
            setTimeout(function () { msgEl.textContent = ""; }, 2500);
          } else {
            msgEl.textContent = (j && j.skipped) ? "已发布 ✓" : "发布失败，请稍后重试";
          }
        })
        .catch(function () { sendEl.disabled = false; sendEl.textContent = "发表评论"; msgEl.textContent = "发布失败，请检查网络"; });
    });
    load();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
</script>
`;


async function blogResponse(context, overrideRequest) {
  const res = overrideRequest ? await context.next(overrideRequest) : await context.next();
  if (res.status === 304) return res;
  const ct = (res.headers.get("Content-Type") || "").toLowerCase();
  const isHtml = ct.indexOf("text/html") !== -1;
  const isText = isHtml || ct.indexOf("json") !== -1 || ct.indexOf("xml") !== -1;
  if (!isText) return res;

  const reqUrl = new URL((overrideRequest || context.request).url);
  const path = reqUrl.pathname;
  let skin = "";
  let isPost = false;
  if (isHtml) {
    if (path === "/" || path === "/index.html") skin = HOME_SKIN;
    else if (/^\/post\/[^/]+$/.test(path)) { skin = POST_SKIN; isPost = true; }
  }

  const src = await res.text();
  // 站内绝对链接统一改成自有域名（Gmeek 生成的是 github.io 地址）
  let out = src.replace(/https?:\/\/(?:www\.)?iamx688110\.github\.io/gi, CANONICAL);
  // 网址里的 .html 后缀统一去掉（文章页、标签页等改为无后缀地址）
  out = out.replace(/(https:\/\/iamx\.cc\.cd\/[^"'?#<>\s]*)\.html/gi, "$1");
  out = out.replace(/(post\/[A-Za-z0-9_\-]+)\.html/gi, "$1");
  out = out.replace(/(href=")tag\.html/gi, "$1tag");
  out = out.replace(/https:\/\/iamx\.cc\.cd\/rss\.xml/gi, "https://iamx.cc.cd/rss");
  // 页脚版权：Powered by Gmeek → Powered by Iamx（链接指向本站域名）
  out = out.replace(/Powered by <a href="https:\/\/meekdai\.com\/Gmeek\.html"[^>]*>Gmeek<\/a>/gi, 'Powered by <a href="https://iamx.cc.cd" target="_blank">Iamx</a>');
  // 去掉自带的雪花粒子、点击彩纸、鼠标跟随文字（换成下面自带的光影粒子/光标环特效）
  out = out.replace(/<script[^>]*src=['"][^'"]*snowfall[^'"]*['"][^>]*>\s*<\/script>/gi, "");
  out = out.replace(/<script>\s*new Snowfall\([\s\S]*?<\/script>/gi, "");
  out = out.replace(/<script[^>]*src=['"][^'"]*canvas-confetti[^'"]*['"][^>]*>\s*<\/script>/gi, "");
  out = out.replace(/<script>\s*document\.addEventListener\('click',\s*function\s*\(e\)\s*\{\s*confetti\([\s\S]*?<\/script>/gi, "");
  out = out.replace(/<script>\s*document\.addEventListener\('mousemove',\s*function\s*\(e\)\s*\{\s*var tip\s*=\s*document\.getElementById\('mousetip'\)[\s\S]*?<\/script>/gi, "");  // 去掉 Gmeek 自带的两个目录插件（换成下面自带的覆盖式目录）
  out = out.replace(/<script[^>]*src=['"][^'"]*plugins\/(?:articletoc|GmeekTOC)\.js['"][^>]*>\s*<\/script>/gi, "");
  // 首页链接不带结尾斜杠
  out = out.replace(/href="https:\/\/iamx\.cc\.cd\/"/g, 'href="https://iamx.cc.cd"');

  if (isHtml) {
    const idx = out.lastIndexOf("</head>");
    if (idx !== -1) {
      let head = CLEAN_SCRIPT;
      if (skin) {
        let css = skin + (isPost ? POST_TOC_CSS + CM_CSS : "") + FX_CSS + TR_CSS;
        let scripts = (isPost ? POST_TOC_SCRIPT + CM_SCRIPT : "") + FX_SCRIPT + TR_SCRIPT;
        head = "<style>" + css + "</style>" + scripts + head;
      }
      out = out.slice(0, idx) + head + out.slice(idx);
    }
  }
  if (out === src) return res;

  const headers = new Headers(res.headers);
  headers.delete("Content-Length");
  headers.delete("Content-Encoding");
  headers.delete("ETag");
  headers.delete("Last-Modified");
  return new Response(out, { status: res.status, statusText: res.statusText, headers: headers });
}
function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
