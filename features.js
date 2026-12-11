// GibNet add-on: load AFTER the main script in index.html
(() => {
  if (!db) return;
  const EMOJIS = ["🔥", "💀", "😂", "😮"];
  document.head.insertAdjacentHTML("beforeend", `<style>
    .btn.btn-secondary { color: var(--text) !important; }
    html[data-theme="owner-custom"] .btn-secondary { background: var(--surface-2); }
    html[data-theme="owner-custom"] .btn:not(.btn-secondary) { color: var(--on-yellow) !important; }
    .notif-item { background: var(--surface-2); color: var(--text); }
    .notif-item.unread { border-color: var(--pink); }
    .post-card.gib-god { box-shadow: 0 0 0 3px #ffd84d, 0 0 22px #a855f7 !important; }
    .gib-row { display:flex; flex-wrap:wrap; gap:8px; margin-top:10px; }
    .gib-poll { display:grid; gap:8px; margin-top:12px; }
    .gib-poll button, .gib-row button { border:2px solid var(--outline); border-radius:10px; padding:6px 12px; color:var(--text); background:var(--surface-2); }
    .gib-poll button { text-align:left; }
    .gib-poll button.on, .gib-row button.on { background:var(--violet); color:var(--on-violet); }
    .gib-chaos .post-card { animation: gibWobble 1.6s ease-in-out infinite alternate !important; }
    .gib-chaos .post-card:nth-child(even) { animation-direction: alternate-reverse !important; }
    .gib-chaos .logo-mark { animation: gibSpin 1.2s linear infinite; }
    .gib-chaos .nav .ico, .gib-chaos .avatar { display:inline-grid; animation: gibBounce .7s ease-in-out infinite alternate; }
    .gib-chaos #pageHeading { animation: gibWobble .5s ease-in-out infinite alternate; }
    @keyframes gibWobble { from { transform: rotate(-2.5deg); } to { transform: rotate(2.5deg); } }
    @keyframes gibSpin { to { transform: rotate(360deg); } }
    @keyframes gibBounce { to { transform: translateY(-7px) rotate(10deg); } }
  </style>`);

  // chaos: flying emojis
  setInterval(() => {
    if (!shared.chaos || document.hidden || settings.reduceMotion || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const bit = document.createElement("span");
    const icons = ["🤡", "🐸", "💀", "🍕", "🦆", "🔥", "👽", "🧀"];
    bit.className = "gibnet-confetti";
    bit.textContent = icons[Math.floor(Math.random() * icons.length)];
    bit.style.left = Math.random() * 90 + "vw";
    bit.style.fontSize = 28 + Math.random() * 40 + "px";
    document.body.appendChild(bit);
    setTimeout(() => bit.remove(), 2600);
  }, 350);

  const chaosButton = $("ownerChaosOn").cloneNode(true); // drops the old color handler
  $("ownerChaosOn").replaceWith(chaosButton);
  chaosButton.addEventListener("click", () => {
    if (!ownerFunUpdate(data => { data.chaos = true; })) return;
    $("ownerChaosStatus").textContent = "Chaos Mode unleashed!";
  });

  const login = () => { openAuthModal(); showMessage("authMessage", "Log in first."); };

  // ---------- Shared owner powers ----------
  let shared = { badges: {} };
  function burst() {
    if (settings.reduceMotion || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (let i = 0; i < 48; i++) {
      const bit = document.createElement("span");
      bit.className = "gibnet-confetti";
      bit.textContent = ["🎉", "✨", "🌟", "💜", "🎊", "⭐"][i % 6];
      bit.style.left = Math.random() * 100 + "vw";
      bit.style.animationDelay = Math.random() * 0.8 + "s";
      bit.style.fontSize = 16 + Math.random() * 18 + "px";
      document.body.appendChild(bit);
      setTimeout(() => bit.remove(), 3200);
    }
  }
  $("ownerConfetti").addEventListener("click", async () => {
    if (!isOwner()) return;
    const at = new Date().toISOString();
    localStorage.setItem("gibnet-confetti-seen", String(Date.parse(at)));
    const { error } = await db.from("site_settings").update({ confetti_at: at }).eq("id", 1);
    if (error) alert("Confetti not sent to everyone: " + error.message);
  });
  readOwnerFun = () => ({ ...shared, badges: { ...shared.badges }, chaos: shared.chaos });

  async function loadShared() {
    const [s, b] = await Promise.all([
      db.from("site_settings").select("*").eq("id", 1).maybeSingle(),
      db.from("user_badges").select("badge, profiles(username)")
    ]);
    if (s.error || b.error) return console.error(s.error || b.error);
    const d = s.data || {};
    shared = {
      owner_id: d.owner_id, chaos: d.chaos, godMode: d.god_mode, announcement: d.announcement, spotlight: d.spotlight,
      event: d.event_title ? { title: d.event_title, description: d.event_description } : undefined,
      badges: Object.fromEntries(b.data.map(r => [r.profiles.username.toLowerCase(), r.badge]))
    };
    applyOwnerFun();
    const at = Date.parse(d.confetti_at) || 0;
    if (at && String(at) !== localStorage.getItem("gibnet-confetti-seen")) {
      localStorage.setItem("gibnet-confetti-seen", String(at));
      if (Date.now() - at < 120000) burst();
    }
  }

  async function saveShared(next, old) {
    const { error } = await db.from("site_settings").update({
      chaos: next.chaos || null, god_mode: !!next.godMode, announcement: next.announcement || null, spotlight: next.spotlight || null,
      event_title: next.event?.title || null, event_description: next.event?.description || null
    }).eq("id", 1).select().single();
    if (error) throw error;
    if (Object.keys(old.badges).length && !Object.keys(next.badges).length) {
      const r = await db.from("user_badges").delete().not("user_id", "is", null);
      if (r.error) throw r.error;
    }
    for (const [name, badge] of Object.entries(next.badges)) {
      if (old.badges[name] === badge) continue;
      const p = await db.from("profiles").select("id").eq("username", name).single();
      if (p.error) throw new Error("No user called @" + name);
      const r = await db.from("user_badges").upsert({ user_id: p.data.id, badge });
      if (r.error) throw r.error;
    }
  }

  ownerFunUpdate = mutator => {
    if (!isOwner()) return null;
    const old = readOwnerFun(), next = readOwnerFun();
    mutator(next);
    shared = next;
    applyOwnerFun();
    saveShared(next, old).catch(e => { alert("Not saved for everyone: " + e.message); loadShared(); });
    return next;
  };

  const baseApply = applyOwnerFun;
  applyOwnerFun = () => {
    const chaos = shared.chaos;
    shared.chaos = undefined;
    baseApply();
    shared.chaos = chaos;
    document.documentElement.classList.toggle("gib-chaos", !!shared.chaos);
    document.documentElement.classList.remove("gibnet-god-mode");
    document.querySelectorAll("#posts .post-card[data-post-id]").forEach(card => {
      const author = card.querySelector("[data-profile-id]");
      card.classList.toggle("gib-god", !!shared.godMode && author?.dataset.profileId === shared.owner_id);
      card.classList.toggle("gibnet-spotlight", card.dataset.postId === shared.spotlight);
      const row = card.querySelector(".post-name-row");
      if (!row) return;
      row.querySelector(".user-custom-badge")?.remove();
      const handle = card.querySelector(".post-meta small")?.textContent.split(" ")[0].slice(1).toLowerCase();
      row.insertAdjacentHTML("beforeend", customBadgeHTML({ username: handle }));
    });
  };

  // ---------- Reactions and polls ----------
  async function decorate() {
    applyOwnerFun();
    const cards = [...document.querySelectorAll("#posts .post-card[data-post-id]")];
    if (!cards.length) return;
    const ids = cards.map(c => c.dataset.postId);
    const [r, p, v] = await Promise.all(["reactions", "polls", "poll_votes"].map(t =>
      db.from(t).select("*").in("post_id", ids).limit(5000)));
    cards.forEach(card => draw(card, r.data || [], p.data || [], v.data || []));
  }

  function draw(card, reactions, polls, votes) {
    const id = card.dataset.postId, me = currentUser?.id;
    card.querySelectorAll(".gib-row, .gib-poll").forEach(el => el.remove());
    const actions = card.querySelector(".post-actions");
    const poll = polls.find(p => p.post_id === id);
    if (poll) {
      const mine = votes.filter(v => v.post_id === id);
      actions.insertAdjacentHTML("beforebegin", `<div class="gib-poll">${poll.options.map((o, i) => {
        const n = mine.filter(v => v.choice === i).length;
        const on = mine.some(v => v.user_id === me && v.choice === i);
        return `<button type="button" class="${on ? "on" : ""}" data-vote="${i}">${escapeHTML(o)} (${n}, ${mine.length ? Math.round(n / mine.length * 100) : 0}%)</button>`;
      }).join("")}</div>`);
    }
    actions.insertAdjacentHTML("afterend", `<div class="gib-row">${EMOJIS.map(e => {
      const list = reactions.filter(x => x.post_id === id && x.emoji === e);
      const on = list.some(x => x.user_id === me);
      return `<button type="button" class="${on ? "on" : ""}" data-emoji="${e}" aria-pressed="${on}">${e} ${list.length || ""}</button>`;
    }).join("")}</div>`);
  }

  $("posts").addEventListener("click", async e => {
    const button = e.target.closest("[data-emoji], [data-vote]");
    if (!button) return;
    if (!currentUser) return login();
    const post_id = button.closest(".post-card").dataset.postId, user_id = currentUser.id;
    button.disabled = true;
    let result;
    if (button.dataset.vote !== undefined) {
      result = await db.from("poll_votes").upsert({ post_id, user_id, choice: Number(button.dataset.vote) });
    } else {
      const row = { post_id, user_id, emoji: button.dataset.emoji };
      result = button.classList.contains("on")
        ? await db.from("reactions").delete().match(row)
        : await db.from("reactions").insert(row);
    }
    if (result.error) alert(result.error.message);
    decorate();
  });
  new MutationObserver(decorate).observe($("posts"), { childList: true });

  // ---------- Poll composer ----------
  document.querySelector(".composer-bar").insertAdjacentHTML("beforebegin",
    `<div class="gib-poll" id="pollFields" hidden>${[1, 2, 3, 4].map(n =>
      `<input maxlength="60" placeholder="Option ${n}${n > 2 ? " (optional)" : ""}">`).join("")}</div>`);
  const fields = $("pollFields");
  fields.style.display = "none";
  $("characterCount").insertAdjacentHTML("beforebegin", '<button type="button" class="small-button" id="pollToggle">📊 Poll</button>');
  $("pollToggle").onclick = () => {
    fields.hidden = !fields.hidden;
    fields.style.display = fields.hidden ? "none" : "grid";
  };

  const latestId = async () => (await db.from("posts").select("id").eq("user_id", currentUser.id)
    .order("created_at", { ascending: false }).limit(1)).data?.[0]?.id;

  const publish = $("publishButton").cloneNode(true); // drops the old click handler
  $("publishButton").replaceWith(publish);
  publish.addEventListener("click", async () => {
    if (fields.hidden || !currentUser) return createPost();
    const options = [...fields.querySelectorAll("input")].map(i => i.value.trim()).filter(Boolean);
    if (options.length < 2 || !$("postInput").value.trim())
      return showMessage("postMessage", "A poll needs a question and at least 2 options.", true);
    publish.disabled = true;
    const before = await latestId();
    await createPost();
    const after = await latestId();
    if (after && after !== before) {
      const { error } = await db.from("polls").insert({ post_id: String(after), options });
      if (error) showMessage("postMessage", "Posted, but the poll failed: " + error.message, true);
      else {
        fields.querySelectorAll("input").forEach(i => i.value = "");
        $("pollToggle").click();
        decorate();
      }
    }
    publish.disabled = false;
  });

  // ---------- Mention notifications ----------
  const baseRefresh = refreshNotifications;
  refreshNotifications = async force => {
    await baseRefresh(force);
    if (!currentUser) return;
    const { data } = await db.from("mentions").select("*").order("created_at", { ascending: false }).limit(30);
    if (!data?.length) return;
    const people = await db.from("profiles").select("id, username, display_name, avatar_url").in("id", data.map(m => m.actor_id));
    (people.data || []).forEach(p => notifProfiles[p.id] = p);
    const extra = data.map(m => ({ key: "m" + m.id, type: "mention", actor: m.actor_id, postId: m.post_id, text: m.content, time: Date.parse(m.created_at) }));
    notifItems = [...notifItems.filter(i => i.type !== "mention"), ...extra].sort((a, b) => b.time - a.time);
    renderNotifBadge();
  };

  const baseList = renderNotifList;
  renderNotifList = seen => {
    baseList(seen);
    const items = $("notifList").querySelectorAll(".notif-item");
    items.forEach((el, i) => {
      const item = notifItems[i];
      if (item?.type !== "mention") return;
      const p = notifProfiles[item.actor];
      el.querySelector(".notif-msg").innerHTML = `<b>${escapeHTML(p?.display_name || p?.username || "Someone")}</b> mentioned you: ${escapeHTML(String(item.text).slice(0, 80))}`;
      el.querySelector("small").textContent = "@ " + timeAgo(item.time);
    });
  };

  loadShared().then(decorate);
  refreshNotifications(true);
  setInterval(() => { if (!document.hidden) loadShared(); }, 10000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) loadShared(); });
})();
