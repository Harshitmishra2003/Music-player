# Music Player

A React + TypeScript music player with YouTube playback, local audio playback,
Firebase authentication, and Firestore playlists.

## Project structure

- `src/app` - application composition and top-level routes
- `src/features` - domain modules (auth, library, player, music, info)
- `src/layout` - application shell and persistent navigation/player chrome
- `src/shared` - reusable UI, hooks, types, and toast infrastructure
- `src/services` - external service clients

Each feature exposes a public entry point through `index.ts`. Prefer `@/...`
imports so dependencies remain clear and do not rely on deep relative paths.

## YouTube setup

Set the YouTube Data API v3 browser key in `.env`:

```env
VITE_YOUTUBE_API_KEY=your_api_key_here
```

Restart `npm run dev` after changing the environment file.

On refresh, the last YouTube track is restored paused at its previous position.
Local files must be added again after a refresh.

In Account, turn off **Autoplay next song** to stop when a track ends. Shuffle
changes the playback order independently of this setting.

## Daily Home and listening history

For signed-in users, a YouTube song is recorded after 30 seconds of active
playback (including across pauses). Local files are not synced. Home uses recent
listens to search for similar artists and saves one mix per local calendar day.
The date selector shows saved mixes and listening history; past mixes are
available only for days when the app generated them. With no history, Home shows
trending picks until the first listen qualifies.

History and mixes are stored in Firestore at
`users/{uid}/listeningHistory/{entryId}` and `users/{uid}/dailyMixes/{day}`.
Your deployed Firestore rules must permit users to access only their own data.
For example, add these matches inside the existing database `documents` block:

```
match /users/{userId}/listeningHistory/{entryId} {
  allow read, write: if request.auth != null && request.auth.uid == userId;
}
match /users/{userId}/dailyMixes/{day} {
  allow read, write: if request.auth != null && request.auth.uid == userId;
}
```

Rules are not deployed by this project. The daily mix uses YouTube search quota
when generated and may not be available if the API quota is exhausted.

If Home reports that Firestore permissions block listening data, open the
Firebase console for this app's project, select Firestore Database > Rules, add
the two matches above inside the existing `match /databases/{database}/documents`
block, and publish the rules. Preserve existing rules for playlists and other
data. Then use **Try again** on Home. A connection error instead requires
restoring connectivity before retrying.
