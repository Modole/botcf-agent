(() => {
  "use strict";

  const desktop = window.laobosDesktop;
  const form = document.getElementById("login-form");
  const username = document.getElementById("username");
  const password = document.getElementById("password");
  const autoLogin = document.getElementById("auto-login");
  const submit = document.getElementById("submit");
  const buttonLabel = submit.querySelector(".button-label");
  const passwordToggle = document.getElementById("password-toggle");
  const message = document.getElementById("message");
  const readyLabel = document.getElementById("ready-label");

  function setBusy(busy, label = "正在登录并加载模型…") {
    submit.disabled = busy;
    username.disabled = busy;
    password.disabled = busy;
    autoLogin.disabled = busy;
    passwordToggle.disabled = busy;
    submit.classList.toggle("loading", busy);
    buttonLabel.textContent = busy ? label : "登录并进入4Router";
  }

  function showMessage(value, success = false) {
    const content = String(value || "").trim();
    message.hidden = !content;
    message.textContent = content;
    message.classList.toggle("success", success);
  }

  function enterApp(note = "") {
    setBusy(true, "授权完成，正在进入…");
    readyLabel.textContent = "模型授权已加载";
    if (note) showMessage(note, true);
    const delay = note ? 900 : 120;
    setTimeout(() => {
      void desktop.auth.openApp();
    }, delay);
  }

  async function bootstrap() {
    if (!desktop?.auth) {
      showMessage("桌面登录服务不可用，请重新启动4Router。");
      submit.disabled = true;
      return;
    }
    setBusy(true, "正在检查登录状态…");
    readyLabel.textContent = "正在检查本机登录状态";
    try {
      const result = await desktop.auth.bootstrap();
      if (result?.authenticated && result.ok) {
        enterApp(result.warning || "");
        return;
      }
      if (result?.profile) {
        username.value = result.profile.username || "";
        autoLogin.checked = result.profile.autoLogin === true;
      }
      if (result?.warning || result?.error) {
        showMessage(result.warning || result.error);
      }
      readyLabel.textContent = "DSH Agent 已就绪";
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "无法检查登录状态");
      readyLabel.textContent = "登录服务需要重试";
    } finally {
      setBusy(false);
      (username.value ? password : username).focus();
    }
  }

  passwordToggle.addEventListener("click", () => {
    const showing = password.type === "text";
    password.type = showing ? "password" : "text";
    passwordToggle.textContent = showing ? "显示" : "隐藏";
    passwordToggle.setAttribute("aria-label", showing ? "显示密码" : "隐藏密码");
    password.focus();
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showMessage("");
    if (!username.value.trim() || !password.value) {
      showMessage("请填写用户名和密码");
      (!username.value.trim() ? username : password).focus();
      return;
    }
    setBusy(true);
    readyLabel.textContent = "正在获取 4Router 模型授权";
    try {
      const result = await desktop.auth.login({
        username: username.value.trim(),
        password: password.value,
        autoLogin: autoLogin.checked,
      });
      if (!result?.ok) {
        showMessage(result?.error || "登录失败，请重试");
        readyLabel.textContent = result?.retryable
          ? "网络连接失败，可再次重试"
          : "DSH Agent 已就绪";
        return;
      }
      password.value = "";
      enterApp(result.warning || "");
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "登录失败，请重试");
      readyLabel.textContent = "登录服务需要重试";
    } finally {
      if (!submit.classList.contains("loading") || buttonLabel.textContent.includes("加载模型")) {
        setBusy(false);
      }
    }
  });

  void bootstrap();
})();
