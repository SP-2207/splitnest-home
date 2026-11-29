# Splitnest

Splitnest is an expense-sharing app for trips and households. Create a space, add members, record expenses, and split costs equally or by custom amounts. Record full or partial payments, including their date and payment method; balances update separately for each currency.

## Run locally

```sh
npm install
npm run dev
```

Spaces work locally by default. To enable shared, real-time spaces, create a Firebase project, enable **Anonymous** sign-in, create a Firestore database, copy `.env.example` to `.env.local`, and fill in the Firebase web app values.

Deploy `firestore.rules` to that project's Firestore database before sharing links. The rules deny listing spaces, and the app opens only the space ID in the invite link. Someone with one link cannot browse other spaces. Invite links are bearer links, not individual accounts: anyone who obtains another space's ID or link can also access it, including selecting any member name. Keep links private.

Webpack handles the build without requiring a native bundler module. Expense totals and payments remain in their selected currency; the app does not convert currencies.

## Deploy to GitHub and Vercel

1. Push this project to a GitHub repository. Set the Vercel project's **Root Directory** to `frontend`.
2. Import the repository in Vercel. Use the **Other** framework preset, build command `npm run build`, and output directory `dist`.
3. In Vercel's project environment variables, add the four values from `.env.example` for Production and any Preview deployments. Do not commit `.env.local`.
4. Add the deployed Vercel hostname to Firebase Console → Authentication → Settings → Authorized domains.
5. After changing Firebase rules, publish `firestore.rules` from Firebase Console → Firestore Database → Rules. The settlements subcollection requires the updated rules in this repository.

## Build

```sh
npm run build
```
