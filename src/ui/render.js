export function showScreen(name) {
  document.querySelectorAll("[data-screen]").forEach(screen => {
    screen.hidden = screen.dataset.screen !== name;
  });
  document.body.classList.toggle("is-game-screen", name === "game");
  window.scrollTo?.({ top: 0, behavior: "instant" });
}

function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = String(text);
  return element;
}

export function renderPlayers(container, players, options = {}) {
  if (!container) return;
  container.replaceChildren();
  const { myId = "", interactive = false, texts = {}, onSignal = () => {} } = options;
  if (!players?.length) {
    container.append(make("p", "helper-text", texts.empty || "아직 참가자가 없습니다."));
    return;
  }

  players.forEach((player, index) => {
    const card = make("div", "player-card");
    const mark = make("span", "player-mark", String(index + 1).padStart(2, "0"));
    const details = make("span", "player-details");
    const name = make("span", "player-name", player.name || texts.guest || "PLAYER");
    const roleText = player.role === "training"
      ? (texts.training || "LOCAL TEST NODE")
      : player.id === myId
        ? (texts.you || "나")
        : player.role === "host"
          ? (texts.host || "방장")
          : (texts.connected || "연결됨");
    const subtitle = make("span", "player-subtitle", roleText);
    details.append(name, subtitle);
    if (player.loadoutLabel) details.append(make("span", "player-loadout", player.loadoutLabel));
    card.append(mark, details);

    if (interactive && player.id !== myId) {
      const button = make("button", "signal-button", texts.sendSignal || "SIGNAL");
      button.type = "button";
      button.dataset.signalTarget = player.id;
      button.addEventListener("click", () => onSignal(player.id));
      card.append(button);
    } else if (interactive) {
      const count = make("span", "player-count", String(player.signalsSent || 0));
      count.title = texts.sentCount || "보낸 신호";
      card.append(count);
    }
    container.append(card);
  });
}

export function renderResults(container, players, texts = {}) {
  const sorted = [...(players || [])].sort((a, b) =>
    (Number(b.signalsSent || 0) + Number(b.signalsReceived || 0)) -
    (Number(a.signalsSent || 0) + Number(a.signalsReceived || 0))
  );
  renderPlayers(container, sorted, {
    texts: { ...texts, empty: texts.empty || "기록이 없습니다." }
  });
  container?.querySelectorAll(".player-card").forEach((card, index) => {
    const player = sorted[index];
    if (!player) return;
    card.append(make("span", "player-count",
      `${texts.sent || "보냄"} ${player.signalsSent || 0} · ${texts.received || "받음"} ${player.signalsReceived || 0}`
    ));
  });
}

export function setConnectionStatus(kind, label) {
  const dot = document.getElementById("connectionDot");
  const text = document.getElementById("connectionText");
  if (dot) dot.className = `status-dot ${kind === "online" ? "is-online" : kind === "error" ? "is-error" : ""}`;
  if (text) text.textContent = label;
}
