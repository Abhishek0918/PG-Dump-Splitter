for (const terminal of document.querySelectorAll(".terminal")) {
  const button = terminal.querySelector("button");
  const status = terminal.querySelector('[role="status"]');
  button.hidden = false;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(terminal.querySelector("code").textContent);
      status.textContent = "Copied to clipboard.";
    } catch {
      status.textContent = "Clipboard unavailable. Select the command text and copy it manually.";
    }
  });
}

const shots = [...document.querySelectorAll(".tour article")];
const choices = document.querySelector(".choices");
function showShot(current) {
  shots.forEach((shot, i) => {
    shot.hidden = i !== current;
    choices.children[i].setAttribute("aria-pressed", String(i === current));
  });
}
shots.forEach((shot, i) => {
  const control = document.createElement("button");
  control.type = "button";
  control.setAttribute("aria-controls", shot.id);
  control.textContent = (i + 1) + ". " + shot.querySelector("h3").textContent;
  control.addEventListener("click", () => showShot(i));
  choices.append(control);
});
showShot(0);
