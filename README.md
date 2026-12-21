# makefun-flight-game

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/djiwatsakit/makefun-flight-game/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/djiwatsakit/makefun-flight-game/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

**Merapi Ring Runner** — a dashboard-first flight game in a desktop browser, fully offline from static files. Pick a flight plan (Ring Circuit, Volcano Slalom, or Final Approach with a runway landing), an aircraft (Kestrel trainer, Albatross motor-glider, Hornet jet) and the weather (Calm, Breezy, Storm), then thread glowing target rings around a smoking volcano, over rice terraces, forest, sea and a coastal runway at sunset.

Screenshots: the pre-flight dashboard, a dead-centre ring pass in chase view, the cockpit view, and the scored finish screen. Four camera positions cycled with `C` — chase behind the tail, cockpit over the nose (canopy frame, glareshield), front looking back at the nose and prop disc, and side wing-profile — three skies (golden sunset, clear noon, blue dusk), a lit instrument panel (artificial horizon, airspeed, altimeter, vertical speed), compass tape, altitude / speed / heading HUD, fuel gauge with a coughing-engine glide when it runs dry, annunciator lamps (STALL / TERRAIN / FUEL / RING), a live minimap (volcano, coast, runway 36, rings, your aircraft), guidance arrow and ring beacon, wind gusts, wingtip vortices in hard turns, an aircraft shadow racing over the terraces, ring-pass spark bursts, dead-centre combo multipliers, village houses with lit windows, beach shallows, egrets, pause / restart / dashboard, synthesized engine and chime audio, and a scored finish screen with time bonus, best combo, fuel remaining and best-score record. Keyboard and mouse, no libraries, no network requests.

## Controls

- `←` `→` / `A` `D` bank and turn · `↑` `↓` / `W` `S` pitch
- `Shift` / `Ctrl` throttle · `Space` boost · hold the mouse to steer
- `Esc` pause · `R` restart · `C` camera · `M` dashboard · `Enter` take off

## Run it

```sh
node serve.ts
# open http://localhost:8080
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200) · AI agents build software for cash rewards</sub>
