(() => {
  "use strict";

  const REMINDER_KEY = "candle.reminders.v1";
  const REMINDERS_ON_KEY = "candle.remindersOn";
  const LEAD_MINUTES = 30;
  const ALERT_WINDOW_MINUTES = 120;

  const state = {
    events: [],
    loading: false,
    timers: new Set()
  };

  function node(tag, className, text) {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (text !== undefined) item.textContent = text;
    return item;
  }

  function time(value) {
    const date = new Date(value);
    if (!value || Number.isNaN(date.getTime())) return "Time unavailable";
    return date.toLocaleString("hi-IN", {
      weekday: "short",
      day: "2-digit",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short"
    });
  }

  function readSent() {
    try {
      const parsed = JSON.parse(
        localStorage.getItem(REMINDER_KEY) || "[]"
      );
      return Array.isArray(parsed) ? parsed.slice(-100) : [];
    } catch {
      return [];
    }
  }

  function wasSent(id) {
    return readSent().includes(id);
  }

  function markSent(id) {
    try {
      const sent = readSent().filter(item => item !== id);
      sent.push(id);
      localStorage.setItem(REMINDER_KEY, JSON.stringify(sent.slice(-100)));
    } catch {}
  }

  function remindersEnabled() {
    return localStorage.getItem(REMINDERS_ON_KEY) === "on";
  }

  function safeLink(url, label) {
    const link = node("a", "cal-link", label);
    if (/^https?:\/\//i.test(url || "")) {
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
    return link;
  }

  function upcomingHigh() {
    const now = Date.now();
    const end = now + 7 * 24 * 60 * 60 * 1000;

    return state.events.filter(event => {
      const when = Date.parse(event.date);
      return (
        event.impact === "High" &&
        Number.isFinite(when) &&
        when >= now &&
        when <= end
      );
    });
  }

  function render() {
    const root = document.getElementById("calendarEvents");
    if (!root) return;
    root.textContent = "";

    const high = upcomingHigh();

    if (!high.length) {
      root.append(node(
        "div",
        "cal-muted",
        "Agle 7 dinon mein koi upcoming High-impact event dikh nahi raha."
      ));
      return;
    }

    high.slice(0, 12).forEach(event => {
      const card = node("div", "cal-event");
      card.append(
        node("b", "", event.currency + " • " + event.title),
        node("span", "cal-high", "HIGH IMPACT"),
        node("small", "cal-muted", "Time: " + time(event.date))
      );

      if (event.forecast || event.previous) {
        card.append(node(
          "small",
          "cal-muted",
          "Forecast: " + (event.forecast || "—") +
          " • Previous: " + (event.previous || "—") +
          " • Forecast estimate hai"
        ));
      }

      if (event.verificationUrl) {
        card.append(safeLink(
          event.verificationUrl,
          "Official verification source ↗"
        ));
      }

      card.append(safeLink(
        event.providerUrl,
        "Calendar provider ↗"
      ));
      root.append(card);
    });
  }

  function speak(text) {
    if (!("speechSynthesis" in window)) return;

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const savedVoice = localStorage.getItem("candle.voice");
    const selected =
      voices.find(voice => voice.voiceURI === savedVoice) ||
      voices.find(voice => /^hi[-_]/i.test(voice.lang));

    if (selected) utterance.voice = selected;
    utterance.lang = selected ? selected.lang : "hi-IN";
    utterance.rate = 0.95;
    window.speechSynthesis.speak(utterance);
  }

  async function testReminder() {
    const status = document.getElementById("reminderStatus");
    const button = document.getElementById("reminderTest");

    if (!("speechSynthesis" in window)) {
      status.textContent = "Is browser mein voice alerts available nahi hain.";
      return;
    }

    try {
      if (document.getElementById("liveRefresh")?.disabled) {
        const liveRefresh = document.getElementById("liveRefresh");
        liveRefresh.click();
      }
    } catch {}

    button.disabled = true;
    status.textContent = "Voice reminder test…";
    speak(
      "Boss, CANDLE ka event reminder test safal hai. " +
      "App khuli hone par high impact events ki yaad dilaungi."
    );

    setTimeout(() => {
      button.disabled = false;
      status.textContent = remindersEnabled()
        ? "Reminders ON • App khuli hone par"
        : "Reminders OFF";
    }, 1800);
  }

  function checkReminders() {
    if (!remindersEnabled() || document.hidden) return;

    const status = document.getElementById("reminderStatus");
    if (!status) return;

    const now = Date.now();

    for (const event of state.events) {
      if (
        event.impact !== "High" ||
        wasSent(event.id)
      ) continue;

      const when = Date.parse(event.date);
      if (!Number.isFinite(when)) continue;

      const minutes = (when - now) / 60000;

      if (
        minutes <= LEAD_MINUTES &&
        minutes >= -ALERT_WINDOW_MINUTES
      ) {
        markSent(event.id);

        const message = minutes >= 0
          ? "Boss, high impact event alert. " +
            event.currency + ", " + event.title +
            ". Lagbhag " + Math.max(0, Math.ceil(minutes)) +
            " minute mein. Time official source se verify karein."
          : "Boss, high impact event reminder. " +
            event.currency + ", " + event.title +
            ". Calendar ke hisaab se yeh abhi-abhi scheduled tha. " +
            "Actual release aur result official source se verify karein.";

        status.textContent =
          "Alert: " + event.currency + " " + event.title;
        speak(message);
        break;
      }
    }
  }

  async function loadCalendar() {
    if (state.loading) return;
    state.loading = true;

    const status = document.getElementById("calendarStatus");
    const button = document.getElementById("calendarRefresh");
    if (button) {
      button.disabled = true;
      button.textContent = "Loading…";
    }
    status.textContent = "Economic events load ho rahe hain…";

    try {
      const response = await fetch("/api/calendar", {
        cache: "no-store"
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok || data.ok === false) {
        throw new Error(data.error || "Calendar unavailable");
      }

      state.events = Array.isArray(data.events) ? data.events : [];
      render();
      status.textContent =
        "Checked: " + time(data.checkedAt) +
        " • Helper feed; official verification zaroori";
      checkReminders();
    } catch (error) {
      status.textContent = error.message;
      document.getElementById("calendarEvents").textContent =
        "Calendar abhi load nahi ho saka.";
    } finally {
      state.loading = false;
      if (button) {
        button.disabled = false;
        button.textContent = "↻ Refresh";
      }
    }
  }

  function clearReminderTimers() {
    state.timers.forEach(timer => clearTimeout(timer));
    state.timers.clear();
  }

  function scheduleChecks() {
    clearReminderTimers();

    const now = Date.now();

    state.events
      .filter(event =>
        event.impact === "High" && !wasSent(event.id)
      )
      .forEach(event => {
        const when = Date.parse(event.date);
        const delay = when - LEAD_MINUTES * 60000 - now;

        if (
          Number.isFinite(delay) &&
          delay > 0 &&
          delay < 2147483647
        ) {
          const timer = setTimeout(() => {
            checkReminders();
          }, delay);
          state.timers.add(timer);
        }
      });
  }

  function toggleReminders() {
    const next = !remindersEnabled();

    try {
      localStorage.setItem(
        REMINDERS_ON_KEY,
        next ? "on" : "off"
      );
    } catch {}

    updateReminderUI();

    if (next) {
      document.getElementById("reminderStatus").textContent =
        "Reminders ON • App khuli hone par";
      speak("Boss, CANDLE event reminders on ho gaye hain.");
      checkReminders();
    } else {
      if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    }
  }

  function updateReminderUI() {
    const button = document.getElementById("reminderToggle");
    const status = document.getElementById("reminderStatus");
    if (!button || !status) return;

    const on = remindersEnabled();
    button.textContent = on
      ? "🔔 Reminders: ON"
      : "🔕 Reminders: OFF";

    if (!status.textContent.startsWith("Alert:")) {
      status.textContent = on
        ? "Reminders ON • App khuli hone par"
        : "Reminders OFF";
    }
  }

  function init() {
    if (document.getElementById("candleCalendar")) return;

    const style = node("style");
    style.textContent = `
      #candleCalendar{background:#11161b;border:1px solid #66552d;
        border-radius:20px;padding:16px;margin:0 0 16px}
      #candleCalendar .cal-head{display:flex;justify-content:space-between;
        align-items:center;gap:8px;color:#ffd572}
      #candleCalendar button{padding:10px 12px;font-size:14px}
      #candleCalendar .cal-actions{display:flex;gap:8px;margin:12px 0}
      #candleCalendar .cal-actions button{flex:1}
      #candleCalendar .cal-secondary{background:#272c34;color:#fff}
      #candleCalendar .cal-event{display:grid;gap:7px;
        background:#191f26;border-radius:12px;padding:12px;margin:10px 0}
      #candleCalendar .cal-high{color:#ffb38f;font-size:12px;
        font-weight:bold}
      #candleCalendar .cal-muted{color:#aab2bd;font-size:12px;
        line-height:1.5;display:block}
      #candleCalendar .cal-link{color:#ffe09a;font-size:13px;
        text-decoration:none;overflow-wrap:anywhere}
      #calendarStatus,#reminderStatus{color:#8fc8ae;
        font-size:12px;line-height:1.5;margin-top:8px}
    `;
    document.head.appendChild(style);

    const panel = node("section");
    panel.id = "candleCalendar";
    panel.innerHTML = `
      <div class="cal-head">
        <b>🗓️ ECONOMIC CALENDAR</b>
        <button id="calendarRefresh" type="button">↻ Refresh</button>
      </div>
      <div id="calendarStatus">Calendar load hoga…</div>
      <div class="cal-actions">
        <button id="reminderToggle" type="button">🔕 Reminders: OFF</button>
        <button id="reminderTest" class="cal-secondary" type="button">
          🔊 Test Voice
        </button>
      </div>
      <div id="reminderStatus">Reminders OFF</div>
      <div id="calendarEvents"></div>
      <small class="cal-muted">
        High-impact reminders Start Candle ON aur app khuli hone par hain.
        App band hone par alerts nahi. Event time official source se verify karein.
      </small>
    `;

    const live = document.getElementById("candleLive");
    if (live) live.insertAdjacentElement("afterend", panel);
    else document.body.prepend(panel);

    document.getElementById("calendarRefresh")
      .addEventListener("click", async () => {
        await loadCalendar();
        scheduleChecks();
      });

    document.getElementById("reminderToggle")
      .addEventListener("click", toggleReminders);

    document.getElementById("reminderTest")
      .addEventListener("click", testReminder);

    updateReminderUI();
    loadCalendar().then(scheduleChecks);

    setInterval(() => {
      if (!document.hidden) loadCalendar().then(scheduleChecks);
    }, 15 * 60 * 1000);

    setInterval(checkReminders, 30000);

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) checkReminders();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
