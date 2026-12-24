// Every cue, in beats of an 80 bpm heartbeat. The picture, the type and the soundtrack all read this.
export const B = 0.75;
const b = (n) => n * B;
export const T = {
  drift: 0, spawn: b(7), refuse: b(15), repeat: b(19), outage: b(23), crash: b(25), cut: b(27),
  lie: b(29), report: b(39), fix: b(47), found: b(55), end: b(67), stop: b(74),
  oks: [2, 4, 6].map(b), pass: b(1.5), ours: b(5),
  drop: b(10), splits: [11, 12, 12.5, 13, 13.5, 13.75, 14].map(b), against: b(11.5),
  block: b(16), tear: b(21), freeze: b(25.5), dark: b(27.5),
  ok: b(31), flip: b(34), again: b(36), land: b(38),
  rewound: b(49), key: b(49.5), bounces: [50, 50.5, 51, 51.5, 52].map(b), zero: b(53),
  tally: 1.0, names: b(57.25), mended: b(63),
  formed: b(69), install: b(69.5),
};
// Bugs crip found in other people's projects that we reported, and how many the maintainers have fixed. As of December 2026.
export const FOUND = { bugs: 25, fixed: 13, projects: ['blood', 'crypt', 'thermite', 'batatui', 'marrow', 'systole', 'BloodDB', 'petal', 'blade', 'blood-transfusion'] };
