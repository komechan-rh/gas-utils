import { syncScriptProperties } from "shared/sync-script-properties-cli";

await syncScriptProperties({
  webAppUrlKey: "SHAREHOUSE_QA_BOT_WEBAPP_URL",
  requiredKeys: [
    "LINE_CHANNEL_ACCESS_TOKEN",
    "LINE_CHANNEL_SECRET",
    "GEMINI_API_KEY",
    "GEMINI_MODEL",
    "SLIDES_PRESENTATION_ID",
    "NOTION_TOKEN",
    "NOTION_DATABASE_ID",
  ],
});
