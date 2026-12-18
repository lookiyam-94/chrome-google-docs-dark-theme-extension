// Clicking the toolbar icon switches the theme on or off and reloads the current
// Docs or Sheets tab. Home pages in other tabs switch at once; open documents in
// other tabs switch the next time they load (their canvas cannot be redrawn).
const NAME = "Docs & Sheets Dark";
const GOOGLE = /^https:\/\/docs\.google\.com\/(document|spreadsheets)\//;

function showState(enabled) {
  chrome.action.setBadgeText({ text: enabled ? "" : "OFF" });
  chrome.action.setBadgeBackgroundColor({ color: "#6e6e6e" });
  chrome.action.setTitle({ title: `${NAME}: ${enabled ? "on (click to turn off)" : "off (click to turn on)"}` });
}

const refresh = () => chrome.storage.local.get({ enabled: true }, (r) => showState(r.enabled));
refresh();
chrome.runtime.onStartup.addListener(refresh);

chrome.action.onClicked.addListener((tab) => {
  chrome.storage.local.get({ enabled: true }, (r) => {
    const enabled = !r.enabled;
    chrome.storage.local.set({ enabled }, () => {
      showState(enabled);
      if (tab && tab.id != null && GOOGLE.test(tab.url || "")) chrome.tabs.reload(tab.id);
    });
  });
});
