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
.iamx-toc{position:fixed;top:110px;right:max(16px,calc(50vw - 690px));width:220px;max-height:70vh;overflow-y:auto;background:rgba(255,255,255,.94);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);border:1px solid rgba(31,35,40,.12);border-radius:14px;padding:12px 10px;box-shadow:0 14px 40px rgba(0,0,0,.16);z-index:100003}
.iamx-toc-title{font-weight:700;color:#1f2328;font-size:14px;padding:2px 8px 10px;margin-bottom:6px;border-bottom:1px solid rgba(31,35,40,.12);letter-spacing:.5px}
.iamx-toc-link{display:block;color:#2b3138;text-decoration:none;padding:6px 8px;border-radius:8px;line-height:1.45;font-size:13.5px;transition:background-color .18s ease,color .18s ease}
.iamx-toc-link:hover{background:rgba(31,35,40,.07);color:#0b0d10}
.iamx-toc-l2{font-weight:600}
.iamx-toc-l4,.iamx-toc-l5,.iamx-toc-l6{color:#5b636d;font-size:12.5px}
.iamx-toc-top{display:block;text-align:center;margin-top:8px;padding:8px;border-top:1px solid rgba(31,35,40,.12);color:#2b3138;text-decoration:none;font-weight:600;font-size:13px;border-radius:8px}
.iamx-toc-top:hover{background:rgba(31,35,40,.07)}
.iamx-toc-btn,.iamx-toc-mask{display:none}
@media (max-width:1399px){
.iamx-toc{top:0;right:0;bottom:0;width:min(78vw,320px);max-height:none;height:100%;border-radius:16px 0 0 16px;border:none;border-left:1px solid rgba(31,35,40,.1);padding:16px 12px 24px;transform:translateX(105%);transition:transform .28s cubic-bezier(.2,.7,.3,1);box-shadow:-12px 0 40px rgba(0,0,0,.25);z-index:100003;visibility:hidden}
.iamx-toc.open{transform:translateX(0);visibility:visible}
.iamx-toc-mask{display:block;position:fixed;inset:0;background:rgba(10,12,16,.42);z-index:100002;opacity:0;pointer-events:none;transition:opacity .25s ease}
.iamx-toc-mask.open{opacity:1;pointer-events:auto}
.iamx-toc-btn{display:flex;align-items:center;gap:5px;position:fixed;left:16px;bottom:20px;z-index:100001;padding:9px 15px;border:1px solid rgba(255,255,255,.75);border-radius:999px;background:rgba(255,255,255,.86);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);color:#1f2328;font-size:13.5px;font-weight:600;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.22);-webkit-tap-highlight-color:transparent;user-select:none;font-family:inherit}
.iamx-toc-btn:active{transform:scale(.96)}
.iamx-toc-open,.iamx-toc-open body{overflow:hidden}
}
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
    for (var i = 0; i < hs.length; i++) {
      var h = hs[i];
      if (!h.id) h.id = (h.textContent || "").trim().replace(/ +/g, "-").toLowerCase();
      var a = document.createElement("a");
      a.href = "#" + h.id; a.textContent = h.textContent; a.className = "iamx-toc-link iamx-toc-l" + h.tagName.charAt(1);
      a.style.paddingLeft = (((parseInt(h.tagName.charAt(1), 10) - 1) * 10) + 8) + "px";
      a.addEventListener("click", function () { close(); });
      panel.appendChild(a);
    }
    var top = document.createElement("a");
    top.href = "#"; top.className = "iamx-toc-top"; top.textContent = "↑ 回到顶部";
    top.addEventListener("click", function (e) { e.preventDefault(); close(); window.scrollTo({ top: 0, behavior: "smooth" }); });
    panel.appendChild(top);
    var mask = document.createElement("div"); mask.className = "iamx-toc-mask";
    var btn = document.createElement("button"); btn.type = "button"; btn.className = "iamx-toc-btn"; btn.setAttribute("aria-label", "文章目录"); btn.textContent = "☰ 目录";
    document.body.appendChild(mask); document.body.appendChild(panel); document.body.appendChild(btn);
    function open() { panel.classList.add("open"); mask.classList.add("open"); btn.textContent = "✕ 关闭"; document.documentElement.classList.add("iamx-toc-open"); }
    function close() { panel.classList.remove("open"); mask.classList.remove("open"); btn.textContent = "☰ 目录"; document.documentElement.classList.remove("iamx-toc-open"); }
    btn.addEventListener("click", function () { if (panel.classList.contains("open")) close(); else open(); });
    mask.addEventListener("click", close);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
    window.addEventListener("resize", function () { if (window.innerWidth >= 1400) close(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build); else build();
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
  // 去掉 Gmeek 自带的两个目录插件（换成下面自带的覆盖式目录）
  out = out.replace(/<script[^>]*src=['"][^'"]*plugins\/(?:articletoc|GmeekTOC)\.js['"][^>]*>\s*<\/script>/gi, "");
  // 首页链接不带结尾斜杠
  out = out.replace(/href="https:\/\/iamx\.cc\.cd\/"/g, 'href="https://iamx.cc.cd"');

  if (isHtml) {
    const idx = out.lastIndexOf("</head>");
    if (idx !== -1) {
      let head = CLEAN_SCRIPT;
      if (skin) {
        let css = skin;
        if (isPost) css = css + POST_TOC_CSS;
        head = "<style>" + css + "</style>" + head;
        if (isPost) head = POST_TOC_SCRIPT + head;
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
