const $content = document.getElementById("content");
const $host = document.getElementById("host");
let tabId; let state;

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  for (const child of children) node.append(child);
  return node;
};

async function ask(message) {
  try { return await chrome.runtime.sendMessage(message); } catch { return { ok: false, error: "The helper is not responding." }; }
}

async function refresh() {
  // "?tab=ID" lets the automated tests point the popup at a particular tab; people open it from the toolbar.
  const forced = Number(new URLSearchParams(location.search).get("tab"));
  const [tab] = forced ? [await chrome.tabs.get(forced)] : await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab?.id;
  state = await ask({ type: "popup.state", tabId, url: tab?.url });
  render();
}

function jobRow(job) {
  const row = el("div", { className: "item", "data-job": job.id });
  row.append(el("span", { className: "name", textContent: job.label || "Download" }));
  const status = job.status === "done" ? `Saved ${(job.files || []).map((f) => f.filename).join(", ")}` : job.status === "error" ? "" : job.status === "saving" ? "Saving…" : `Downloading ${Math.round((job.progress || 0) * 100)}%`;
  row.append(el("span", { className: "detail", textContent: status }));
  if (job.status === "error") row.append(el("span", { className: "error", textContent: job.error || "Failed" }));
  if (job.note) row.append(el("span", { className: "detail", textContent: job.note }));
  if (job.status === "downloading" || job.status === "starting") row.append(el("div", { className: "bar" }, el("span", { style: `width:${Math.round((job.progress || 0) * 100)}%` })));
  return row;
}

function render() {
  $content.replaceChildren();
  if (!state?.ok) { $content.append(el("p", { className: "muted", textContent: state?.error || "The helper is not available on this page." })); return; }
  $host.textContent = state.host || "";
  if (state.excluded) {
    $content.append(el("p", { textContent: "The enV device helper does not capture from this site." }));
  } else if (!state.candidates.length) {
    $content.append(el("p", { textContent: "No media found yet." }), el("p", { className: "muted", textContent: "Press play on the video or audio, then open this again. Some players only load the file once they start." }));
  } else {
    for (const c of state.candidates) {
      const row = el("div", { className: "item" });
      row.append(el("span", { className: "name", textContent: c.label }), el("span", { className: "detail", textContent: c.disabled || c.detail || c.host }));
      const button = el("button", { textContent: "Save", disabled: Boolean(c.disabled) });
      button.addEventListener("click", async () => {
        button.disabled = true;
        const result = await ask({ type: "popup.download", tabId, candidateId: c.id });
        if (!result.ok) { row.append(el("span", { className: "error", textContent: result.error })); button.disabled = false; }
        else setTimeout(refresh, 300);
      });
      row.append(button);
      $content.append(row);
    }
  }
  if (state.jobs?.length) { $content.append(el("h2", { textContent: "Recent" })); for (const job of state.jobs) $content.append(jobRow(job)); }
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type !== "job.update" || !state?.ok) return;
  const jobs = state.jobs || [];
  const index = jobs.findIndex((j) => j.id === message.job.id);
  if (index >= 0) jobs[index] = message.job; else jobs.unshift(message.job);
  state.jobs = jobs.slice(0, 5);
  render();
});

refresh();
