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

  if (request.method === "POST" && url.searchParams.get("__check") === "1") {
    return handleSubmit(context, url);
  }

  if (!isDocument(request)) return context.next();

  if (hasCookie(request)) return blogResponse(context);

  return gateResponse(url, 200, "", rayIdOf(request));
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
.card{position:relative;width:100%;max-width:580px;padding:44px 46px 40px;border-radius:28px;background:linear-gradient(165deg,rgba(255,255,255,.93),rgba(255,246,232,.86));-webkit-backdrop-filter:blur(20px) saturate(1.25);backdrop-filter:blur(20px) saturate(1.25);border:1px solid rgba(255,255,255,.9);box-shadow:0 32px 80px rgba(15,8,0,.5),0 4px 14px rgba(15,8,0,.2),inset 0 1px 0 rgba(255,255,255,.9);overflow:hidden}
.card::before{content:'';position:absolute;left:0;right:0;top:0;height:4px;background:linear-gradient(90deg,#fbbf24,#fb923c,#f472b6,#a78bfa,#fbbf24);background-size:300% 100%;animation:shine 7s linear infinite}
.card::after{content:'';position:absolute;width:360px;height:360px;right:-150px;top:-170px;border-radius:50%;background:radial-gradient(circle,rgba(251,146,60,.28),rgba(251,146,60,0) 68%);pointer-events:none;animation:pulse 6s ease-in-out infinite alternate}
@keyframes pulse{from{transform:scale(.92);opacity:.6}to{transform:scale(1.1);opacity:1}}
@keyframes shine{to{background-position:300% 0}}
.tag{display:inline-flex;align-items:center;gap:8px;margin:0 0 16px;padding:5px 12px;border-radius:999px;font-size:12.5px;font-weight:600;letter-spacing:.4px;color:#b45309;background:rgba(251,191,36,.16);border:1px solid rgba(245,158,11,.35)}
.tag i{width:7px;height:7px;border-radius:50%;background:#f59e0b;animation:beat 1.8s ease-out infinite}
@keyframes beat{0%{box-shadow:0 0 0 0 rgba(245,158,11,.5)}70%{box-shadow:0 0 0 8px rgba(245,158,11,0)}100%{box-shadow:0 0 0 0 rgba(245,158,11,0)}}
.col{min-width:0}
h1{margin:0 0 12px;font-size:clamp(32px,3.8vw,46px);line-height:1.15;font-weight:800;letter-spacing:-.6px;background:linear-gradient(100deg,#92400e,#c2410c 28%,#be185d 55%,#7c3aed 78%,#92400e);background-size:260% 100%;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:#92400e;animation:shine 9s linear infinite}
h2{margin:0 0 14px;font-size:clamp(20px,2vw,25px);line-height:1.3;font-weight:700;color:#1c1917}
.lead{margin:0;font-size:15.5px;line-height:1.85;color:#44403c;max-width:640px}
.warn{margin:10px 0 0;font-size:13.5px;color:#c2410c}
#stage{margin-top:26px;min-height:74px;display:flex;align-items:flex-start}
#f{display:flex;flex-direction:column;align-items:flex-start;padding:7px;border-radius:16px;background:#ffffff;box-shadow:0 10px 26px rgba(146,64,14,.16);border:1px solid rgba(245,158,11,.28)}
#cf-widget{position:relative;display:flex;align-items:center;justify-content:center;min-height:66px;animation:pop .55s cubic-bezier(.2,.8,.2,1) both;animation-delay:.5s}
@keyframes pop{from{opacity:0;transform:translateY(6px) scale(.985)}to{opacity:1;transform:none}}
.hint{position:absolute;left:0;top:0;height:65px;width:300px;display:flex;align-items:center;gap:8px;font-size:13px;color:#6b7280;pointer-events:none;z-index:0}
.sp{width:14px;height:14px;border-radius:50%;border:2px solid #f3e8d8;border-top-color:#f59e0b;animation:spin .8s linear infinite;flex:none}
@keyframes spin{to{transform:rotate(360deg)}}
.retry{margin-top:8px;padding:7px 15px;border:1px solid #e3e5e8;border-radius:8px;background:#fff;color:#3a3d44;font-size:12.5px;cursor:pointer;pointer-events:auto}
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
@media (max-width:640px){main{padding:5vh 0 7vh}.wrap{padding:0 18px}.card{padding:34px 24px 32px;border-radius:22px}h1{letter-spacing:-.3px}.hint{width:100%}}
@media (prefers-reduced-motion:reduce){.fade,.done,.line,.glow,#cf-widget,.bg,.card::before,.card::after,.dust i,h1,.tag i{animation:none!important}}
</style>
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
    <span class="tag fade d1"><i></i>安全验证</span>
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
html{background:linear-gradient(180deg,rgba(255,255,255,.74) 0%,rgba(255,255,255,.56) 38%,rgba(255,255,255,.72) 100%),url("${BG_IMG}") center/cover fixed no-repeat #1a1207!important;min-height:100%}
body{background:transparent!important}
#header{border-bottom-color:rgba(31,35,40,.18)!important}
#header .postTitle{color:#1f2328!important;text-shadow:0 1px 0 rgba(255,255,255,.65)}
#header .btn{color:#1f2328!important}
#content{background:rgba(255,255,255,.72);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);border-radius:18px;padding:26px 30px;box-shadow:0 20px 56px rgba(0,0,0,.22);color:#1f2328;color-scheme:light}
#postBody{color:#1f2328!important;border-bottom-color:rgba(31,35,40,.15)!important;--color-fg-default:#1f2328;--color-fg-muted:#59636e;--color-border-default:rgba(31,35,40,.15);--color-canvas-default:transparent}
#footer{color:#333a42!important;text-shadow:0 1px 0 rgba(255,255,255,.6)}
#footer a{color:#1f2a37!important}
@media (max-width:600px){#content{padding:18px 16px;border-radius:14px}}
@media (prefers-color-scheme: dark){html{background-color:#1a1207!important}body{background:transparent!important}}
`;

async function blogResponse(context) {
  const res = await context.next();
  const ct = (res.headers.get("Content-Type") || "").toLowerCase();
  if (ct.indexOf("text/html") === -1) return res;

  const path = new URL(context.request.url).pathname;
  let skin = "";
  if (path === "/" || path === "/index.html") skin = HOME_SKIN;
  else if (/^\/post\/[^/]+\.html$/.test(path)) skin = POST_SKIN;
  if (!skin) return res;

  const html = await res.text();
  const idx = html.lastIndexOf("</head>");
  if (idx === -1) return new Response(html, res);

  const out = html.slice(0, idx) + "<style>" + skin + "</style>" + html.slice(idx);
  const headers = new Headers(res.headers);
  headers.delete("Content-Length");
  headers.delete("Content-Encoding");
  return new Response(out, { status: res.status, statusText: res.statusText, headers: headers });
}
function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
