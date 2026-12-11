// Job notifications copy: Wren's FINAL table, docs/design/flows/notifications.md section 12 (ids NT-01 to NT-52). Change the words there first.
// Rules from that spec: sentence case, no exclamation marks, "job" never "task", never "reminder".
export const NT = {
  heading: "Notifications",                                                        // NT-01
  off: "Off",                                                                      // NT-02
  offLine: "Get a notification when someone gives you a job, or finishes one for you to review.", // NT-03
  sheetBody: "Turn either one off any time. Each one shows a first name and a job title, so anyone who can see your lock screen can see them too.", // NT-04
  sheetTitle: "Job notifications",                                                 // NT-05
  sheetIntro: "Hearthlist can tell you when:",                                     // NT-06
  sheetList: ["Someone gives you a job.", "A job you added is finished, so you can check it."],
  sheetNext: "Next, your device will ask if Hearthlist can send notifications.",   // NT-07
  turnOn: "Turn on notifications",                                                 // NT-08
  turningOn: "Turning on...",                                                      // NT-09
  assignHead: (name) => `Want to know when ${name} is done?`,                      // NT-10
  assignBody: (name) => `Get a notification when ${name} finishes a job you added, so you can check it. Turn it off any time.`, // NT-11
  assignedHead: "Want to hear when someone gives you a job?",                      // NT-12
  assignedBody: "Hearthlist can send a notification when someone assigns you a job. Turn it off any time.", // NT-13
  iosBody: "On iPhone and iPad, notifications work from the Home Screen app, on iOS 16.4 or later. Add Hearthlist to your Home Screen first.", // NT-14
  notNow: "Not now", seeHow: "See how",                                            // NT-15
  onResult: "Notifications are on for this device.", onToast: "Notifications are on.", // NT-16
  deniedResult: "Okay, notifications stay off. You can allow them later in your device's settings.", // NT-17
  laterResult: "Okay. You can turn them on from Account any time.",                // NT-18
  failed: "Couldn't turn on notifications. Check your connection and try again.", tryAgain: "Try again", // NT-19
  on: "On for this device",                                                        // NT-20
  onNone: "On, no alerts selected",                                                // NT-21
  onNoneLine: "Notifications are on, but both alerts are off, so nothing will be sent.", // NT-22
  assignedLabel: "Someone gives me a job",                                         // NT-23
  assignedHint: "Sent when another person assigns you a job. Not when you take one yourself.",
  doneLabel: "A job is ready to check",                                            // NT-24
  doneHint: "Sent when someone finishes a job you added. If you added a job and finished it yourself, the others in your household get this instead.",
  stateOn: "On", stateOff: "Off",                                                  // NT-25
  switchNote: "These two switches follow your account on every device you use.",   // NT-26
  turnOff: "Turn off on this device", offToast: "Notifications are off for this device.", // NT-27
  saveFailed: "Couldn't save that. Check your connection and try again.",          // NT-28
  blocked: "Blocked",                                                              // NT-29
  blockedLead: "Hearthlist can't turn these on again here. Your device has them blocked, and only you can change that in its settings.", // NT-30
  stepsIos: "Open Settings, tap Notifications, find Hearthlist, then turn on Allow Notifications.",   // NT-31
  stepsAndroid: "Open Settings, tap Apps, choose Hearthlist, then tap Notifications.",                // NT-32
  stepsComputer: "Use the lock icon next to the address, then allow Notifications for Hearthlist.",    // NT-33
  blockedClose: "You can still see everything on the Jobs board.",                 // NT-34
  allowedAgain: "Notifications are allowed on this device.",                       // NT-35
  needsHome: "Needs the Home Screen app",                                          // NT-36
  needsHomeLine: "On iPhone and iPad, notifications work from the Home Screen app, on iOS 16.4 or later. Add Hearthlist to your Home Screen, open it from there, then turn notifications on.", // NT-37
  unsupported: "Not available here",                                               // NT-39
  unsupportedLine: "This browser can't show notifications from Hearthlist. Try another browser, or add Hearthlist to your Home Screen.", // NT-40
  unsupportedIos: "This iPhone needs iOS 16.4 or later to show notifications. You can update it in Settings, General, Software Update.", // NT-41
  loadFailed: "Couldn't load your notification settings. Check your connection and try again.", // NT-42
  blockedStatus: "Notifications are blocked.",                                     // polite status after "Don't allow" (flow 11)
  finished: (name, date) => `${name} finished this on ${date}. Look at the photo, then check it off or reopen it.`, // NT-47
  gaveYou: (name) => `${name} gave you this job.`,                                 // NT-48
  alreadyChecked: (name) => `${name} already checked this off.`,                   // NT-49
  withNow: (name) => `This job is with ${name} now.`,                              // NT-50
  installStep: "In the app, open Account and tap Turn on notifications.",          // NT-52
};

// Owner-test diagnostic under NT.failed (not part of Wren's table): "Code: <step>". Only a short [a-z0-9_] token is ever shown.
export const failCode = (code) => { const c = String(code ?? "").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 24); return c ? `Code: ${c}` : ""; };
