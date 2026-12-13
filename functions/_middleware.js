// Cloudflare Pages Function: 访问前需要点击"我是真人"按钮确认
const COOKIE_NAME = "iamx_human";
const COOKIE_VALUE = "7d1f4c9ab6e35a02";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 7; // 7 天
const MIN_ELAPSED_MS = 900; // 至少停留 0.9 秒，挡住最简单的脚本直接提交

export async function onRequest(context) {
  const request = context.request;
  const url = new URL(request.url);

  // 提交验证
  if (request.method === "POST" && url.searchParams.get("__check") === "1") {
    let elapsed = 0;
    try {
      const form = await request.formData();
      elapsed = Number(form.get("t")) || 0;
    } catch (err) {
      elapsed = 0;
    }
    let target = url.searchParams.get("next") || "/";
    if (!target.startsWith("/") || target.startsWith("//")) target = "/";
    if (elapsed >= MIN_ELAPSED_MS) {
      return new Response(null, {
        status: 303,
        headers: {
          Location: target,
          "Set-Cookie":
            COOKIE_NAME + "=" + COOKIE_VALUE +
            "; Path=/; Max-Age=" + COOKIE_MAX_AGE +
            "; HttpOnly; Secure; SameSite=Lax",
          "Cache-Control": "no-store"
        }
      });
    }
    return gateResponse(request, url, 403);
  }

  // 已通过验证
  const cookieHeader = request.headers.get("Cookie") || "";
  const verified = cookieHeader.split(";").some(function (part) {
    return part.trim() === COOKIE_NAME + "=" + COOKIE_VALUE;
  });
  if (verified) return context.next();

  return gateResponse(request, url, 200);
}

function isDocument(request) {
  const accept = request.headers.get("Accept") || "";
  const dest = request.headers.get("Sec-Fetch-Dest") || "";
  return accept.indexOf("text/html") !== -1 || dest === "document";
}

function gateResponse(request, url, status) {
  if (!isDocument(request)) {
    return new Response("需要先完成人机验证", {
      status: 403,
      headers: { "Content-Type": "text/plain; charset=UTF-8", "Cache-Control": "no-store" },
    });
  }

  const next = url.pathname + url.search;
  const action =
    escapeHtml(url.pathname) + "?__check=1&next=" + encodeURIComponent(next);

  const html = "<!DOCTYPE html>\n" +
    "<html lang=\"zh-CN\">\n" +
    "<head>\n" +
    "<meta charset=\"utf-8\">\n" +
    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n" +
    "<meta name=\"robots\" content=\"noindex,nofollow\">\n" +
    "<title>人机验证 · Iamx的博客</title>\n" +
    "<style>\n" +
    "*{box-sizing:border-box}\n" +
    "body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0f172a;color:#e5eaf3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;padding:24px}\n" +
    ".card{width:100%;max-width:420px;background:#1b2333;border:1px solid #2b3548;border-radius:16px;padding:36px 30px;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.45)}\n" +
    ".brand{font-size:15px;letter-spacing:.5px;color:#7c8aa5;margin-bottom:22px}\n" +
    "h1{font-size:22px;margin:0 0 12px;font-weight:600}\n" +
    ".tip{font-size:14px;line-height:1.7;color:#93a1b9;margin:0 0 26px}\n" +
    "button{width:100%;padding:14px 20px;font-size:16px;font-weight:600;color:#fff;background:#f6821f;border:0;border-radius:10px;cursor:pointer;transition:background .15s,transform .15s}\n" +
    "button:hover{background:#ff9333}\n" +
    "button:active{transform:scale(.99)}\n" +
    "button[disabled]{background:#3a4356;cursor:default}\n" +
    ".foot{margin:20px 0 0;font-size:12px;color:#63718a}\n" +
    "</style>\n" +
    "</head>\n" +
    "<body>\n" +
    "<div class=\"card\">\n" +
    "  <div class=\"brand\">Iamx的博客</div>\n" +
    "  <h1>请验证您是真人</h1>\n" +
    "  <p class=\"tip\">本网站需要确认访问者不是自动化程序。<br>点击下方按钮即可继续访问。</p>\n" +
    "  <form method=\"POST\" action=\"" + action + "\" id=\"f\">\n" +
    "    <input type=\"hidden\" name=\"t\" id=\"t\" value=\"0\">\n" +
    "    <button type=\"submit\" id=\"btn\">我是真人</button>\n" +
    "  </form>\n" +
    "  <p class=\"foot\">验证通过后 7 天内无需重复验证</p>\n" +
    "</div>\n" +
    "<script>\n" +
    "(function(){\n" +
    "  var start=Date.now();\n" +
    "  var form=document.getElementById('f');\n" +
    "  var btn=document.getElementById('btn');\n" +
    "  var t=document.getElementById('t');\n" +
    "  form.addEventListener('submit',function(ev){\n" +
    "    var d=Date.now()-start;\n" +
    "    t.value=String(d);\n" +
    "    if(d<900){ev.preventDefault();setTimeout(function(){form.submit();},900-d);}\n" +
    "  });\n" +
    "})();\n" +
    "</script>\n" +
    "</body>\n" +
    "</html>";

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
