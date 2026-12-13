// Cloudflare Pages Function：用 Cloudflare Turnstile 原生组件做进站验证
const SITE_KEY = "0x4AAAAAAGtZ1SP4YNfO9JMl";
const COOKIE_NAME = "iamx_human";
const COOKIE_VALUE = "7d1f4c9ab6e35a02";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 7; // 7 天
const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const CANONICAL = "https://iamx.cc.cd";

export async function onRequest(context) {
  const request = context.request;
  const url = new URL(request.url);

  // 统一入口：pages.dev 域名跳转到主域名（Turnstile 组件只授权了主域名）
  if (url.hostname.endsWith(".pages.dev")) {
    return Response.redirect(CANONICAL + url.pathname + url.search, 302);
  }

  if (request.method === "POST" && url.searchParams.get("__check") === "1") {
    return handleSubmit(context, url);
  }

  if (hasCookie(request)) return context.next();

  return gateResponse(request, url, 200, "");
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
  let elapsed = 0;
  let alt = false;
  try {
    const form = await request.formData();
    token = String(form.get("cf-turnstile-response") || "");
    elapsed = Number(form.get("t")) || 0;
    alt = String(form.get("alt") || "") === "1";
  } catch (err) {
    token = "";
  }

  let pass = false;

  if (token && secret) {
    let result = { ok: false, codes: [] };
    try {
      result = await verifyToken(secret, token, request.headers.get("CF-Connecting-IP") || "");
    } catch (err) {
      result = { ok: false, codes: ["internal-error"] };
    }
    if (result.ok) {
      pass = true;
    } else if (isConfigError(result.codes)) {
      // 密钥或域名配置异常时降级，避免整站打不开
      pass = alt && elapsed >= 2000;
    }
  } else if (alt && elapsed >= 2000) {
    // 验证组件无法加载时的备用通道
    pass = true;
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

  return gateResponse(request, url, 403, "验证未通过，请重新点击验证");
}

function isConfigError(codes) {
  const list = codes || [];
  return (
    list.indexOf("invalid-input-secret") !== -1 ||
    list.indexOf("missing-input-secret") !== -1 ||
    list.indexOf("internal-error") !== -1
  );
}

async function verifyToken(secret, token, ip) {
  const body = new URLSearchParams();
  body.append("secret", secret);
  body.append("response", token);
  if (ip) body.append("remoteip", ip);

  const res = await fetch(VERIFY_URL, { method: "POST", body });
  const data = await res.json();
  return { ok: data.success === true, codes: data["error-codes"] || [] };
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

function gateResponse(request, url, status, message) {
  if (!isDocument(request)) {
    return new Response("需要先完成人机验证", {
      status: 403,
      headers: { "Content-Type": "text/plain; charset=UTF-8", "Cache-Control": "no-store" },
    });
  }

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
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b1120;color:#e5eaf3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;padding:24px}
.card{width:100%;max-width:440px;background:#161d2c;border:1px solid #26303f;border-radius:16px;padding:34px 30px 28px;text-align:center;box-shadow:0 24px 70px rgba(0,0,0,.5)}
.brand{font-size:14px;letter-spacing:.4px;color:#6f7f99;margin-bottom:20px}
h1{font-size:21px;margin:0 0 10px;font-weight:600;letter-spacing:.2px}
.tip{font-size:14px;line-height:1.7;color:#8fa0ba;margin:0 0 24px}
.warn{font-size:13px;color:#ffb4a2;margin:0 0 16px}
#cf-widget{display:flex;justify-content:center;min-height:65px}
.loading{font-size:13px;color:#6f7f99;padding:22px 0}
.alt{margin:16px 0 0;font-size:12px;color:#5f6d85}
.alt button{background:none;border:0;color:#7d8ca6;text-decoration:underline;cursor:pointer;font-size:12px;padding:0}
.foot{margin:18px 0 0;font-size:11px;color:#4d5a71}
</style>
</head>
<body>
<div class="card">
  <div class="brand">Iamx的博客</div>
  <h1>请验证您是真人</h1>
  <p class="tip">本网站需要确认访问者不是自动化程序。</p>
  ${tip}
  <form method="POST" action="${action}" id="f">
    <input type="hidden" name="t" id="t" value="0">
    <input type="hidden" name="alt" id="alt" value="">
    <div id="cf-widget"><div class="loading">正在加载验证组件…</div></div>
  </form>
  <p class="alt"><button type="button" id="altBtn">验证组件加载失败？点这里继续</button></p>
  <p class="foot">验证通过后 7 天内无需重复验证</p>
</div>
<script>
(function(){
  var start=Date.now();
  var form=document.getElementById('f');
  var t=document.getElementById('t');
  var alt=document.getElementById('alt');
  var box=document.getElementById('cf-widget');
  var loaded=false;
  var submitted=false;

  function submit(useAlt){
    if(submitted) return;
    submitted=true;
    t.value=String(Date.now()-start);
    if(useAlt) alt.value='1';
    form.submit();
  }

  window.onTurnstileError=function(){
    box.innerHTML='<div class="loading">验证组件加载失败，请点下方链接继续</div>';
  };

  document.getElementById('altBtn').addEventListener('click',function(){
    var d=Date.now()-start;
    if(d<2000){setTimeout(function(){submit(true);},2000-d);} else {submit(true);}
  });

  var s=document.createElement('script');
  s.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  s.async=true;
  s.onload=function(){
    try{
      loaded=true;
      box.innerHTML='';
      turnstile.render(box,{
        sitekey:'${SITE_KEY}',
        theme:'dark',
        language:'zh-cn',
        size:'normal',
        callback:function(){submit(false);},
        'error-callback':function(){window.onTurnstileError();}
      });
    }catch(e){window.onTurnstileError();}
  };
  s.onerror=function(){window.onTurnstileError();};
  document.head.appendChild(s);

  setTimeout(function(){ if(!loaded){window.onTurnstileError();} },8000);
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
