import { setDefaultTimeout } from 'bun:test';

// The suite includes heavy integration cases (restore drills, scripted Google
// round-trips, long scheduling runs) that legitimately take 6–38s. The runner's
// 5s default turns those into flakes; keep the ceiling above the slowest observed
// case without making any assertion looser.
setDefaultTimeout(45_000);
