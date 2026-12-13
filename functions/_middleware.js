// Cloudflare Pages Function：主域名人机验证（左内容 / 右其他网站）
const SITE_KEY = "0x4AAAAAAGtZ1SP4YNfO9JMl";
const COOKIE_NAME = "iamx_hv2";
const COOKIE_VALUE = "7d1f4c9ab6e35a02";
const COOKIE_MAX_AGE = 0; // 0 = 不写 Cookie，每次刷新都重新验证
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

  if (hasCookie(request)) return context.next();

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
body{margin:0;background:#ffffff;color:#1a1a1a;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;-webkit-font-smoothing:antialiased;display:flex;flex-direction:column;min-height:100vh;position:relative;overflow-x:hidden}
.glow{position:fixed;border-radius:50%;pointer-events:none;filter:blur(72px);z-index:0;will-change:transform}
.g1{width:640px;height:640px;left:-200px;top:-240px;background:radial-gradient(circle,rgba(99,143,255,.15),rgba(99,143,255,0) 70%);animation:float1 18s ease-in-out infinite alternate}
.g2{width:600px;height:600px;right:-200px;bottom:-240px;background:radial-gradient(circle,rgba(140,124,255,.12),rgba(140,124,255,0) 70%);animation:float2 22s ease-in-out infinite alternate}
.g3{width:420px;height:420px;left:44%;top:10%;background:radial-gradient(circle,rgba(47,111,237,.06),rgba(47,111,237,0) 70%);animation:float1 26s ease-in-out infinite alternate-reverse}
@keyframes float1{from{transform:translate3d(0,0,0) scale(1)}to{transform:translate3d(40px,34px,0) scale(1.08)}}
@keyframes float2{from{transform:translate3d(0,0,0) scale(1)}to{transform:translate3d(-36px,-28px,0) scale(1.06)}}
.wrap{position:relative;z-index:1;width:100%;max-width:1120px;margin:0 auto;padding:0 28px}
main{flex:1;display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:56px;align-items:center;padding-top:5vh;padding-bottom:12vh}
.col{min-width:0}
h1{margin:0 0 14px;font-size:clamp(30px,3.6vw,44px);line-height:1.15;font-weight:700;letter-spacing:-.6px;color:#101010}
h2{margin:0 0 15px;font-size:clamp(20px,2vw,25px);line-height:1.3;font-weight:700;color:#111}
.lead{margin:0;font-size:15.5px;line-height:1.85;color:#454545;max-width:620px}
.warn{margin:10px 0 0;font-size:13.5px;color:#c2410c}
#stage{margin-top:30px;min-height:74px;display:flex;align-items:flex-start}
#f{display:flex;flex-direction:column;align-items:flex-start}
#cf-widget{position:relative;display:flex;align-items:center;justify-content:center;min-height:66px;animation:pop .55s cubic-bezier(.2,.8,.2,1) both;animation-delay:.5s}
@keyframes pop{from{opacity:0;transform:translateY(6px) scale(.985)}to{opacity:1;transform:none}}
.hint{position:absolute;left:0;top:0;height:65px;width:300px;display:flex;align-items:center;gap:8px;font-size:13px;color:#6b7280;pointer-events:none;z-index:0}
.sp{width:14px;height:14px;border-radius:50%;border:2px solid #e6eaf2;border-top-color:#2f6fed;animation:spin .8s linear infinite;flex:none}
@keyframes spin{to{transform:rotate(360deg)}}
.retry{margin-top:8px;padding:7px 15px;border:1px solid #e3e5e8;border-radius:8px;background:#fff;color:#3a3d44;font-size:12.5px;cursor:pointer;pointer-events:auto}
.retry:hover{background:#f6f7f9}
.done{display:flex;align-items:center;gap:12px;font-size:15px;color:#3f4550;animation:pop .35s ease both}
.ring{width:24px;height:24px;border-radius:50%;border:2.4px solid #e6eaf2;border-top-color:#2f6fed;animation:spin .8s linear infinite;flex:none}
.side{background:#fcfdff;border:1px solid #eceef2;border-radius:16px;padding:20px 18px;box-shadow:0 10px 30px rgba(17,24,39,.04)}
.side h3{margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:.3px;color:#2a2f38}
.side .sub{margin:0 0 14px;font-size:11.5px;color:#a8aeb8}
.sites{list-style:none;margin:0;padding:0}
.sites li+li{margin-top:2px}
.sites a{display:flex;flex-direction:column;gap:2px;padding:9px 10px;border-radius:10px;text-decoration:none;transition:background .18s ease,transform .18s ease}
.sites a:hover{background:#f4f7ff;transform:translateX(2px)}
.sites .t{font-size:13.5px;color:#23272f;font-weight:500}
.sites .d{font-size:11.5px;color:#9aa1ac}
.footwrap{padding-bottom:34px}
.line{height:1px;background:#e6e8ec;margin-bottom:16px;transform-origin:left center;animation:grow .9s cubic-bezier(.2,.8,.2,1) both}
@keyframes grow{from{transform:scaleX(0);opacity:0}to{transform:scaleX(1);opacity:1}}
.footwrap p{margin:0;text-align:center;font-size:13px;line-height:1.95;color:#6b7280}
.footwrap a{color:#6b7280;text-decoration:underline;text-underline-offset:2px}
.footwrap a:hover{color:#374151}
.sep{margin:0 6px;color:#c3c7cf}
.fade{animation:rise .6s cubic-bezier(.2,.8,.2,1) both}
.d1{animation-delay:.05s}
.d2{animation-delay:.13s}
.d3{animation-delay:.21s}
.d4{animation-delay:.3s}
.d5{animation-delay:.42s}
.d6{animation-delay:.54s}
@keyframes rise{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:translateY(0)}}
@media (max-width:860px){main{grid-template-columns:minmax(0,1fr);gap:28px;padding-top:4vh;padding-bottom:14vh}}
@media (max-width:640px){h1{letter-spacing:-.3px}.hint{width:100%}}
@media (prefers-reduced-motion:reduce){.fade,.done,.line,.glow,#cf-widget{animation:none!important}}
</style>
</head>
<body>
<div class="glow g1"></div>
<div class="glow g2"></div>
<div class="glow g3"></div>
<main class="wrap">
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
  </div>
  <aside class="side fade d6">
    <h3>Iamx的其他网站</h3>
    <p class="sub">换不了验证也可以先逛逛这些</p>
    <ul class="sites">
      <li><a href="https://iamx.discourse.group/" target="_blank" rel="noopener"><span class="t">Iamx社区</span><span class="d">iamx.discourse.group</span></a></li>
      <li><a href="https://iamx.ifree.page/" target="_blank" rel="noopener"><span class="t">Iamx论坛</span><span class="d">iamx.ifree.page</span></a></li>
      <li><a href="https://github.com/Iamx688110" target="_blank" rel="noopener"><span class="t">GitHub</span><span class="d">github.com/Iamx688110</span></a></li>
    </ul>
  </aside>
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

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
