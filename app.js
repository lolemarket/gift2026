"use strict";
const page = document.body.dataset.page, main = document.querySelector("#main");
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const norm = s => String(s).normalize("NFKC").toLowerCase().replace(/\s+/g, "");
const mem = {
  get(k){ try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v){ try { localStorage.setItem(k, v); } catch {} }
};
/* 每支手機一組代碼：送出後斷線再按一次，會拿回同一個編號 */
let token = mem.get("gift-token");
if (!token){
  token = Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, "0")).join("");
  mem.set("gift-token", token);
}
/* 記住這支手機登記的編號，忘記截圖也找得到 */
const mineKey = s => "gift-mine-" + (s.test ? "test-" : "") + s.day;
const mine = s => { try { return JSON.parse(mem.get(mineKey(s))); } catch { return null; } };

async function call(action, data = {}, tries = 3){
  if (!API_URL) throw new Error("還沒設定後端網址（config.js）。");
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), 35000);
  let j;
  try {
    const r = await fetch(API_URL, {method:"POST", credentials:"omit", headers:{"Content-Type":"text/plain;charset=utf-8"}, body:JSON.stringify({action, token, ...data}), signal:stop.signal});
    j = await r.json();
  } catch { j = {ok:false, busy:true, error:"連線不穩，請再按一次。還是不行請洽服務台。"}; }
  finally { clearTimeout(t); }
  /* 忙線或斷線時自動重試；同一支手機重送不會拿到兩個編號 */
  if (!j.ok && j.busy && tries > 1){
    await new Promise(f => setTimeout(f, 800 + Math.random() * 1500));
    return call(action, data, tries - 1);
  }
  if (!j.ok) throw new Error(j.error);
  if ("test" in j) $("#test").hidden = !j.test;
  return j;
}
function box(title, text){
  main.innerHTML = `<h1>${title}</h1><p>${esc(text)}</p><button type="button" class="go" id="again">重新整理</button><img class="snail" src="snail.webp" alt="">`;
  $("#again").onclick = start;
}

/* ---------- 選品牌的共用表單 ---------- */
function form({title, intro, list, needNo, preset, button, submit}){
  let pick = null, busy = false;
  main.innerHTML = `<h1>${title}</h1><p>${intro}</p>
    <label for="q">你是誰</label><div id="who"></div>
    ${needNo ? '<label for="no">你的禮物編號</label><input id="no" inputmode="numeric" maxlength="3" autocomplete="off">' : ""}
    <button type="button" class="go" id="go" disabled>${button}</button><p class="err" id="err" hidden></p>`;
  const who = $("#who"), go = $("#go"), no = $("#no"), err = $("#err");
  const num = () => no ? no.value.normalize("NFKC").trim() : "";
  const check = () => { go.disabled = busy || !pick || (needNo && !/^\d+$/.test(num())); };
  const choose = b => {
    pick = b; err.hidden = true;
    who.innerHTML = `<div class="picked"><span>${esc(b.booth)}　${esc(b.name)}</span><button type="button" class="link">重選</button></div>`;
    who.querySelector("button").onclick = () => { if (!busy) search(); };
    check();
  };
  const search = () => {
    pick = null; check();
    who.innerHTML = '<input id="q" placeholder="輸入品牌名稱或攤位編號" autocomplete="off"><button type="button" class="link" id="out">我不在名單上</button><ul class="opts" id="opts"></ul>';
    $("#out").onclick = () => { if (!busy){ guest(""); $("#q").focus(); } };
    const q = $("#q"), opts = $("#opts");
    const show = () => {
      const k = norm(q.value), hit = list.filter(b => norm(b.name + "|" + b.booth).includes(k));
      opts.innerHTML = hit.map(b => `<li><button type="button" data-id="${esc(b.id)}"><b>${esc(b.booth)}</b>${esc(b.name)}</button></li>`).join("") || "<li><p>找不到這個品牌。沒有出攤的朋友，請按上方「我不在名單上」。</p></li>";
    };
    q.oninput = show; show();
    opts.onclick = e => { const b = e.target.closest("[data-id]"); if (b) choose(list.find(x => x.id === b.dataset.id)); };
  };
  /* 不在出攤名單上的朋友：自己填名稱 */
  const guest = name => {
    pick = null;
    who.innerHTML = `<input id="q" maxlength="20" placeholder="${needNo ? "登記時填的名稱" : "你的名稱或品牌"}" autocomplete="off"><p class="hint">${needNo ? "要和登記時填的一樣。" : "抽到你禮物的人會看到這個名稱。"}</p><button type="button" class="link">改從品牌名單選</button>`;
    const q = $("#q");
    q.value = name;
    q.oninput = () => { const v = q.value.trim(); pick = v ? {guest:v} : null; err.hidden = true; check(); };
    who.querySelector("button").onclick = () => { if (!busy) search(); };
    q.oninput();
  };
  search();
  if (no) no.oninput = check;
  const p = preset && list.find(b => b.id === preset.id);
  if (p || (preset && preset.guest)){
    if (no) no.value = preset.no;
    if (p) choose(p); else guest(preset.guest);
  }
  go.onclick = async () => {
    if (busy) return;
    busy = true; check(); err.hidden = true; go.textContent = "處理中，請稍等";
    try { await submit(pick, Number(num())); }
    catch (e){ err.textContent = e.message; err.hidden = false; busy = false; go.textContent = button; check(); }
  };
}
const ident = b => b.guest ? {guest:b.guest} : {id:b.id};
const sorted = s => s.brands.sort((a, b) => a.booth.localeCompare(b.booth));

/* ---------- A：交禮物 ---------- */
async function give(another){
  const s = await call("status"), m = mine(s);
  if (m && s.mine.includes(m.no) && another !== true) return ticket(m, s);
  if (s.phase !== "收件") return box("交換禮物登記", {"未開始":"今天 13:00 開始收禮物，15:00 截止。", "非活動日":"交換禮物在 12/25–27 每天 13:00–15:00 收件。"}[s.phase] || "今天的收件已在 15:00 截止。有登記的朋友，17:00–18:00 記得來抽禮物。");
  form({title:"交換禮物登記", intro:`12/${esc(s.day)} 場，15:00 截止。三天限參加一次，沒有出攤也可以參加。`, list:sorted(s), button:"領取禮物編號",
    submit: async b => {
      const r = await call("register", ident(b)), m = {...ident(b), no:r.no, name:r.name};
      mem.set(mineKey(s), JSON.stringify(m)); ticket(m, s);
    }});
}
function ticket(m, s){
  main.innerHTML = `<h1>登記完成</h1><div class="ticket"><p>你的禮物編號</p><span class="n">${esc(m.no)}</span><p class="who">${esc(m.name)}</p></div>
    <p><strong>請把這個畫面給工作人員看</strong>，編號會寫在禮物上。</p>
    <p>先截圖留著。17:00–18:00 來抽禮物時要用這個編號，沒來領的禮物保留到 18:00。</p>
    ${s.phase === "收件" ? '<button type="button" class="link" id="more">用這支手機幫別人登記</button>' : ""}`;
  if ($("#more")) $("#more").onclick = () => give(true).catch(e => box("暫時連不上", e.message));
}

/* ---------- B：抽禮物 ---------- */
async function draw(){
  const s = await call("status");
  if (s.phase !== "抽獎") return box("抽禮物", {"結束":"今天的抽獎已在 18:00 結束，請洽服務台。", "非活動日":"抽獎在 12/25–27 每天 17:00–18:00。"}[s.phase] || "今天 17:00 開始抽禮物，18:00 結束。");
  form({title:"抽禮物", intro:`12/${esc(s.day)} 場，18:00 結束。`, list:sorted(s).filter(b => s.joined.includes(b.id)), needNo:true, preset:mine(s), button:"抽獎",
    submit: async (b, no) => {
      const r = await call("draw", {...ident(b), no});
      main.innerHTML = '<div class="wait"><img class="snail shuffle" src="snail.webp" alt=""><p>正在翻找你的禮物</p></div>';
      await new Promise(f => setTimeout(f, 1500));
      main.innerHTML = `<h1>抽到了！</h1><div class="ticket"><p>禮物編號</p><span class="n">${esc(r.no)}</span><p>${r.booth ? "提供禮物的品牌" : "提供禮物的朋友"}</p><p class="who">${esc(r.giver)}</p>${r.booth ? `<p>攤位 ${esc(r.booth)}</p>` : ""}</div>
        <p><strong>${esc(r.me)}</strong>，請把這個畫面給服務台的工作人員看，領取禮物。</p>`;
      scrollTo(0, 0);
    }});
}

/* ---------- 工作台 ---------- */
let pin = "", find = "";
const at = b => `（${esc(b || "名單外")}）`;
async function staff(){
  main.innerHTML = '<h1>交換禮物工作台</h1><form id="f"><label for="pin">工作人員密碼</label><input id="pin" type="password" inputmode="numeric" autocomplete="off"><button class="go">進入</button><p class="err" id="err" hidden></p></form>';
  $("#f").onsubmit = async e => {
    e.preventDefault();
    const b = $("#f .go"), er = $("#err"); b.disabled = true; pin = $("#pin").value.trim();
    try { board(await call("staff", {pin})); } catch (x){ er.textContent = x.message; er.hidden = false; b.disabled = false; }
  };
}
function board(s){
  const paired = s.list.some(g => g.to), took = s.list.filter(g => g.taken).length;
  main.innerHTML = `<h1>${s.day ? `12/${esc(s.day)} ` : ""}交換禮物</h1>
    <div class="bar"><p>階段：<strong>${esc(s.phase)}</strong>，共 ${s.list.length} 份${paired ? `，已領 ${took} 份，未領 ${s.list.length - took} 份` : ""}</p>
    <button type="button" class="btn" id="re">更新</button><button type="button" class="btn" id="pr">列印</button></div>
    <input class="find" id="find" placeholder="找禮物編號或名稱" aria-label="找禮物編號或名稱" value="${esc(find)}"><p class="err" id="err" hidden></p><div id="rows"></div>`;
  const rows = $("#rows"), err = $("#err");
  const show = () => {
    const k = norm(find), hit = s.list.filter(g => !k || (/^\d+$/.test(k) ? String(g.no) === k : norm(g.giver + "|" + g.to).includes(k)));
    rows.innerHTML = hit.map(g => `<div class="g${g.taken ? " done" : ""}"><span class="no">${g.no}</span><div>${paired
      ? `<strong>給 ${esc(g.to)}</strong>${at(g.toBooth)}<small>由 ${esc(g.giver)}${at(g.giverBooth)}提供。${g.taken ? `${esc(g.taken)} 已領取` : g.drawn ? "已抽，等待領取" : "還沒來抽"}</small>`
      : `<strong>${esc(g.giver)}</strong>${at(g.giverBooth)}`}</div>${paired
      ? `<button type="button" class="btn${g.taken ? "" : " main"}" data-op="${g.taken ? "untake" : "take"}" data-no="${g.no}">${g.taken ? "改回未領" : "確認領取"}</button>`
      : `<button type="button" class="btn" data-op="cancel" data-no="${g.no}">取消登記</button>`}</div>`).join("") || "<p>沒有符合的資料。</p>";
  };
  show();
  const lock = on => main.querySelectorAll(".btn").forEach(b => b.disabled = on);
  const run = async d => { lock(true);
    try { board(await call("staff", {pin, ...d})); }
    catch (x){ err.textContent = x.message; err.hidden = false; lock(false); err.scrollIntoView({block:"center"}); } };
  $("#find").oninput = e => { find = e.target.value; show(); };
  $("#re").onclick = () => run({});
  $("#pr").onclick = () => { find = ""; $("#find").value = ""; show(); print(); };
  rows.onclick = e => {
    const b = e.target.closest("[data-op]"); if (!b) return;
    if (b.dataset.op === "cancel" && !b.dataset.sure){ b.dataset.sure = "1"; b.textContent = "再按一次取消"; return; }
    run({op:b.dataset.op, no:Number(b.dataset.no)});
  };
}

async function start(){
  main.innerHTML = '<p class="wait">載入中</p>';
  try { await {give, draw, staff}[page](); } catch (e){ box("暫時連不上", e.message); }
}
start();
