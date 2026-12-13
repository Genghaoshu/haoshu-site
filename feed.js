// Public feed and the existing owner-only publishing panel.
(() => {
  "use strict";
  const SUPABASE_URL = "https://rowofdeyfmwjhynyfvnk.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_5BTJRWDjAio09BMs2qozAA_ATDCXSf9";
  const ADMIN_ID = "f81f8d77-c213-4732-9777-cfa0e7fe8204";

  const adminToggle = document.querySelector("#adminToggle");
  const adminPanel = document.querySelector("#adminPanel");
  const closeAdmin = document.querySelector("#closeAdmin");
  const loginForm = document.querySelector("#loginForm");
  const loginMessage = document.querySelector("#loginMessage");
  const loginButton = document.querySelector("#loginButton");
  const adminContent = document.querySelector("#adminContent");
  const publishForm = document.querySelector("#publishForm");
  const publishButton = document.querySelector("#publishButton");
  const publishMessage = document.querySelector("#publishMessage");
  const postTitle = document.querySelector("#postTitle");
  const postContent = document.querySelector("#postContent");
  const logoutButton = document.querySelector("#logoutButton");
  const feedStatus = document.querySelector("#feedStatus");
  const postList = document.querySelector("#postList");

  const retry = document.querySelector("#retryFeed");
  let db;

  function reportError() {
    feedStatus.hidden = false;
    feedStatus.textContent = "暂时无法加载最新动态。";
    retry.hidden = false;
  }

  function formatTime(value) {
    return new Intl.DateTimeFormat("zh-CN", {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(new Date(value));
  }

  function renderPosts(posts) {
    postList.replaceChildren();

    if (!posts.length) {
      feedStatus.hidden = false;
      feedStatus.textContent = "还没有动态。";
      return;
    }

    feedStatus.hidden = true;

    for (const post of posts) {
      const article = document.createElement("article");
      article.className = "post";

      const title = document.createElement("h3");
      title.textContent = post.title;

      const content = document.createElement("p");
      content.className = "post-content";
      content.textContent = post.content;

      const time = document.createElement("time");
      time.className = "post-time";
      time.dateTime = post.created_at;
      time.textContent = formatTime(post.created_at);

      article.append(title, content, time);
      postList.append(article);
    }
  }

  // Keep public reading available if the browser can't reach the SDK CDN.
  async function fetchPublicPosts() {
    const url = SUPABASE_URL + "/rest/v1/site_posts?select=id,title,content,created_at&order=created_at.desc&limit=50";
    const response = await fetch(url, { headers: { apikey: SUPABASE_PUBLISHABLE_KEY } });
    if (!response.ok) return reportError();
    renderPosts(await response.json());
  }

  async function loadPosts() {
    retry.hidden = true;
    feedStatus.textContent = "正在加载动态……";
    try {
      if (!db) return await fetchPublicPosts();
      const { data, error } = await db
        .from("site_posts")
        .select("id, title, content, created_at")
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) return reportError();
      renderPosts(data);
    } catch {
      reportError();
    }
  }

  async function syncAdminState() {
    const { data } = await db.auth.getSession();
    const user = data.session?.user;

    if (!user) {
      loginForm.hidden = false;
      adminContent.hidden = true;
      return;
    }

    loginForm.hidden = true;

    if (user.id === ADMIN_ID) {
      adminContent.hidden = false;
      loginMessage.textContent = "";
    } else {
      adminContent.hidden = true;
      loginForm.hidden = false;
      loginMessage.textContent = "这个账号没有发布权限。";
    }
  }

  adminToggle.addEventListener("click", () => {
    adminPanel.hidden = false;
    adminToggle.setAttribute("aria-expanded", "true");
    closeAdmin.focus({ preventScroll: true });
    adminPanel.scrollIntoView({ block: "start" });
  });

  closeAdmin.addEventListener("click", () => {
    adminPanel.hidden = true;
    adminToggle.setAttribute("aria-expanded", "false");
    adminToggle.focus();
  });

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    loginButton.disabled = true;
    loginMessage.textContent = "正在登录……";

    const { error } = await db.auth.signInWithPassword({
      email: document.querySelector("#email").value.trim(),
      password: document.querySelector("#password").value
    });

    loginButton.disabled = false;

    if (error) {
      loginMessage.textContent = "登录失败：" + error.message;
      return;
    }

    loginMessage.textContent = "";
    await syncAdminState();
  });

  publishForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    publishMessage.className = "message";
    if (!postTitle.value.trim() || !postContent.value.trim()) {
      publishMessage.textContent = "请填写标题和内容。";
      return;
    }
    publishButton.disabled = true;
    publishMessage.textContent = "正在发布……";

    const { error } = await db.from("site_posts").insert({
      title: postTitle.value.trim(),
      content: postContent.value.trim()
    });

    publishButton.disabled = false;

    if (error) {
      publishMessage.textContent = "发布失败：" + error.message;
      console.error(error);
      return;
    }

    publishForm.reset();
    publishMessage.className = "message success";
    publishMessage.textContent = "发布成功。";
    await loadPosts();
  });

  logoutButton.addEventListener("click", async () => {
    await db.auth.signOut();
    publishMessage.textContent = "";
    await syncAdminState();
  });

  async function connect() {
    try {
      const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
      db = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
      await syncAdminState();
      adminToggle.disabled = false;
      db.channel("site-posts-feed")
        .on("postgres_changes", { event: "*", schema: "public", table: "site_posts" }, loadPosts)
        .subscribe();
    } catch {
      adminToggle.title = "发布组件未加载，请刷新页面重试。";
    }
  }

  retry.addEventListener("click", loadPosts);
  loadPosts();
  connect();
})();
