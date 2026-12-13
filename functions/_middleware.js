// Cloudflare Pages Function：主域名强制 Turnstile 人机验证
const SITE_KEY = "0x4AAAAAAGtZ1SP4YNfO9JMl";
const COOKIE_NAME = "iamx_hv2"; // 新版本 Cookie，旧的长效 Cookie 自动失效
const COOKIE_VALUE = "7d1f4c9ab6e35a02";
const COOKIE_MAX_AGE = 300; // 5 分钟，过期后重新检测
const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const CANONICAL = "https://iamx.cc.cd";

export async function onRequest(context) {
  const request = context.request;
  const url = new URL(request.url);

  // 统一入口：pages.dev 域名跳转到主域名
  if (url.hostname.endsWith(".pages.dev")) {
    return Response.redirect(CANONICAL + url.pathname + url.search, 302);
  }

  if (request.method === "POST" && url.searchParams.get("__check") === "1") {
    return handleSubmit(context, url);
  }

  // 只拦截页面文档，图片/样式/脚本/feed 直接放行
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
<title>人机验证 · Iamx的博客</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f6f7f9;color:#17181c;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;padding:24px}
.card{width:100%;max-width:380px;background:#fff;border:1px solid #ebedf0;border-radius:18px;padding:30px 26px 24px;text-align:center;box-shadow:0 12px 40px rgba(17,24,39,.07),0 1px 2px rgba(17,24,39,.04)}
.brand{font-size:12px;letter-spacing:.6px;color:#9aa1ac;margin-bottom:14px;text-transform:uppercase}
h1{font-size:18px;margin:0 0 8px;font-weight:600;letter-spacing:.1px;color:#17181c}
.tip{font-size:13px;line-height:1.7;color:#6b7280;margin:0 0 20px}
.warn{font-size:12.5px;color:#c2410c;margin:0 0 14px}
#cf-widget{display:flex;justify-content:center;min-height:65px}
.loading{font-size:12.5px;color:#9aa1ac;padding:22px 0}
.loading .retry{display:inline-block;margin-top:10px;padding:6px 14px;border:1px solid #e3e5e8;border-radius:8px;background:#fff;color:#3a3d44;font-size:12.5px;cursor:pointer}
.loading .retry:hover{background:#f7f8fa}
.foot{margin:16px 0 0;font-size:11.5px;color:#b0b5bd}
</style>
</head>
<body>
<div class="card">
  <div class="brand">Iamx的博客</div>
  <h1>请验证您是真人</h1>
  <p class="tip">本网站开启了访问验证，完成后即可继续浏览。</p>
  ${tip}
  <form method="POST" action="${action}" id="f">
    <div id="cf-widget"><div class="loading">正在加载验证组件…</div></div>
  </form>
  <p class="foot">验证有效期 5 分钟，过期后会自动重新检测</p>
</div>
<script>
(function(){
  var form=document.getElementById('f');
  var box=document.getElementById('cf-widget');
  var loaded=false;
  var submitted=false;

  function submit(){
    if(submitted) return;
    submitted=true;
    form.submit();
  }

  function fail(){
    if(submitted) return;
    box.innerHTML='<div class="loading">验证组件加载失败<br><button type="button" class="retry" id="retry">刷新重试</button></div>';
    var r=document.getElementById('retry');
    if(r){r.addEventListener('click',function(){location.reload();});}
  }

  var s=document.createElement('script');
  s.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  s.async=true;
  s.onload=function(){
    try{
      loaded=true;
      box.innerHTML='';
      turnstile.render(box,{
        sitekey:'${SITE_KEY}',
        theme:'light',
        language:'zh-cn',
        callback:function(){submit();},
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
