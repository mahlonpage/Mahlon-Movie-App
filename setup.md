# Set up your own copy

You get your own version of the app for IFC Center, Film Forum, Metrograph and the Paris Theater. It costs nothing and needs no coding. Allow about 30 minutes. Steps 1 to 5 are easiest on a computer, and step 6 is on your phone.

**What is public:** your copy lives in a public GitHub repo. Anyone who finds it can read your settings, Letterboxd films and ratings. Your tickets and the names on them are encrypted. Nobody else can change anything.

## 1. Copy the repo
1. Make a free account at [github.com](https://github.com/signup) and sign in.
2. Open [this page to make a fork](https://github.com/mahlonpage/Mahlon-Movie-App/fork). A fork is your own copy.
3. Change the name if you like, such as `movies`. It becomes part of your app's address.
4. Leave **Copy the `main` branch only** ticked. Otherwise you also copy someone else's settings.
5. Choose **Create fork**.

Everything below happens in **your** copy. Check that the top of the page shows your username.

## 2. Add your keys
Get the keys you want:

| Name | Needed? | What it does | Where to get it |
|---|---|---|---|
| `TMDB_API_KEY` | Yes | Posters, directors and matching films to your lists | Join [themoviedb.org](https://www.themoviedb.org/signup), then open [Settings > API](https://www.themoviedb.org/settings/api) and ask for a key for personal use. Copy the **API Key**. |
| `NTFY_TOPIC` | For alerts | Sends alerts to your phone | Make up a long name nobody could guess, such as `movies-` and 15 random letters and numbers. Anyone who knows it can read your alerts. |
| `MDBLIST_API_KEY` | Optional | Shows Letterboxd average ratings instead of TMDB's | Join [mdblist.com](https://mdblist.com), then copy the API key from your [preferences](https://mdblist.com/preferences/). |

Then add each one to GitHub:
1. In your repo, open **Settings > Secrets and variables > Actions**.
2. Choose **New repository secret**.
3. Type the name exactly as shown above, paste the key as the secret, and save.

Use **repository** secrets, not environment secrets. Never put a key anywhere else in the repo.

## 3. Turn on the website
1. In your repo, open **Settings > Pages**.
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.

## 4. Turn on updates
GitHub switches these off in every new fork.
1. Open the **Actions** tab and choose **I understand my workflows, go ahead and enable them**.
2. In the list on the left, choose **Update movies**. If you see a notice that it is disabled, choose **Enable workflow**.

## 5. Run both for the first time
1. Still in **Actions**, choose **Deploy app** on the left, then **Run workflow**, then the green **Run workflow** button. This makes your website.
2. Choose **Update movies** and run it the same way. This reads the theaters, and the first time can take a few minutes.
3. Wait until both have a green check.

Your app is now at `https://YOUR-USERNAME.github.io/YOUR-REPO-NAME/`. The exact address is also under **Settings > Pages**.

## 6. Put it on your phone
Add it to your home screen **before** setting it up, because on iPhone the home screen app keeps its own separate login.

1. Open your app's address in Safari (iPhone) or Chrome (Android).
2. iPhone: tap **Share**, then **Add to Home Screen**. Android: open the menu, then **Add to Home screen**.
3. Open the app from your home screen.
4. Choose a password of at least 8 characters. It is only for this device.
5. Tap **How do I get a token?** and open the link. A token lets the app save your changes. On GitHub's page:
   - Under **Repository access**, choose **Only select repositories** and pick your repo.
   - Check that **Contents** is set to **Read and write**.
   - Choose **Generate token** and copy it. GitHub shows it only once.
6. Go back to the app, paste the token and tap **Save and open**.

Repeat this step with a new token for each extra phone or computer.

## 7. Make it yours
**Letterboxd**, in the app's Settings tab:
1. Next to **Username**, tap **Add**. Films you log are then marked as seen, checked once a day.
2. On [Letterboxd's data page](https://letterboxd.com/settings/data/), export your data. Then tap **Import Letterboxd .zip** and pick that file. This brings in everything you have seen and rated, and your watchlist.
3. Import again whenever your watchlist has changed a lot. Your username alone does not update it.

**Alerts:**
1. Install the free ntfy app for [iPhone](https://apps.apple.com/us/app/ntfy/id1625396347) or [Android](https://play.google.com/store/apps/details?id=io.heckel.ntfy) and allow notifications.
2. Tap **+** and enter the same name you saved as `NTFY_TOPIC`.
3. To test it, go to **Actions > Update movies > Run workflow** on GitHub, tick **Send a test notification**, and run it.

**Rules:** the Rules tab sets what gets points, what is hidden and what sends an alert. You start with alerts for films on your watchlist.

## Getting new features
When the original app improves, open your repo on GitHub and choose **Sync fork > Update branch**. Your app updates within a few minutes. Your settings, tickets and ratings are kept separately and are not touched.

## If something goes wrong
| Problem | What to do |
|---|---|
| The website says 404 | Check step 3, then run **Deploy app** again and wait a few minutes. |
| **Deploy app** fails | It probably ran before step 3. Turn on Pages, then run it again. |
| "No movies yet" | Tap **Get movies**. If nothing arrives, check step 4. |
| No posters | Check that the `TMDB_API_KEY` secret has exactly that name, then run **Update movies**. |
| The token "does not belong to" you | Make the token while signed in to the account that owns your copy. |
| "Your token cannot write" | Make a new token with **Contents: Read and write** for your repo. |
| "Your GitHub token has expired" | Tokens last up to a year. Tap **Add a new one** and repeat step 6 from number 4. Nothing is lost. |
| Showtimes are old | Open **Settings** in the app and tap **Check now**. New copies can wait many hours for GitHub's timer to start. |
| GitHub says **Update movies** was disabled | Open **Actions > Update movies** and choose **Enable workflow**. |
| You see someone else's settings | You copied every branch in step 1. On GitHub, open your repo's list of branches, delete the one called `data`, then run **Update movies**. |
| No alerts | Check that the name in ntfy matches `NTFY_TOPIC` exactly, then send a test. |
