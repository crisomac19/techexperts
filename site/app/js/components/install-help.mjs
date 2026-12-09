// The iPhone and iPad "Add to Home Screen" help in a sheet (the same steps as the Account install sheet, I2), for the notifications "See how" buttons.
import { makeSheet } from "./sheet.mjs";
import { installContent } from "../core/install.mjs";

export function openInstallHelp(opener) {
  const { title, nodes } = installContent("ios");
  const s = makeSheet({ title, cancel: "Close", opener });
  s.body.append(...nodes);
  s.open();
}
