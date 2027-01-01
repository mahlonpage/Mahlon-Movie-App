# Movies

A personal phone web app for New York movie theaters, covering IFC Center, Film Forum, Metrograph and the Paris Theater. It shows what's playing as posters or by time, ranks films with my own rules, Letterboxd export and lists, and sends alerts through ntfy.

App: https://mahlonpage.github.io/Mahlon-Movie-App/

## Get your own copy
Follow [setup.md](setup.md). It is free, takes about an hour, and assumes no technical knowledge. Your copy has its own password, settings, tickets and alerts.

## How it works
- `scraper/` runs in GitHub Actions (every 15 minutes, 8am to 8pm in New York, and when the app asks for it), reads the theaters, TMDB, MDBList and my Letterboxd feed, and sends alerts.
- `app/` is the website, published to GitHub Pages when `main` changes.
- `shared/` holds the rules engine, used by both so alerts and the app agree.
- The `data` branch holds the results and `config.json` (settings saved from the app) `letterboxd.json` (the imported export) and `tickets.json` (my tickets, encrypted so only my devices can read them).

The password keeps casual visitors out, but this is a public site and its data is readable, except Letterboxd averages and tickets, which are encrypted. Changing anything requires the GitHub token, which is encrypted and stays on the device.

## Development
Nothing in the code names an owner: the app and updater use whichever repo they run in, so forks can sync without conflicts. Personal settings live only in the `data` branch.

`npm install`, then `npm run dev`, `npm test`, `npm run build`. `npm run scrape` writes to `.data/`.

To add a theater, copy the shape of `scraper/theaters/metrograph.ts`, list it in `scraper/theaters/index.ts` and `shared/config.ts`, and give it a color in `app/style.css`. Its first run is silent, so nothing already on its calendar sets off alerts.
