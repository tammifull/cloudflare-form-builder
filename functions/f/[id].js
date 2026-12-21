// /f/<id> は静的な器（form.html）を返すだけ。中身はブラウザが API から取って描く。
export async function onRequestGet({ request, env }) {
  const url = new URL('/form', request.url);
  return env.ASSETS.fetch(new Request(url, request));
}
