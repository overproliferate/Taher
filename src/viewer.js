const remote = document.getElementById("remote");
const shield = document.getElementById("shield");
const modeLabel = document.getElementById("mode");
const take = document.getElementById("take");
const release = document.getElementById("release");

let viewOnly = true;
let desktopUrl = "";

function applyMode() {
  document.body.classList.toggle("view-only", viewOnly);
  document.body.classList.toggle("unset", !desktopUrl);
  modeLabel.textContent = viewOnly ? "View only" : "In control";
  take.hidden = !viewOnly;
  release.hidden = viewOnly;
  if (!desktopUrl) return;
  const next = window.taher.desktopUrlForMode(desktopUrl, viewOnly);
  if (remote.getAttribute("src") !== next) remote.setAttribute("src", next);
  if (viewOnly) {
    remote.blur();
    shield.focus();
  }
}

async function boot() {
  const ready = await window.taher.ready();
  desktopUrl = ready.state?.desktopUrl || "";
  viewOnly = true;
  applyMode();
  window.taher.on("state", (next) => {
    if (typeof next.desktopUrl === "string" && next.desktopUrl !== desktopUrl) {
      desktopUrl = next.desktopUrl;
      viewOnly = true;
      applyMode();
    }
  });
}

take.addEventListener("click", () => {
  viewOnly = false;
  applyMode();
});
release.addEventListener("click", () => {
  viewOnly = true;
  applyMode();
});

shield.addEventListener("mousedown", (e) => e.preventDefault());
shield.addEventListener("keydown", (e) => e.preventDefault());
shield.addEventListener("keyup", (e) => e.preventDefault());

boot();
