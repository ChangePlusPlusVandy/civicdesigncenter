# Idle-builder prototype

This is a second version of City Settlers, built to try an idea in a real
class. Cities work all the time instead of in turns. It runs at `/sandbox`,
separate from the main game.

## Why we built it

In playtests of LC2, students could not tell what things were worth, could not
see why their city was happy or unhappy, and spent most of a round waiting.
The prototype keeps the main lesson, that cities share nature and overuse
hurts everyone, and changes the rest:

- Coins are the only money. Happy residents pay them as taxes.
- Every good has a job. Food grows the city, wood and clay build it, and
  copper unlocks upgrades.
- Happiness is a list of reasons, such as "+10 Plenty of food".
- Cities trade with each other and with a class market.
- Each season ends with a **Town Meeting**, where cities vote on rules for
  everyone.
- There are several ways to do well: Biggest, Happiest, Greenest and Best
  Trader.

## For students

A short tutorial covers the first steps, and an advisor suggests what to do
next. Students see what each teammate has done. After each season they answer
one question about their choices.

## For teachers

1. Open `/sandbox/teach`, choose a map (Nashville or The Valley) and the
   number of cities, and create the game.
2. Open the projector, and click it once so that it can play sound.
3. Students join at `/sandbox/join` with the code.
4. Follow the checklist on your screen. It ticks itself off as the class
   plays.

At the end you can download student activity, reflections, city trends and the
event log.

It works on tablets, Chromebooks and computers, not on phones.

## Try it yourself

Run `npm run dev`, open `/sandbox/lab` and click **Create test class**. You
see a teacher, a projector and four students side by side.

## Known limits

- The teacher's access is saved in the browser that created the game, not in
  an account.
- It has not been tested on a real Chromebook or iPad.
- Bots checked the balance, not children. It needs a playtest.
