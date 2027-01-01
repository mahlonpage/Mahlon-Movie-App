# <img src="public/icon.svg" width="36" alt=""> Movies

A free phone app that shows what's playing at New York's repertory theaters and helps you pick what to see.

**Theaters:** IFC Center, Film Forum, Metrograph and the Paris Theater

## What it does

- ### 🎬 Every movie in one place
  Browse all four theaters as posters, or see every showtime in order. Filter by day or theater, then tap through to buy.

- ### ⭐ Works with Letterboxd
  See average ratings, your own ratings, what you've already seen and what's on your watchlist.

- ### 🎟️ Keeps track of your tickets
  Save the showings you're going to, how many tickets you have and who they're for. Showtimes that overlap are dimmed.

- ### 💼 Knows when you're busy
  Enter your weekly work schedule, then tap **I'm free** to see only what you can make.

- ### 🔔 Tells you when tickets are available
  Get a phone alert for films on your watchlist, favorite directors, 70mm prints or anything else you choose.

- ### 🎯 Puts your favorites first
  Give points to what you love and hide what you don't. The best matches go to the top.

- ### 🔒 Yours alone
  Your copy has its own password, and only you can change it. Your tickets are encrypted.

## Get your own

**[Follow the step-by-step setup guide](setup.md).** It's free, takes about an hour, and you don't need to know any code.

---

## For developers: how it works
- `scraper/` runs in GitHub Actions (every 15 minutes, 8am to 8pm in New York, and when the app asks for it), reads the theaters, TMDB, MDBList and my Letterboxd feed, and sends alerts.
- `app/` is the website, published to GitHub Pages when `main` changes.
- `shared/` holds the rules engine, used by both so alerts and the app agree.
- The `data` branch holds the results and `config.json` (settings saved from the app) `letterboxd.json` (the imported export) and `tickets.json` (my tickets, encrypted so only my devices can read them).

The password keeps casual visitors out, but this is a public site and its data is readable, except Letterboxd averages and tickets, which are encrypted. Changing anything requires the GitHub token, which is encrypted and stays on the device.

### Development
Nothing in the code names an owner: the app and updater use whichever repo they run in, so forks can sync without conflicts. Personal settings live only in the `data` branch.

`npm install`, then `npm run dev`, `npm test`, `npm run build`. `npm run scrape` writes to `.data/`.

To add a theater, copy the shape of `scraper/theaters/metrograph.ts`, list it in `scraper/theaters/index.ts` and `shared/config.ts`, and give it a color in `app/style.css`. Its first run is silent, so nothing already on its calendar sets off alerts.
