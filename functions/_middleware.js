// Cloudflare Pages Function：主域名人机验证（官方 Turnstile 组件 + 美化外壳）
const SITE_KEY = "0x4AAAAAAGtZ1SP4YNfO9JMl";
const COOKIE_NAME = "iamx_hv2";
const COOKIE_VALUE = "7d1f4c9ab6e35a02";
const COOKIE_MAX_AGE = 300; // 5 分钟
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

  return gateResponse(url, 200, "");
}

function hasCookie(request) {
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
    return new Response(null, {
      status: 303,
      headers: {
        Location: target,
        "Set-Cookie":
          COOKIE_NAME + "=" + COOKIE_VALUE +
          "; Path=/; Max-Age=" + COOKIE_MAX_AGE +
          "; HttpOnly; Secure; SameSite=Lax",
        "Cache-Control": "no-store",
      },
    });
  }

  return gateResponse(url, 403, "验证未通过，请重新验证");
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

function gateResponse(url, status, message) {
  const next = url.pathname + url.search;
  const action = escapeHtml(url.pathname) + "?__check=1&next=" + encodeURIComponent(next);
  const tip = message ? `<p class="warn">${escapeHtml(message)}</p>` : "";

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>正在进行安全验证 · Iamx的博客</title>
<style>
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;display:flex;align-items:center;justify-content:center;background:#f7f8fa;color:#17181c;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;padding:26px;position:relative;overflow:hidden}
body::before{content:"";position:absolute;inset:0;background-image:radial-gradient(#e2e6ec 1px,transparent 1px);background-size:24px 24px;opacity:.85;pointer-events:none}
body::after{content:"";position:absolute;width:720px;height:720px;left:50%;top:50%;transform:translate(-50%,-58%);background:radial-gradient(circle,rgba(47,111,237,.10) 0%,rgba(47,111,237,.05) 38%,rgba(47,111,237,0) 68%);pointer-events:none}
.blob{position:absolute;border-radius:50%;filter:blur(42px);pointer-events:none}
.blob.a{width:280px;height:280px;background:rgba(120,160,255,.20);left:-90px;top:-70px}
.blob.b{width:240px;height:240px;background:rgba(150,140,255,.16);right:-80px;bottom:-80px}
.card{position:relative;z-index:2;width:100%;max-width:400px;background:#fff;border:1px solid #eceef2;border-radius:22px;padding:34px 28px 24px;text-align:center;box-shadow:0 24px 60px rgba(17,24,39,.08),0 2px 6px rgba(17,24,39,.04)}
.logo{width:52px;height:52px;margin:0 auto 16px;border-radius:16px;background:linear-gradient(160deg,#f2f6ff,#e8efff);border:1px solid #e2e9f7;display:flex;align-items:center;justify-content:center;box-shadow:inset 0 1px 0 #fff}
.brand{font-size:11.5px;letter-spacing:1.2px;color:#9aa1ac;text-transform:uppercase;margin-bottom:8px}
h1{font-size:19px;margin:0 0 8px;font-weight:600;letter-spacing:.2px}
.tip{font-size:13px;line-height:1.75;color:#717784;margin:0 0 22px}
.warn{font-size:12.5px;color:#c2410c;margin:0 0 14px}
#stage{position:relative;min-height:118px;display:flex;align-items:center;justify-content:center}
#f{width:100%;display:flex;flex-direction:column;align-items:center;justify-content:center}
#cf-widget{display:flex;flex-direction:column;align-items:center;gap:8px;min-height:90px;justify-content:center}
.loading{font-size:12.5px;color:#9aa1ac;display:flex;align-items:center;gap:8px}
.loading .sp{width:14px;height:14px;border-radius:50%;border:2px solid #e6eaf2;border-top-color:#2f6fed;animation:spin .8s linear infinite}
.loading .retry{display:inline-block;margin-top:10px;padding:7px 15px;border:1px solid #e3e5e8;border-radius:9px;background:#fff;color:#3a3d44;font-size:12.5px;cursor:pointer}
.done{display:flex;flex-direction:column;align-items:center;gap:12px}
.done .ring{width:34px;height:34px;border-radius:50%;border:2.5px solid #e6eaf2;border-top-color:#2f6fed;animation:spin .8s linear infinite}
.done .txt{font-size:13px;color:#5a6069}
@keyframes spin{to{transform:rotate(360deg)}}
.divider{position:relative;height:1px;margin:20px 0 14px;background:linear-gradient(90deg,rgba(0,0,0,0),#eceef2 22%,#eceef2 78%,rgba(0,0,0,0))}
.divider span{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:#fff;padding:0 10px;font-size:10.5px;color:#b3b8c1;letter-spacing:.5px}
.foot{margin:0;font-size:11.5px;color:#adb2bb;line-height:1.7}
</style>
</head>
<body>
<div class="blob a"></div>
<div class="blob b"></div>
<div class="card">
  <div class="logo">
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
      <path d="M12 3.2 19 6v5.4c0 4.1-2.8 7.1-7 8.4-4.2-1.3-7-4.3-7-8.4V6l7-2.8Z" stroke="#2f6fed" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="m8.8 11.4 2.3 2.3 4.1-4.3" stroke="#2f6fed" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  </div>
  <div class="brand">Iamx的博客</div>
  <h1>正在进行安全验证</h1>
  <p class="tip">本网站使用安全服务防护恶意自动程序。<br>在验证您不是自动程序期间，将显示此页面。</p>
  ${tip}
  <div id="stage">
    <form method="POST" action="${action}" id="f">
      <div id="cf-widget">
        <div class="loading" id="hint"><span class="sp"></span>正在验证…</div>
        <div id="w"></div>
      </div>
    </form>
  </div>
  <div class="divider"><span>SECURE ACCESS</span></div>
  <p class="foot">由 Cloudflare Turnstile 提供人机验证<br>通过后 5 分钟内无需重复验证</p>
</div>
<script>
(function(){
  var form=document.getElementById('f');
  var box=document.getElementById('w');
  var hint=document.getElementById('hint');
  var stage=document.getElementById('stage');
  var loaded=false;
  var submitted=false;

  function waitThenGo(token){
    if(submitted) return;
    submitted=true;
    var input=form.querySelector('[name="cf-turnstile-response"]');
    if(!input){input=document.createElement('input');input.type='hidden';input.name='cf-turnstile-response';form.appendChild(input);}
    input.value=token||'';
    var holder=document.createElement('div');
    holder.className='done';
    holder.innerHTML='<div class="ring"></div><div class="txt">验证成功。正在等待 iamx.cc.cd 响应.</div>';
    stage.appendChild(holder);
    form.style.visibility='hidden';
    form.style.height='0';
    setTimeout(function(){ form.submit(); },450);
  }

  function fail(){
    if(submitted) return;
    box.innerHTML='';
    hint.innerHTML='验证组件加载失败<br><button type="button" class="retry" id="retry">刷新重试</button>';
    var r=document.getElementById('retry');
    if(r){r.addEventListener('click',function(){location.reload();});}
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
        callback:function(token){ if(hint){hint.style.display='none';} waitThenGo(token); },
        'error-callback':function(){fail();}
      });
    }catch(e){fail();}
  };
  s.onerror=function(){fail();};
  document.head.appendChild(s);

  setTimeout(function(){ if(!loaded){fail();} },10000);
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
