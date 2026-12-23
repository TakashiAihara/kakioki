import { defineConfig } from "wxt";

const icons = {
  "16": "icons/16.png",
  "32": "icons/32.png",
  "48": "icons/48.png",
  "128": "icons/128.png",
};

export default defineConfig({
  manifest: {
    name: "kakioki",
    description: "Annotate live web UIs and send the feedback to your AI agent",
    permissions: ["activeTab", "storage", "scripting"],
    optional_host_permissions: ["http://*/*", "https://*/*"],
    icons,
    action: {
      default_popup: "popup/index.html",
      default_title: "kakioki",
      default_icon: icons,
    },
    options_ui: {
      page: "options/index.html",
      open_in_tab: true,
    },
  },
});
