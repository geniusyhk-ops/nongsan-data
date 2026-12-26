// 지어낸 정산 문자와 작은 도구. 실제 농장·사람·계좌가 아니다
const SMS = "[Web발신]\n[가락공판장] 홍길동님 12/19 설향 특 8 30,000원 특 1 20,000원 기형 3 9,000원\n문의 02-555-0100 계좌 999-01-0000001";
const SECRETS = ["홍길동", "555-0100", "0000001"];
function csv(t) { const o = [[""]]; let q = false; t = t.replace(/^\ufeff/, ""); for (let i = 0; i < t.length; i++) { const c = t[i], r = o.at(-1); if (q) { if (c === '"') t[i + 1] === '"' ? ((r[r.length - 1] += '"'), i++) : (q = false); else r[r.length - 1] += c; } else if (c === '"') q = true; else if (c === ",") r.push(""); else if (c === "\r") { i++; o.push([""]); } else r[r.length - 1] += c; } if (o.at(-1).length === 1 && !o.at(-1)[0]) o.pop(); return o; }
module.exports = { SMS, SECRETS, csv };
