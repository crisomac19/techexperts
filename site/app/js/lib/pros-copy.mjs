// Every string for "Find pros nearby" in one place (flow spec docs/design/flows/find-a-pro.md section 12, FINAL 2026-12-09).
// Wren owns the words: change them here. These words never describe a business: vetted, verified, background-checked, licensed,
// insured, trusted, certified, approved, recommended, top-rated, best, guaranteed. "Pro Match" never appears.
export const PROS_OFFLINE_LINE = "You're offline. Searching for pros needs a connection.";

export const TRADES = [
  ["plumber", "Plumber"], ["electrician", "Electrician"], ["hvac", "Heating and cooling"], ["roofer", "Roofer"], ["gutter", "Gutters"],
  ["mold", "Mold remediation"], ["locksmith", "Locksmith"], ["appliance_repair", "Appliance repair"], ["painter", "Painter"], ["flooring", "Flooring"],
  ["windows_doors", "Windows and doors"], ["landscaper", "Landscaper"], ["house_cleaning", "House cleaner"], ["pest_control", "Pest control"], ["handyman", "Handyman"],
];

export const COPY = {
  // 12.2 Needs a pro
  sheetBody: "Mark this job as Needs a pro, then look up local businesses on Google. You choose who to call. Hearthlist doesn't book anyone for you.",
  markAndFind: "Mark and find pros", onlyMark: "Only mark it", marking: "Marking…", marked: "Marked as Needs a pro.",
  cardTitle: "Needs a pro",
  cardText: "Look up local businesses on Google, then call or text them yourself. Hearthlist doesn't book anyone for you. This job stays on the board until someone takes it on or marks it done.",
  findPros: "Find pros nearby",
  // 12.3 ZIP
  askTitle: "Where should we look?",
  askText: "Add the ZIP code for your home. Hearthlist uses it to search Google for businesses near you. It never asks for your street address or your location.",
  zipLabel: "ZIP code", zipHint: "5 digits. Everyone in your household can see and change it.",
  askButton: "Save ZIP code and search", saving: "Saving…", zipSaved: "ZIP code saved.", zipRemoved: "ZIP code removed.",
  searchingNear: "Searching near", change: "Change", changeLabel: "Change ZIP code", changeNote: "This changes it for everyone in your household.",
  zipEmpty: "Add a 5-digit ZIP code.", zipBad: "Use 5 digits, like 12345.", zipCantSave: "Couldn't save the ZIP code. Check your connection and try again.",
  g5Title: "Pro search area", g5Hint: "Used only to look up local businesses. Everyone in the household can change it.",
  g5Empty: "Not set yet. Add your ZIP code so Hearthlist can search for businesses near you.", g5Add: "Add ZIP code", g5Edit: "Edit", g5EditLabel: "Edit ZIP code",
  g6Hint: "5 digits. Hearthlist uses it to search Google for businesses near you. It never asks for your street address or your location.", g6Remove: "Remove ZIP code",
  // 12.4 form
  safety: "If this is an emergency, call 911 or your gas or electric company first. The job can wait on the board.",
  tradeLabel: "Trade", tradeHint: "Picked from the job's category. Change it if it's not right.", tradeHintOther: "Pick the kind of work.",
  detailsLabel: "What's the job? (optional)", detailsHint: "A few words help, like water heater or burst pipe. Sent to Google with the search. Please don't add names or addresses.",
  detailsBad: "Use letters, numbers and spaces only.", ready: "Pick a trade, then search.", notKept: "Your last search wasn't kept. Search again.",
  search: "Search", searchAgain: "Search again", searching: "Searching…",
  // 12.6 note and cards
  note: ["These are Google listings. Hearthlist hasn't checked these businesses and can't vouch for them.", "Before any work, ask for a quote and ask about licensing and insurance.", "Ratings come from Google Maps. Google doesn't verify reviews."],
  reviews: "See reviews on Google Maps", noPhone: "No phone number listed.", noRating: "No Google rating yet.",
  save: "Save to this job", savedBtn: "Saved to this job", cantSavePro: "Couldn't save this pro. Check your connection and try again.",
  savedToast: "Saved to this job.", replacedToast: "Saved to this job, in place of the one before.",
  // 12.7 saved pro
  proHeading: "Saved pro", honest: "From Google. Hearthlist hasn't checked this business.", changePro: "Change pro", changeProLabel: "Change pro for this job",
  changeLater: "To pick a different pro, mark this job Needs a pro again.", removePro: "Remove pro", removeProLabel: "Remove pro from this job", keepPro: "Keep pro",
  loadingPro: "Loading their details…", offlinePro: "A pro is saved. Connect to see their details.",
  removedToast: "Removed the saved pro.", undo: "Undo", undoDone: "Put the pro back.", undoFail: "Couldn't put it back. The job changed. You can mark it Needs a pro and search again.",
  removeAlertTitle: "Remove this pro?", removeAlertText: "They leave this job. To add one again, mark the job Needs a pro and search.",
  // 12.5 / 12.10
  changed: "This job changed while you were looking. Here's the latest.", cantDo: "You can't do that on this job.",
  history: { pro_saved: (a) => `${a} saved a pro for this job.`, pro_removed: (a) => `${a} removed the saved pro.` },
  marker: "Pro saved",
  // the reason lines (12.9) live in lib/copy.mjs WRITE_REASONS
};

/** { title, text } pairs for the states that replace the results (search) or the details (saved). {time} is already words. */
export const STATE = {
  search: {
    generic: { title: "Couldn't search.", text: "Check your connection and try again." },
    server: { title: "Something went wrong on our side.", text: "Try again in a little while." },
    rate: (time) => ({ title: "That's a lot of searches for now.", text: `Try again in about ${time}.` }),
    paused: { title: "Finding pros is paused.", text: "Try again tomorrow." },
    notConfigured: { title: "Pro search isn't set up yet.", text: "Hearthlist can't look up local businesses yet. Nothing you did caused this. The job stays marked Needs a pro, so you can come back to it." },
    badInput: { title: "Something didn't look right.", text: "Check what you entered and try again." },
    empty: (trade, zip) => ({ title: `Nothing found for ${trade} near ${zip}.`, text: "Try a different trade, or fewer words. If the ZIP code isn't right, change it." }),
  },
  saved: {
    generic: { title: "Couldn't load their details.", text: "Check your connection and try again." },
    server: { title: "Something went wrong on our side.", text: "Try again in a little while." },
    rate: (time) => ({ title: "That's a lot of lookups for now.", text: `Try again in about ${time}.` }),
    paused: { title: "Finding pros is paused.", text: "Try again tomorrow." },
    gone: { title: "This business isn't on Google Maps any more.", text: "You can remove it from this job and find another." },
    notConfigured: { title: "Pro search isn't set up yet.", text: "Hearthlist can't look up local businesses yet. Nothing you did caused this." },
    badInput: { title: "Something didn't look right.", text: "Try again in a little while." },
  },
};
