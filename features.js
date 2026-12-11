// GibNet v4 add-on. Load after the main inline script.
(() => {
  if (typeof db === "undefined" || !db) return;

  const get = id => document.getElementById(id);
  const EMOJIS = ["🔥", "💀", "😂", "😮"];
  let shared = { badges: {} };
  let decorateTimer = null;
  let decorateBusy = false;
  let decorateAgain = false;

  document.head.insertAdjacentHTML("beforeend", `<style>
    .gib-row { display:flex; flex-wrap:wrap; gap:8px; margin-top:10px; }
    .gib-poll { display:grid; gap:8px; margin:12px 0; }
    .gib-poll button, .gib-row button {
      border:1px solid var(--line-strong); border-radius:12px;
      padding:8px 12px; color:var(--text); background:var(--surface-2);
      cursor:pointer;
    }
    .gib-poll button { text-align:left; }
    .gib-poll button.on, .gib-row button.on {
      background:var(--violet); color:var(--on-violet);
      border-color:var(--violet);
    }
    .gib-poll button:disabled, .gib-row button:disabled { opacity:.55; cursor:wait; }
    .post-card.gib-god {
      box-shadow:0 0 0 2px #ffd84d, 0 0 22px #a855f766 !important;
    }
    .gib-chaos .post-card { animation:gibWobble 1.6s ease-in-out infinite alternate; }
    .gib-chaos .post-card:nth-child(even) { animation-direction:alternate-reverse; }
    .gib-chaos .logo-mark { animation:gibSpin 1.2s linear infinite; }
    .gib-chaos .nav .ico, .gib-chaos .avatar { animation:gibBounce .7s ease-in-out infinite alternate; }
    @keyframes gibWobble { from { transform:rotate(-1.5deg); } to { transform:rotate(1.5deg); } }
    @keyframes gibSpin { to { transform:rotate(360deg); } }
    @keyframes gibBounce { to { transform:translateY(-5px) rotate(7deg); } }
    @media (prefers-reduced-motion:reduce) {
      .gib-chaos .post-card, .gib-chaos .logo-mark,
      .gib-chaos .nav .ico, .gib-chaos .avatar { animation:none !important; }
    }
  </style>`);

  function isOwnerSafe() {
    return typeof isOwner === "function" && isOwner();
  }

  function burst() {
    if (typeof settings !== "undefined" && settings.reduceMotion) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const symbols = ["🎉", "✨", "🌟", "💜", "🎊", "⭐"];
    for (let i = 0; i < 42; i++) {
      const bit = document.createElement("span");
      bit.className = "gibnet-confetti";
      bit.textContent = symbols[i % symbols.length];
      bit.style.left = Math.random() * 100 + "vw";
      bit.style.animationDelay = Math.random() * .65 + "s";
      bit.style.fontSize = (16 + Math.random() * 18) + "px";
      document.body.appendChild(bit);
      window.setTimeout(() => bit.remove(), 3200);
    }
  }

  async function fetchBadgeMap() {
    const { data, error } = await db.from("user_badges").select("user_id,badge");
    if (error) throw error;
    const rows = data || [];
    if (!rows.length) return {};
    const ids = [...new Set(rows.map(row => row.user_id).filter(Boolean))];
    const { data: profiles, error: profileError } = await db
      .from("profiles").select("id,username").in("id", ids);
    if (profileError) throw profileError;
    const usernames = Object.fromEntries((profiles || []).map(p => [p.id, String(p.username || "").toLowerCase()]));
    const result = {};
    rows.forEach(row => {
      const username = usernames[row.user_id];
      if (username) result[username] = row.badge;
    });
    return result;
  }

  async function loadShared() {
    const [settingsResult, badges] = await Promise.all([
      db.from("site_settings").select("*").eq("id", 1).maybeSingle(),
      fetchBadgeMap()
    ]);
    if (settingsResult.error) throw settingsResult.error;
    const row = settingsResult.data || {};
    shared = {
      owner_id: row.owner_id || null,
      chaos: row.chaos || null,
      godMode: !!row.god_mode,
      announcement: row.announcement || null,
      spotlight: row.spotlight || null,
      event: row.event_title ? { title: row.event_title, description: row.event_description || "" } : null,
      badges
    };
    applySharedEffects();
    const confettiAt = Date.parse(row.confetti_at) || 0;
    const seen = Number(localStorage.getItem("gibnet-confetti-seen") || 0);
    if (confettiAt && confettiAt > seen && Date.now() - confettiAt < 120000) {
      localStorage.setItem("gibnet-confetti-seen", String(confettiAt));
      burst();
    }
  }

  async function saveShared(next, previous) {
    const { error } = await db.from("site_settings").update({
      chaos: next.chaos || null,
      god_mode: !!next.godMode,
      announcement: next.announcement || null,
      spotlight: next.spotlight || null,
      event_title: next.event?.title || null,
      event_description: next.event?.description || null
    }).eq("id", 1).select("id").single();
    if (error) throw error;

    const removed = Object.keys(previous.badges || {}).filter(name => !(name in (next.badges || {})));
    if (removed.length) {
      const { data: people, error: peopleError } = await db.from("profiles")
        .select("id,username").in("username", removed);
      if (peopleError) throw peopleError;
      const ids = (people || []).map(person => person.id);
      if (ids.length) {
        const { error: deleteError } = await db.from("user_badges").delete().in("user_id", ids);
        if (deleteError) throw deleteError;
      }
    }

    for (const [username, badge] of Object.entries(next.badges || {})) {
      if (previous.badges?.[username] === badge) continue;
      const { data: profile, error: profileError } = await db.from("profiles")
        .select("id").eq("username", username).maybeSingle();
      if (profileError) throw profileError;
      if (!profile) throw new Error("No user called @" + username);
      const { error: badgeError } = await db.from("user_badges")
        .upsert({ user_id: profile.id, badge }, { onConflict: "user_id" });
      if (badgeError) throw badgeError;
    }
  }

  // The main page calls these hooks; replace the local-only versions with shared versions.
  readOwnerFun = () => ({
    ...shared,
    badges: { ...(shared.badges || {}) }
  });

  ownerFunUpdate = mutator => {
    if (!isOwnerSafe()) return null;
    const previous = readOwnerFun();
    const next = readOwnerFun();
    mutator(next);
    shared = next;
    applySharedEffects();
    saveShared(next, previous).then(() => {
      const status = get("ownerFunMessage");
      if (status) status.textContent = "saved for the community";
    }).catch(error => {
      alert("could not save this owner change: " + (error.message || "unknown error"));
      loadShared().catch(console.error);
    });
    return next;
  };

  const originalApplyOwnerFun = applyOwnerFun;
  applyOwnerFun = () => {
    originalApplyOwnerFun();
    applySharedEffects();
  };

  function applySharedEffects() {
    document.documentElement.classList.toggle("gib-chaos", !!shared.chaos);
    document.querySelectorAll("#posts .post-card[data-post-id]").forEach(card => {
      const author = card.querySelector("[data-profile-id]");
      card.classList.toggle("gib-god", !!shared.godMode && !!shared.owner_id &&
        author?.dataset.profileId === shared.owner_id);
      card.classList.toggle("gibnet-spotlight", String(card.dataset.postId) === String(shared.spotlight || ""));
      const nameRow = card.querySelector(".post-name-row");
      if (nameRow) {
        nameRow.querySelector(".user-custom-badge")?.remove();
        const handleText = card.querySelector(".post-meta small")?.textContent || "";
        const handle = handleText.trim().split(/\s+/)[0].replace(/^@/, "").toLowerCase();
        const badge = shared.badges?.[handle];
        if (badge) {
          const tag = document.createElement("span");
          tag.className = "user-custom-badge";
          tag.textContent = badge;
          nameRow.appendChild(tag);
        }
      }
    });
    const banner = get("ownerAnnouncementBanner");
    if (banner) {
      banner.style.display = shared.announcement ? "block" : "none";
      banner.textContent = "";
      if (shared.announcement) {
        const heading = document.createElement("strong");
        heading.textContent = "📣 GibNet announcement";
        const body = document.createElement("div");
        body.textContent = shared.announcement;
        banner.append(heading, body);
      }
    }
    const event = get("ownerEventBanner");
    if (event) {
      event.style.display = shared.event?.title ? "block" : "none";
      event.textContent = "";
      if (shared.event?.title) {
        const heading = document.createElement("h3");
        heading.textContent = "🎯 " + shared.event.title;
        const description = document.createElement("p");
        description.textContent = shared.event.description || "join the community event!";
        event.append(heading, description);
      }
    }
  }

  // Replace the chaos click handler so it updates the shared state, not just local CSS.
  const chaosOriginal = get("ownerChaosOn");
  if (chaosOriginal) {
    const chaosButton = chaosOriginal.cloneNode(true);
    chaosOriginal.replaceWith(chaosButton);
    chaosButton.addEventListener("click", () => {
      if (!isOwnerSafe()) return;
      const palettes = [
        ["#19002e", "#3a075c", "#ff4fd8", "#fff1ff"],
        ["#001f2e", "#064b5a", "#00e5ff", "#e9fcff"],
        ["#2b1000", "#552000", "#ff8a00", "#fff2d8"],
        ["#101820", "#253b50", "#b6ff00", "#f2ffe0"]
      ];
      const palette = palettes[Math.floor(Math.random() * palettes.length)];
      ownerFunUpdate(data => { data.chaos = palette; });
      ["--bg", "--surface", "--orange", "--text"].forEach((key, i) =>
        document.documentElement.style.setProperty(key, palette[i]));
      const status = get("ownerChaosStatus");
      if (status) status.textContent = "chaos mode unleashed!";
    });
  }

  // Share the confetti timestamp so visitors can see a recent community celebration.
  const confettiButton = get("ownerConfetti");
  if (confettiButton) {
    const replacement = confettiButton.cloneNode(true);
    confettiButton.replaceWith(replacement);
    replacement.addEventListener("click", async () => {
      if (!isOwnerSafe()) return;
      const timestamp = new Date().toISOString();
      const { error } = await db.from("site_settings").update({ confetti_at: timestamp })
        .eq("id", 1).select("id").single();
      if (error) {
        alert("confetti could not be sent to everyone: " + error.message);
        return;
      }
      localStorage.setItem("gibnet-confetti-seen", String(Date.parse(timestamp)));
      burst();
    });
  }
