(() => {
  const CFG = window.SITE_CONFIG;
  const API = `https://api.github.com/repos/${CFG.owner}/${CFG.repo}`;
  const DATA_PATH = "data/events.json";
  const $ = (s) => document.querySelector(s);

  const state = {
    events: [],
    view: new Date(),
    token: sessionStorage.getItem("gh_token") || localStorage.getItem("gh_token"),
    isAdmin: false,
    imgCache: {}, // 방금 올린 사진: Pages 반영 전까지 로컬 미리보기
  };

  // ---------- 유틸 ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => { const [y, m, d] = s.split("-").map(Number); return { y, m, d }; };
  const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const today0 = () => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); };
  const daysBetween = (a, b) => Math.round((b - a) / 86400000);
  const b64enc = (str) => { let bin = ""; new TextEncoder().encode(str).forEach((b) => (bin += String.fromCharCode(b))); return btoa(bin); };
  const b64dec = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\n/g, "")), (c) => c.charCodeAt(0)));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const imgSrc = (p) => state.imgCache[p] || p;

  function toast(msg, ms = 3500) {
    const t = $("#toast");
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
  }

  // ---------- GitHub API ----------
  async function gh(path, opts = {}) {
    const res = await fetch(API + path, {
      ...opts,
      headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${state.token}`, ...(opts.headers || {}) },
    });
    if (!res.ok) {
      let msg = res.statusText;
      try { msg = (await res.json()).message || msg; } catch {}
      const err = new Error(`GitHub ${res.status}: ${msg}`); err.status = res.status; throw err;
    }
    return res.status === 204 ? null : res.json();
  }

  async function getFileSha(path) {
    try { return (await gh(`/contents/${path}?ref=${CFG.branch}`)).sha; }
    catch (e) { if (e.status === 404) return null; throw e; }
  }

  async function putFile(path, base64, message) {
    const sha = await getFileSha(path);
    return gh(`/contents/${path}`, {
      method: "PUT",
      body: JSON.stringify({ message, content: base64, branch: CFG.branch, ...(sha ? { sha } : {}) }),
    });
  }

  async function deleteFile(path, message) {
    const sha = await getFileSha(path);
    if (!sha) return;
    await gh(`/contents/${path}`, { method: "DELETE", body: JSON.stringify({ message, sha, branch: CFG.branch }) });
  }

  async function verifyAdmin(token) {
    const res = await fetch(API, { headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}` } });
    if (!res.ok) return false;
    const repo = await res.json();
    return !!(repo.permissions && (repo.permissions.push || repo.permissions.admin));
  }

  // ---------- 데이터 ----------
  async function loadEvents() {
    let data;
    if (state.isAdmin) {
      // 관리자는 저장소 최신본을 직접 읽음 (Pages 반영 지연 없음)
      try { data = JSON.parse(b64dec((await gh(`/contents/${DATA_PATH}?ref=${CFG.branch}`)).content)); }
      catch (e) { if (e.status !== 404) throw e; }
    }
    if (!data) {
      const res = await fetch(`${DATA_PATH}?t=${Date.now()}`);
      data = res.ok ? await res.json() : { events: [] };
    }
    state.events = data.events || [];
  }

  async function saveEvents(message) {
    const sorted = [...state.events].sort((a, b) => a.date.localeCompare(b.date));
    const json = JSON.stringify({ events: sorted }, null, 2) + "\n";
    await putFile(DATA_PATH, b64enc(json), message);
  }

  function resizeImage(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const max = CFG.imageMaxSize || 1600;
        const r = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        resolve(c.toDataURL("image/jpeg", 0.85));
      };
      img.onerror = () => reject(new Error(`이미지를 읽을 수 없습니다: ${file.name}`));
      img.src = URL.createObjectURL(file);
    });
  }

  async function uploadPhoto(file, date) {
    const dataUrl = await resizeImage(file);
    const path = `images/${date}-${uid()}.jpg`;
    await putFile(path, dataUrl.split(",")[1], `사진 추가: ${path}`);
    state.imgCache[path] = dataUrl;
    return path;
  }

  // ---------- 날짜 계산 ----------
  function eventsOn(y, m, d) { // m: 0-11
    return state.events.filter((e) => {
      const p = parse(e.date);
      if (!e.yearly) return p.y === y && p.m === m + 1 && p.d === d;
      if (y < p.y) return false;
      if (p.m === m + 1 && p.d === d) return true;
      return p.m === 2 && p.d === 29 && !isLeap(y) && m === 1 && d === 28; // 윤일 기념일
    });
  }

  function nextOccurrence(e) {
    const t = today0(); const p = parse(e.date);
    if (!e.yearly) { const d = new Date(p.y, p.m - 1, p.d); return d >= t ? d : null; }
    for (let y = Math.max(t.getFullYear(), p.y); ; y++) {
      const day = p.m === 2 && p.d === 29 && !isLeap(y) ? 28 : p.d;
      const d = new Date(y, p.m - 1, day);
      if (d >= t) return d;
    }
  }

  function badge(e, y) {
    const p = parse(e.date);
    if (e.yearly && y > p.y) return `${y - p.y}주년`;
    return "";
  }

  // ---------- 렌더 ----------
  function renderCalendar() {
    const y = state.view.getFullYear(), m = state.view.getMonth();
    $("#month-label").textContent = `${y}년 ${m + 1}월`;
    const first = new Date(y, m, 1).getDay();
    const days = new Date(y, m + 1, 0).getDate();
    const todayStr = ymd(new Date());
    let html = "";
    for (let i = 0; i < first; i++) html += `<div class="cell empty"></div>`;
    for (let d = 1; d <= days; d++) {
      const evs = eventsOn(y, m, d);
      const photo = evs.find((e) => e.photos && e.photos.length);
      const dateStr = `${y}-${pad(m + 1)}-${pad(d)}`;
      const dow = (first + d - 1) % 7;
      html += `<button class="cell${evs.length ? " has" : ""}${dateStr === todayStr ? " today" : ""}${dow === 0 ? " sun" : dow === 6 ? " sat" : ""}" data-date="${dateStr}">
        ${photo ? `<img class="cell-bg" src="${esc(imgSrc(photo.photos[0]))}" alt="" loading="lazy">` : ""}
        <span class="num">${d}</span>
        <span class="labels">${evs.slice(0, 2).map((e) => `<span class="label">${esc(e.title)}</span>`).join("")}${evs.length > 2 ? `<span class="more">+${evs.length - 2}</span>` : ""}</span>
      </button>`;
    }
    $("#grid").innerHTML = html;
  }

  function renderUpcoming() {
    const t = today0();
    const list = state.events
      .map((e) => ({ e, d: nextOccurrence(e) }))
      .filter((x) => x.d)
      .sort((a, b) => a.d - b.d)
      .slice(0, 6);
    $("#upcoming").innerHTML = list.length
      ? list.map(({ e, d }) => {
          const n = daysBetween(t, d);
          const b = badge(e, d.getFullYear());
          return `<li data-date="${ymd(d)}"><span class="dday${n === 0 ? " now" : ""}">${n === 0 ? "D-Day" : `D-${n}`}</span>
            <span class="u-title">${esc(e.title)}${b ? ` <small>${b}</small>` : ""}</span>
            <span class="u-date">${d.getMonth() + 1}월 ${d.getDate()}일</span></li>`;
        }).join("")
      : `<li class="empty-msg">등록된 기념일이 없습니다.</li>`;
  }

  function render() { renderCalendar(); renderUpcoming(); }

  function openDay(dateStr) {
    const { y, m, d } = parse(dateStr);
    const evs = eventsOn(y, m - 1, d);
    $("#day-title").textContent = `${y}년 ${m}월 ${d}일`;
    const t = today0();
    $("#day-body").innerHTML = evs.length
      ? evs.map((e) => {
          const since = daysBetween(new Date(parse(e.date).y, parse(e.date).m - 1, parse(e.date).d), t);
          const b = badge(e, y);
          return `<article class="event">
            <div class="ev-head"><h4>${esc(e.title)}</h4>${b ? `<span class="pill">${b}</span>` : ""}</div>
            <div class="ev-meta">${esc(e.date)}${since >= 0 ? ` · D+${since + 1}` : ""}</div>
            ${e.text ? `<p class="ev-text">${esc(e.text)}</p>` : ""}
            ${e.photos && e.photos.length ? `<div class="gallery">${e.photos.map((p) => `<img src="${esc(imgSrc(p))}" data-full alt="" loading="lazy">`).join("")}</div>` : ""}
            ${state.isAdmin ? `<button class="btn ghost small" data-edit="${esc(e.id)}">편집</button>` : ""}
          </article>`;
        }).join("")
      : `<p class="empty-msg">이 날짜에 기록된 기념일이 없습니다.</p>`;
    $("#day-add").hidden = !state.isAdmin;
    $("#day-add").dataset.date = dateStr;
    $("#day-dialog").showModal();
  }

  // ---------- 편집 ----------
  let editing = null; // { id|null, photos: [], removed: [] }

  function openEditor(ev, date) {
    const f = $("#edit-form");
    f.reset();
    editing = { id: ev ? ev.id : null, photos: ev ? [...(ev.photos || [])] : [], removed: [] };
    $("#edit-title").textContent = ev ? "기념일 편집" : "기념일 추가";
    f.date.value = ev ? ev.date : date || ymd(new Date());
    f.title.value = ev ? ev.title : "";
    f.text.value = ev ? ev.text || "" : "";
    f.yearly.checked = ev ? !!ev.yearly : true;
    $("#edit-delete").hidden = !ev;
    $("#edit-status").textContent = "";
    renderEditPhotos();
    $("#day-dialog").close();
    $("#edit-dialog").showModal();
  }

  function renderEditPhotos() {
    $("#edit-photos").innerHTML = editing.photos.map((p, i) =>
      `<div class="thumb"><img src="${esc(imgSrc(p))}" alt=""><button type="button" data-rm="${i}" aria-label="사진 제거">×</button></div>`).join("");
  }

  function setBusy(busy, msg = "") {
    $("#edit-status").textContent = msg;
    $("#edit-form").querySelectorAll("button, input, textarea").forEach((el) => (el.disabled = busy));
  }

  async function submitEditor() {
    const f = $("#edit-form");
    const date = f.date.value, title = f.title.value.trim();
    if (!date || !title) return;
    const files = [...f.files.files];
    try {
      setBusy(true, "저장 중…");
      const newPaths = [];
      for (let i = 0; i < files.length; i++) {
        setBusy(true, `사진 업로드 중 (${i + 1}/${files.length})…`);
        newPaths.push(await uploadPhoto(files[i], date));
      }
      for (const p of editing.removed) { setBusy(true, "삭제한 사진 정리 중…"); await deleteFile(p, `사진 삭제: ${p}`); }
      const ev = { id: editing.id || uid(), date, title, text: f.text.value.trim(), photos: [...editing.photos, ...newPaths], yearly: f.yearly.checked };
      setBusy(true, "기념일 저장 중…");
      await loadEvents(); // 최신본 기준으로 병합
      const idx = state.events.findIndex((e) => e.id === ev.id);
      if (idx >= 0) state.events[idx] = ev; else state.events.push(ev);
      await saveEvents(`${idx >= 0 ? "기념일 수정" : "기념일 추가"}: ${date} ${title}`);
      setBusy(false);
      $("#edit-dialog").close();
      state.view = new Date(parse(date).y, parse(date).m - 1, 1);
      render();
      toast("저장 완료! 사이트 반영까지 1~2분 걸릴 수 있어요.");
    } catch (e) {
      setBusy(false, `실패: ${e.message}`);
    }
  }

  async function deleteEvent() {
    const ev = state.events.find((e) => e.id === editing.id);
    if (!ev || !confirm(`"${ev.title}" 기념일과 사진을 삭제할까요?`)) return;
    try {
      setBusy(true, "삭제 중…");
      for (const p of [...(ev.photos || []), ...editing.removed]) await deleteFile(p, `사진 삭제: ${p}`);
      await loadEvents();
      state.events = state.events.filter((e) => e.id !== ev.id);
      await saveEvents(`기념일 삭제: ${ev.date} ${ev.title}`);
      setBusy(false);
      $("#edit-dialog").close();
      render();
      toast("삭제했습니다.");
    } catch (e) {
      setBusy(false, `실패: ${e.message}`);
    }
  }

  // ---------- 관리자 ----------
  function setAdminUI() {
    $("#admin-badge").hidden = !state.isAdmin;
    $("#btn-add").hidden = !state.isAdmin;
    $("#btn-logout").hidden = !state.isAdmin;
    $("#btn-login").hidden = state.isAdmin;
  }

  async function login(token, remember) {
    if (!(await verifyAdmin(token))) throw new Error("이 저장소에 쓰기 권한이 없는 토큰입니다.");
    state.token = token; state.isAdmin = true;
    (remember ? localStorage : sessionStorage).setItem("gh_token", token);
  }

  function logout() {
    state.token = null; state.isAdmin = false;
    localStorage.removeItem("gh_token"); sessionStorage.removeItem("gh_token");
    setAdminUI(); render();
    toast("로그아웃했습니다.");
  }

  // ---------- 이벤트 바인딩 ----------
  document.addEventListener("click", (ev) => {
    const t = ev.target;
    if (t.closest("[data-close]")) t.closest("dialog").close();
    const cell = t.closest(".cell[data-date], #upcoming li[data-date]");
    if (cell) openDay(cell.dataset.date);
    if (t.matches("[data-edit]")) openEditor(state.events.find((e) => e.id === t.dataset.edit));
    if (t.matches("[data-full]")) { $("#lightbox img").src = t.src; $("#lightbox").showModal(); }
    if (t.matches("[data-rm]")) { editing.removed.push(...editing.photos.splice(+t.dataset.rm, 1)); renderEditPhotos(); }
    if (t.id === "lightbox") t.close();
  });

  $("#prev").onclick = () => { state.view = new Date(state.view.getFullYear(), state.view.getMonth() - 1, 1); renderCalendar(); };
  $("#next").onclick = () => { state.view = new Date(state.view.getFullYear(), state.view.getMonth() + 1, 1); renderCalendar(); };
  $("#today").onclick = () => { state.view = new Date(); renderCalendar(); };
  $("#btn-add").onclick = () => openEditor(null);
  $("#day-add").onclick = (e) => openEditor(null, e.target.dataset.date);
  $("#btn-login").onclick = () => { $("#login-status").textContent = ""; $("#login-dialog").showModal(); };
  $("#btn-logout").onclick = logout;
  $("#edit-form").addEventListener("submit", (e) => { e.preventDefault(); submitEditor(); });
  $("#edit-delete").onclick = deleteEvent;
  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    $("#login-status").textContent = "확인 중…";
    try {
      await login(f.token.value.trim(), f.remember.checked);
      f.reset(); $("#login-dialog").close();
      setAdminUI(); await loadEvents(); render();
      toast("관리자로 로그인했습니다.");
    } catch (err) { $("#login-status").textContent = err.message; }
  });

  // ---------- 시작 ----------
  (async () => {
    document.title = CFG.title;
    $("#site-title").textContent = CFG.title;
    if (state.token) {
      try { state.isAdmin = await verifyAdmin(state.token); } catch {}
      if (!state.isAdmin) { localStorage.removeItem("gh_token"); sessionStorage.removeItem("gh_token"); state.token = null; }
    }
    setAdminUI();
    try { await loadEvents(); } catch (e) { toast(`데이터를 불러오지 못했습니다: ${e.message}`); }
    render();
  })();
})();
