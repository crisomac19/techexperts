// The storyboard as data: docs/design/flows/demo-video.md sections 5 and 6 (Wren), with the chapter labels from docs/decisions.md D37.
// Durations are on-screen seconds. kind: card | still | clip. Captions are the storyboard's wording, unchanged.
export const CHAPTERS = ["The problem", "Home setup", "Sharing and claiming jobs", "Snap-to-Task", "Finding a pro"]; // D37 (same as docs/design/video/chapters.js)

export const OPENING = { title: "Every home has a list.", sub: "A quick tour of Hearthlist, in its test version." };
export const CLOSING = { title: "Stop carrying the list alone.", cta: "Start your free trial" };

export const TIMELINE = [
  { id: "O1", kind: "card", dur: 4, card: { variant: "open", ...OPENING } },
  { id: "1.0", kind: "card", dur: 2, chapter: 1, card: { variant: "chapter", n: 1 } },
  { id: "1.1", kind: "still", dur: 4, chapter: 1, image: "fridge-notes-1.png", caption: "Most of the list lives in one person's head." },
  { id: "1.2", kind: "still", dur: 4, chapter: 1, image: "fridge-notes-2.png", caption: "Then Sunday night asks, \"Who was doing that?\"" },
  { id: "2.0", kind: "card", dur: 2, chapter: 2, card: { variant: "chapter", n: 2 } },
  { id: "2.1", kind: "clip", dur: 3, chapter: 2, caption: "Start a household for the people who live there." },
  { id: "2.2", kind: "clip", dur: 5, chapter: 2, caption: "Name your household and add your name." },
  { id: "2.3", kind: "clip", dur: 3, chapter: 2, caption: "Your list starts empty. Add the first thing." },
  { id: "2.4", kind: "clip", dur: 3, chapter: 2, caption: "Share a link or code by text, chat or in person." },
  { id: "3.0", kind: "card", dur: 2, chapter: 3, card: { variant: "chapter", n: 3 } },
  { id: "3.1", kind: "clip", dur: 3, chapter: 3, caption: "Ryan joins with the code. Now the list is shared." },
  { id: "3.2", kind: "clip", dur: 6, chapter: 3, caption: "Give a job to Ryan, or leave it open to anyone." },
  { id: "3.3", kind: "clip", dur: 4, chapter: 3, caption: "Ryan added the gutters. Jessica claims them." },
  { id: "3.4", kind: "clip", dur: 3, chapter: 3, caption: "Each job shows who has it, so nobody has to ask." },
  { id: "4.0", kind: "card", dur: 2, chapter: 4, card: { variant: "chapter", n: 4 } },
  { id: "4.1", kind: "clip", dur: 6, chapter: 4, caption: "Add a photo of the problem. It's optional." },
  { id: "4.2", kind: "clip", dur: 5, chapter: 4, caption: "Finish with a photo, so nobody has to ask." },
  { id: "4.3", kind: "clip", dur: 3, chapter: 4, caption: "Someone else in the household checks it off." },
  { id: "5.0", kind: "card", dur: 2, chapter: 5, card: { variant: "chapter", n: 5 } },
  { id: "5.1", kind: "clip", dur: 4, chapter: 5, caption: "Too big for the weekend? Mark it Needs a pro." },
  { id: "5.2", kind: "clip", dur: 4, chapter: 5, caption: "Add your ZIP code. No street address needed." },
  { id: "5.3", kind: "clip", dur: 6, chapter: 5, caption: "Searches use Google listings. You pick who to call." },
  { id: "5.4", kind: "clip", dur: 4, chapter: 5, caption: "Save one to the job and call them yourself." },
  { id: "C1", kind: "card", dur: 5, card: { variant: "close", ...CLOSING } },
];
export const TOTAL = TIMELINE.reduce((a, s) => a + s.dur, 0); // 89
