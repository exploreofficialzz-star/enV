import { defineHandler } from "nitro/h3";
import { handleToolSocialCard } from "../../../utils/tool-social-card";

export default defineHandler((event) => {
  const params = event.context.params ?? {};
  const kind = params.kind;
  if (kind !== "tools" && kind !== "guides") {
    return new Response("Not found", { status: 404 });
  }
  return handleToolSocialCard(params.id ?? "", kind);
});
