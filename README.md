# Expense Tracker Webapp

A single-page app for tracking daily expenses and income across your bank accounts, with total current savings.
It installs on an iPhone from Safari (Share → Add to Home Screen) and uses a Google Sheet as its database.

- **Today** screen: total savings, today's and this month's spending, log an expense, income or **transfer**, and your accounts with bank-coloured badges
- **History** screen: this month's spending by category, and every entry grouped by day; tap an entry to edit it, or the bin to delete it (with Undo)
- **Settings** screen: Google Sheets sync and the PIN lock
- Accounts have a starting balance and an optional interest rate (% p.a.). Tick "Credit interest daily" to add one Interest entry per finished day on that day's closing balance (compounding daily), less 20% final tax unless you untick it
- Transfers move money between your own accounts without counting as spending or income
- Add your own categories from the category list ("New category…")
- Optional 4-digit PIN lock when the app opens and after a minute in the background
- Syncs with a Google Sheet ("Accounts" and "Transactions" tabs); works offline and catches up when back online
- Wide screens show everything on one page; phones get the three screens with a tab bar

## Setup

### 1. Host the app (GitHub Pages)
1. Make this repository public (Settings → General → Danger Zone → Change visibility), or use GitHub Pro.
2. Settings → Pages → Source: **Deploy from a branch** → Branch **main**, folder **/ (root)** → Save.
3. After about a minute the app is at `https://<your-user>.github.io/Expense-Tracker-Webapp/`.

No expense data is stored in this repository; it lives in your Google Sheet and on your device.

### 2. Connect the Google Sheet (Apps Script)
1. Open the sheet **Expense tracker data** in Google Drive.
2. Extensions → Apps Script. Delete what is there and paste in [`apps-script/Code.gs`](apps-script/Code.gs).
3. Change `PASSCODE` at the top to a passcode of your own. Save.
4. Deploy → New deployment → gear icon → **Web app**. Execute as: **Me**. Who has access: **Anyone**. Deploy.
5. Approve the permissions. Google warns that the app is unverified because it is your own script:
   Advanced → Go to (project name) → Allow.
6. Copy the **Web app URL** (ends in `/exec`).
7. In the app, open **Sync settings**, paste the URL and your passcode, then **Save and sync**.

If you later edit the script, use Deploy → Manage deployments → Edit → Version: New version, so the URL stays the same.

The app needs script **version 3** or newer (the `VERSION` line at the top of `Code.gs`) to record transfers. With an older script, the Transfer button is off and any transfer made before connecting waits on the device until the script is updated.

### 3. Add it to your iPhone
Open the Pages address in Safari → Share → **Add to Home Screen**. Enter the sync settings once on the phone.

## How sync works
- Changes are sent to the sheet in one batch after 5 minutes without activity, and also when you close or switch away from the app. If they can't be sent (offline), they wait for the next sync.
- **Sync now**, opening the app, and coming back online all pull the latest data from the sheet.
- Each account can have an interest rate (% p.a.), with a yearly estimate. Tick "Credit interest daily" and the app adds one Interest entry per finished day on that day's closing balance (compounding daily), less 20% final tax unless you untick it. Days missed while the app was closed are caught up next time it opens.
- You can also type rows into the sheet yourself. A transaction can name its account in `account_name` alone; ids are filled in on the next sync.
- The passcode keeps others from reading or writing your sheet through the script. Anyone who has both the script URL and the passcode can, so keep them private.
