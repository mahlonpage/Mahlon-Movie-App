# How to get your own movie app

This guide gives you your own free app showing what is playing at IFC Center, Film Forum, Metrograph and the Paris Theater. You do not need to know anything about code. You will mostly be clicking buttons and copying and pasting.

**Time:** about an hour. You can stop after any part and come back later.

**You need:**
- A computer, for Parts 1 to 5
- Your phone, for Parts 6 and 7
- An email address

**It is free.** Nothing here needs a credit card. If a page asks for one, you are in the wrong place, so go back.

**Good to know:** your copy is stored on a public website called GitHub. Somebody who went looking could see your settings and your Letterboxd films and ratings. They could not see your tickets, and they could not change anything.

### A few words you will see
- **GitHub:** the free website that stores and runs your app.
- **Repository**, or **repo:** a project folder on GitHub. You will have one.
- **Fork:** your own copy of somebody else's repo.
- **Key** and **token:** long passwords made by a website. You copy and paste them, and never need to memorize them.

### Keep notes as you go
Open a private note, or your password manager, and fill this in as you reach each part:

```
GitHub username:
GitHub password:
My repo's name:
My app's address:
TMDB key:
App password:
```

Treat keys and tokens like passwords. Do not post them or send them to anyone.

---

## Part 1: Make a GitHub account
*Already have one? Sign in and go to Part 2.*

1. On your computer, go to **https://github.com/signup**
2. Enter your email, a password and a username. **Your username becomes part of your app's address**, so choose one you like.
3. GitHub emails you a code. Type it in to finish.
4. If GitHub asks questions about you or offers paid plans, skip them or choose **Free**.

✅ **You are done when** you can see your GitHub home page and your picture or icon is in the top right corner.

---

## Part 2: Make your own copy
1. While signed in to GitHub, go to **https://github.com/mahlonpage/Mahlon-Movie-App/fork**
2. You should see a page titled **Create a new fork**.
3. Find the box called **Repository name**. Delete what is there and type `movies`.
4. Near the bottom is a checkbox that says **Copy the `main` branch only**. **Leave it ticked.**
5. Click the green **Create fork** button and wait a few seconds.

✅ **You are done when** the top left of the page shows **your** username, then `movies`. Underneath, it says it was forked from `mahlonpage/Mahlon-Movie-App`.

**Bookmark this page now.** This is "your repo page", and you will come back to it in every part below.

> ⚠️ If the top of the page ever says `mahlonpage` instead of your username, you are looking at the original, not your copy. Go back to your bookmark.

---

## Part 3: Get your movie poster key
The app gets posters and film details from a free site called TMDB. It needs a key to do that.

**Get the key**
1. Go to **https://www.themoviedb.org/signup** and make an account.
2. TMDB sends you an email. Open it and click the link to confirm your account.
3. Sign in, then go to **https://www.themoviedb.org/settings/api**
4. Find **Request an API Key** and click the link to ask for one. If you are asked what kind, choose **Developer**. Accept the terms.
5. Fill in the form. These answers work:
   - **Type of use:** Personal
   - **Application name:** My movie app
   - **Application URL:** `https://github.com/` followed by your GitHub username
   - **Application summary:** A personal app, just for me, that shows posters for movies playing near me.
   - **Name, address and so on:** your own details
6. Submit it. The key is usually ready right away.
7. You should now see **API Key**, followed by a long mix of letters and numbers. Copy it into your notes. If you also see a much longer **API Read Access Token**, ignore it.

**Give the key to your app**
1. Go to your repo page, from your bookmark.
2. Along the top is a row of tabs: **Code**, **Pull requests**, **Actions** and more. Click **Settings**, the one with a gear at the right end. If you cannot see it, click the **…** at the end of the row.
   > ⚠️ Use the **Settings** in that row, not the one in the menu under your picture.
3. In the menu on the left, scroll to **Security**. Click **Secrets and variables**, then click **Actions** underneath it.
4. Click the green **New repository secret** button.
5. In **Name**, type exactly this, in capitals, with underscores and no spaces:
   ```
   TMDB_API_KEY
   ```
6. In **Secret**, paste the key from your notes.
7. Click **Add secret**.

✅ **You are done when** `TMDB_API_KEY` is in a list on that page. GitHub will never show you the key itself again, and that is normal.

---

## Part 4: Turn everything on
**Turn on your website**
1. On your repo page, click **Settings** in the top row again.
2. In the menu on the left, click **Pages**.
3. Under **Build and deployment**, find the **Source** menu. It probably says **Deploy from a branch**. Click it and choose **GitHub Actions**.
4. There is no save button. It saves by itself.

**Turn on the robots that do the work**
1. Click **Actions** in the top row.
2. You should see a message about workflows. Click the green button that says **I understand my workflows, go ahead and enable them**.
3. A list appears on the left. Click **Update movies**.
4. If you see a yellow or grey message saying this workflow is disabled, click **Enable workflow** beside it. If there is no message, carry on.

✅ **You are done when** the left side shows both **Deploy app** and **Update movies**, and neither says it is disabled.

---

## Part 5: Start it for the first time
You will start two jobs, one after the other.

**First job: build your website**
1. In **Actions**, click **Deploy app** on the left.
2. On the right, click the grey **Run workflow** button. A small box opens.
3. In that box, click the green **Run workflow** button. Do not change anything else.
4. Wait about 10 seconds, then refresh the page. A new line appears in the list.
5. Wait for it to finish, usually a minute or two:
   - 🟡 yellow circle: still working
   - ✅ green check: it worked
   - ❌ red X: something went wrong, so see [If something goes wrong](#if-something-goes-wrong)

**Second job: get the movies**
1. Click **Update movies** on the left.
2. Click the grey **Run workflow** button, then the green one. Leave the test notification box unticked.
3. Refresh the page and wait for the green check. This can take a few minutes the first time.

**Find your app's address**
1. Click **Settings** in the top row, then **Pages** on the left.
2. Near the top it says **Your site is live at**, followed by an address like this:
   ```
   https://YOUR-USERNAME.github.io/movies/
   ```
3. Copy it into your notes, then email or text it to yourself so you have it on your phone.

✅ **You are done when** opening that address shows a red and pink logo and the words **Set up this device**. **Do not fill it in on your computer.** Do that on your phone, next.

---

## Part 6: Put the app on your phone
> ⚠️ Do these steps in this order. On an iPhone, the app on your home screen keeps its own login, so add it to the home screen **first** and set it up **second**.

**Add it to your home screen**

*iPhone:*
1. Open your app's address in **Safari**. Other browsers and links opened inside other apps may not work.
2. Tap the **Share** button, a square with an arrow pointing up. If you do not see it, tap the **…** button first.
3. Scroll down and tap **Add to Home Screen**, then **Add**.

*Android:*
1. Open your app's address in **Chrome**.
2. Tap the **⋮** menu in the top right corner.
3. Tap **Add to Home screen**, then **Install** or **Add**.

Now close the browser and **open the new app from your home screen**.

**Choose a password**

Type a password of at least 8 characters and save it in your notes. You are making this one up now, and it is only for this app on this phone.

**Get your token**

The token is what lets your app save your changes. It has to come from GitHub.
1. Under the boxes, tap **How do I get a token?**
2. Tap the link to **GitHub's token page** and sign in to GitHub if asked. It may ask for your password again, or a code from your email.
3. Some of the page is already filled in. Scroll to **Repository access** and choose **Only select repositories**.
4. Tap **Select repositories** and pick the one ending in `/movies`.
5. Scroll to **Permissions**. Check that **Contents** is there and set to **Read and write**. If it is missing, add **Contents** and set it to **Read and write**.
6. Scroll down and tap the green **Generate token** button. If a box asks you to confirm, tap **Generate token** again.
7. You now see a long code starting with `github_pat_`. Tap the copy button next to it. **GitHub shows it only once**, so do not close the page until you have pasted it.

**Finish**
1. Go back to your movie app and check that your password is still there.
2. Tap the **GitHub token** box, hold, and choose **Paste**.
3. Leave **Stay unlocked on this device** ticked.
4. Tap **Save and open**.

✅ **You are done when** you see movies. If you see **No movies yet**, tap **Get movies** and wait a few minutes.

---

## Part 7: Make it yours
These are the buttons along the bottom of the app:

| Button | What it is |
|---|---|
| Four squares | **Films:** everything playing, as posters |
| Clock | **Times:** every showing, in order |
| Ticket | **Tickets:** the showings you have tickets for |
| Sliders | **Rules:** what gets points, alerts or hidden |
| Gear | **Settings** |

**Set your work schedule**

The app dims showtimes that overlap your work. It starts out as Monday to Friday, 9am to 5pm.
1. Tap the **gear** and scroll to **Work schedule**.
2. If you do not work, untick **I have a work schedule**. That is all.
3. If you do, tick the days you work and tap the times to change them.

**Add your Letterboxd** *(skip this if you do not use Letterboxd)*
1. In **Settings**, scroll to **Letterboxd**. Next to **Username**, tap **Add**, type your Letterboxd username and tap **OK**. Films you log from now on are marked as seen.
2. To bring in everything you have already seen, and your watchlist, tap the link to **Letterboxd's data page**. Sign in and choose **Export your data**. A file ending in `.zip` downloads. Do not open or unzip it.
3. Go back to the app, tap **Import Letterboxd .zip** and choose that file. On an iPhone, look in **Files**, then **Downloads**.
4. Do steps 2 and 3 again now and then to refresh your watchlist. That part does not update by itself.

🎉 **That is everything you need. The rest is optional.**

---

## Extra: Get alerts on your phone
Your phone can tell you when tickets go on sale for films you want to see.

1. Make up a secret channel name. Start with `movies-` and add about 15 random letters and numbers, like `movies-` and then a jumble. Do not use your name: anyone who knows the channel can read your alerts.
2. Write it in your notes.
3. On your computer, add it to GitHub the same way as in Part 3, under **Give the key to your app**. This time:
   - **Name:** `NTFY_TOPIC`
   - **Secret:** your channel name
4. On your phone, install the free app called **ntfy** for [iPhone](https://apps.apple.com/us/app/ntfy/id1625396347) or [Android](https://play.google.com/store/apps/details?id=io.heckel.ntfy). When it asks to send notifications, tap **Allow**.
5. In ntfy, tap **+**, type your channel name exactly as before, and tap **Subscribe**.
6. Test it. On GitHub, open **Actions**, click **Update movies**, then the grey **Run workflow** button. This time **tick the test notification box**, then click the green button.

✅ **You are done when** your phone shows **Movie app test** within a few minutes.

You start with alerts for films on your Letterboxd watchlist. To change that, tap the **sliders** button in the app.

## Extra: Show Letterboxd average ratings
Without this, films show TMDB's ratings instead.

1. Go to **https://mdblist.com** and sign in or make an account.
2. Go to **https://mdblist.com/preferences/** and find your **API key**. Copy it.
3. Add it to GitHub the same way as in Part 3, under **Give the key to your app**. This time:
   - **Name:** `MDBLIST_API_KEY`
   - **Secret:** the key you copied
4. In your movie app, open **Settings** and tap **Check now**. The ratings change within a few minutes.

## Extra: Use it on another phone or computer
Open your app's address there and repeat Part 6. Make a **new token** for each device. Your settings and tickets appear by themselves.

---

## Looking after it
**About once a year, your token runs out.** The app says **Your GitHub token has expired**. Tap **Add a new one** and follow "Get your token" in Part 6 again. You do not lose anything.

**To get new features**, go to your repo page on the **Code** tab, click **Sync fork**, then **Update branch**. Your app updates itself a few minutes later. Your settings and tickets are not touched. If GitHub ever offers **Discard commits**, do not click it. Ask for help first.

---

## If something goes wrong
**Try these first:** check that the page shows *your* username and not `mahlonpage`, and refresh the page.

| What you see | What to do |
|---|---|
| Your app's address says **404** or "There isn't a GitHub Pages site here" | Wait 5 minutes and try again. If it is still there, redo "Turn on your website" in Part 4, then run **Deploy app** again. |
| **Deploy app** has a red ❌ | The website was probably not turned on yet. Redo "Turn on your website" in Part 4, then run **Deploy app** again. |
| You cannot find **Run workflow** | Check that you clicked **Deploy app** or **Update movies** on the left first. The button is on the right, above the list. |
| **No movies yet** | Tap **Get movies** and wait a few minutes. If that does not work, check that **Update movies** is turned on, in Part 4. |
| Movies appear without posters | The TMDB key is missing or misspelled. Redo "Give the key to your app" in Part 3, then run **Update movies** again. |
| **GitHub did not accept that token** | Part of it was not copied. Make a new one and use the copy button. |
| **That token does not belong to…** | You were signed in to a different GitHub account when you made it. Sign in to the right one and make a new token. |
| **Your token cannot write** | In Part 6, **Contents** was not set to **Read and write**, or a different repo was picked. Make a new token. |
| You forgot your app password | Tap **Forgot password** and do Part 6 again. You do not lose anything. |
| Showtimes look old | In the app, open **Settings** and tap **Check now**. In a new copy, GitHub can take a day to start its automatic checks. |
| GitHub emails you that **Update movies** was disabled | Go to **Actions**, click **Update movies**, then **Enable workflow**. |
| You see somebody else's settings or ratings | The box in Part 2 was unticked. Ask for help with deleting the `data` branch, then run **Update movies** again. |
| No alerts arrive | Check that the name in ntfy and the one you saved as `NTFY_TOPIC` match exactly. If unsure, save `NTFY_TOPIC` again and send another test. |

Still stuck? Take a screenshot of the whole page and send it to the person who shared this with you. **Make sure no key or token is showing.**
