// Cloudflare Pages Function
// 访问验证已改为 Cloudflare 边缘的 WAF 托管质询（Managed Challenge），
// 这里只保留 *.pages.dev 到主域名的 302 跳转，避免同一访客被验证两次。
const CANONICAL = "https://iamx.cc.cd";

export async function onRequest(context) {
  const url = new URL(context.request.url);

  if (url.hostname.endsWith(".pages.dev")) {
    return Response.redirect(CANONICAL + url.pathname + url.search, 302);
  }

  return context.next();
}
