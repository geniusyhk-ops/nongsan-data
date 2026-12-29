// Cloudflare Worker "nongsan-wake". 예약(Cron Trigger) */10 21-23,0-5 * * * (한국 시간 06~14시, 10분마다)에 Render 무료 서버를 깨운다.
// 받을지 말지는 서버(ops/wake_server.py)가 정한다. 키는 필요 없다. 무료 서버는 깨어나는 데 1분쯤 걸린다
export default {
  async scheduled() { const r = await fetch("https://nongsan-live.onrender.com/wake"); console.log(r.status, await r.text()); },
};
