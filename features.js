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
  // Poll composer. createPost() remains the source of truth for publishing.
  const composerBar = document.querySelector(".composer-bar");
  if (composerBar && get("publishButton") && !get("pollToggle")) {
    composerBar.insertAdjacentHTML("beforebegin",
      `<div class="gib-poll" id="pollFields" hidden>
        <input maxlength="60" placeholder="option 1" aria-label="poll option 1">
        <input maxlength="60" placeholder="option 2" aria-label="poll option 2">
        <input maxlength="60" placeholder="option 3 (optional)" aria-label="poll option 3">
        <input maxlength="60" placeholder="option 4 (optional)" aria-label="poll option 4">
      </div>`);
    get("characterCount")?.insertAdjacentHTML("beforebegin",
      '<button type="button" class="small-button" id="pollToggle">📊 poll</button>');
    get("pollToggle").addEventListener("click", () => {
      const fields = get("pollFields");
      fields.hidden = !fields.hidden;
      fields.style.display = fields.hidden ? "none" : "grid";
    });
  }

  async function latestOwnPostId() {
    if (!currentUser) return null;
    const { data, error } = await db.from("posts").select("id")
      .eq("user_id", currentUser.id).order("created_at", { ascending: false }).limit(1);
    if (error) throw error;
    return data?.[0]?.id || null;
  }

  const publishButton = get("publishButton");
  if (publishButton && !publishButton.dataset.gibnetPollBound) {
    const replacement = publishButton.cloneNode(true);
    replacement.dataset.gibnetPollBound = "1";
    publishButton.replaceWith(replacement);
    replacement.addEventListener("click", async () => {
      const fields = get("pollFields");
      if (!fields || fields.hidden) return createPost();
      if (!currentUser) return createPost();
      const options = [...fields.querySelectorAll("input")].map(input => input.value.trim()).filter(Boolean);
      const question = get("postInput").value.trim();
      if (!question || options.length < 2) {
        showMessage("postMessage", "a poll needs a question and at least two options.", true);
        return;
      }
      replacement.disabled = true;
      try {
        const before = await latestOwnPostId();
        await createPost();
        const after = await latestOwnPostId();
        if (!after || after === before) return;
        const { error } = await db.from("polls").insert({ post_id: after, options });
        if (error) throw error;
        fields.querySelectorAll("input").forEach(input => input.value = "");
        fields.hidden = true;
        fields.style.display = "none";
        decorate();
      } catch (error) {
        showMessage("postMessage", "your post was made, but the poll could not be saved: " + error.message, true);
      } finally {
        replacement.disabled = false;
      }
    });
  }

  async function decorate() {
    if (decorateBusy) {
      decorateAgain = true;
      return;
    }
    decorateBusy = true;
    try {
      applySharedEffects();
      const cards = [...document.querySelectorAll("#posts .post-card[data-post-id]")];
      if (!cards.length) return;
      const ids = cards.map(card => card.dataset.postId);
      const [reactionResult, pollResult, voteResult] = await Promise.all([
        db.from("reactions").select("post_id,user_id,emoji").in("post_id", ids).limit(5000),
        db.from("polls").select("post_id,options").in("post_id", ids),
        db.from("poll_votes").select("post_id,user_id,choice").in("post_id", ids).limit(5000)
      ]);
      const error = reactionResult.error || pollResult.error || voteResult.error;
      if (error) {
        console.warn("GibNet extras are not ready yet:", error.message);
        return;
      }
      cards.forEach(card => drawCardExtras(card, reactionResult.data || [], pollResult.data || [], voteResult.data || []));
    } finally {
      decorateBusy = false;
      if (decorateAgain) {
        decorateAgain = false;
        decorate();
      }
    }
  }

  function drawCardExtras(card, reactions, polls, votes) {
    const postId = card.dataset.postId;
    const actions = card.querySelector(".post-actions");
    if (!actions) return;
    card.querySelectorAll(".gib-row, .gib-poll-results").forEach(element => element.remove());

    const poll = polls.find(item => String(item.post_id) === String(postId));
    if (poll && Array.isArray(poll.options)) {
      const pollVotes = votes.filter(vote => String(vote.post_id) === String(postId));
      const wrap = document.createElement("div");
      wrap.className = "gib-poll gib-poll-results";
      poll.options.forEach((option, index) => {
        const count = pollVotes.filter(vote => Number(vote.choice) === index).length;
        const selected = pollVotes.some(vote => vote.user_id === currentUser?.id && Number(vote.choice) === index);
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.vote = String(index);
        button.classList.toggle("on", selected);
        button.textContent = `${option} (${count}${pollVotes.length ? ", " + Math.round(count / pollVotes.length * 100) + "%" : ""})`;
        wrap.appendChild(button);
      });
      actions.before(wrap);
    }

    const row = document.createElement("div");
    row.className = "gib-row";
    EMOJIS.forEach(emoji => {
      const list = reactions.filter(item => String(item.post_id) === String(postId) && item.emoji === emoji);
      const selected = list.some(item => item.user_id === currentUser?.id);
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.emoji = emoji;
      button.setAttribute("aria-pressed", String(selected));
      button.classList.toggle("on", selected);
      button.textContent = emoji + (list.length ? " " + list.length : "");
      row.appendChild(button);
    });
    actions.after(row);
  }

  const postsContainer = get("posts");
  if (postsContainer) {
    postsContainer.addEventListener("click", async event => {
      const button = event.target.closest("[data-emoji], [data-vote]");
      if (!button || !postsContainer.contains(button)) return;
      if (!currentUser) {
        openAuthModal();
        showMessage("authMessage", "log in first.");
        return;
      }
      const card = button.closest(".post-card[data-post-id]");
      if (!card) return;
      const postId = card.dataset.postId;
      const userId = currentUser.id;
      button.disabled = true;
      try {
        let result;
        if (button.dataset.vote !== undefined) {
          result = await db.from("poll_votes").upsert(
            { post_id: postId, user_id: userId, choice: Number(button.dataset.vote) },
            { onConflict: "post_id,user_id" }
          );
        } else {
          const row = { post_id: postId, user_id: userId, emoji: button.dataset.emoji };
          result = button.classList.contains("on")
            ? await db.from("reactions").delete().match(row)
            : await db.from("reactions").upsert(row, { onConflict: "post_id,user_id,emoji" });
        }
        if (result.error) throw result.error;
        await decorate();
      } catch (error) {
        alert("could not save that interaction: " + error.message);
      } finally {
        button.disabled = false;
      }
    });
    new MutationObserver(() => {
      clearTimeout(decorateTimer);
      decorateTimer = setTimeout(decorate, 180);
    }).observe(postsContainer, { childList: true });
  }

  // Owner status and shared effects are refreshed gently, not every few seconds.
  loadShared().catch(error => {
    console.warn("Shared GibNet owner features are unavailable:", error.message);
  });
  decorate();
  setInterval(() => {
    if (!document.hidden) loadShared().catch(error => console.warn("GibNet sync:", error.message));
  }, 45000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) loadShared().catch(error => console.warn("GibNet sync:", error.message));
  });
})();
