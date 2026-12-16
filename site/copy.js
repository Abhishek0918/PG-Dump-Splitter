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
